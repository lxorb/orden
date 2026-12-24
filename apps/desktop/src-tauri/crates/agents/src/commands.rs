use serde_json::Value;
use tauri::{AppHandle, Manager as _};

use crate::approvals::{Asking, Call};
use crate::running::By;
use crate::verbs::{self, Answer, Approval, Category};
use crate::{approvals, files, http, log, running, state, stop, Caller};

#[tauri::command(async)]
pub fn agents_stop(
    app: AppHandle,
    agent: Option<String>,
    thread: Option<String>,
    gone: Option<bool>,
) -> bool {
    if let Some(thread) = thread.filter(|one| crate::is_thread(one)) {
        stop::end_thread(&app, &thread);
        if gone.unwrap_or(false) {
            forget_always(&app, &thread);
        }
        return false;
    }
    match agent {
        Some(agent) => {
            stop::halt(&app, &agent);
            false
        }
        None => stop::stop(&app),
    }
}
#[tauri::command(async)]
pub fn agents_resume(app: AppHandle, agent: Option<String>) {
    stop::resume(&app, agent.as_deref());
}
#[tauri::command(async)]
pub fn agents_paths(app: AppHandle, paths: Vec<String>) -> Result<Vec<String>, String> {
    let home = app.path().home_dir().ok();
    paths
        .iter()
        .map(|one| files::found_here(one, home.as_deref()).map(|path| path.display().to_string()))
        .collect()
}
#[tauri::command]
pub async fn agents_dialog_path(app: AppHandle, call: Call, path: String, write: bool) -> Answer {
    orden_base::lane::off_the_runtime(move || -> Answer {
        let grant = match running::grant_of(&app, &call) {
            Ok(grant) => grant,
            Err(refused) => return refused,
        };
        let op = if write { verbs::FilesOp::Write } else { verbs::FilesOp::Read };
        match files::reachable(&app, &Caller::Agent(Box::new(grant)), &path, op) {
            Ok(path) => {
                orden_base::paths::picked_for_an_agent(&app, &files::pick_reach(&app, &path));
                Answer::ok(serde_json::json!({ "path": path.display().to_string() }))
            }
            Err(answer) => answer,
        }
    })
    .await
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PictureFrom {
    File(String),
    Url(String),
}
#[tauri::command]
pub async fn agents_picture(app: AppHandle, by: By, from: PictureFrom) -> Answer {
    orden_base::lane::off_the_runtime(move || -> Answer {
        let caller = match by.caller(&app) {
            Ok(caller) => caller,
            Err(refused) => return refused,
        };
        match from {
            PictureFrom::File(path) => files::picture(&app, &caller, &path),
            PictureFrom::Url(url) => http::picture(&app, &caller, url),
        }
    })
    .await
}
#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Always {
    Site,
    Thread,
}
#[tauri::command(async)]
pub fn agents_answer(
    webview: tauri::Webview,
    app: AppHandle,
    id: String,
    allow: bool,
    always: Option<Always>,
) -> Result<Approval, String> {
    let mut kept = always.is_none();
    let approval = approvals::answer(&app, webview.label(), &id, allow, |approval| {
        kept |= always.is_some_and(|always| keep_always(&app, approval, always));
    })?;
    if allow && !kept {
        return Err("Always was not kept".to_owned());
    }
    Ok(approval)
}
fn keep_always(app: &AppHandle, approval: &Approval, always: Always) -> bool {
    let grants = &state(app).grants;
    let kept = match (always, approvals::kind_in_thread(approval), approval.site.clone()) {
        (Always::Thread, Some((thread, kind)), _) => grants.keep_kind(app, thread, kind),
        (Always::Site, _, Some(site)) => grants.change(app, &approval.agent, |grant| {
            let kept = grant.always.entry(site).or_default();
            if !kept.contains(&approval.category) {
                kept.push(approval.category);
            }
        }),
        _ => Err("the question has no place to keep it for".to_owned()),
    };
    if let Err(why) = &kept {
        orden_base::logs::say(app, "warn", &format!("agents: an Always was not kept: {why}"));
    }
    kept.is_ok()
}
fn forget_always(app: &AppHandle, thread: &str) {
    if let Err(why) = state(app).grants.forget_thread(app, thread) {
        orden_base::logs::say(app, "warn", &format!("agents: a chat's Always stays: {why}"));
    }
}
#[tauri::command(async)]
pub fn agents_keep_always(
    app: AppHandle,
    thread: String,
    kinds: Vec<String>,
) -> Result<bool, String> {
    if !crate::is_thread(&thread) {
        return Err("that is no thread".to_owned());
    }
    state(&app).grants.carry_kinds(&app, &thread, kinds)
}
#[tauri::command(async)]
pub fn agents_ask(
    app: AppHandle,
    call: Call,
    category: Category,
    summary: String,
    verb: String,
    key: String,
    site: Option<String>,
) -> Answer {
    let grant = match running::grant_of(&app, &call) {
        Ok(grant) => grant,
        Err(refused) => return refused,
    };
    let free =
        !grant.asks(category) || site.as_deref().is_some_and(|site| grant.always(site, category));
    let key = approvals::key(&verb, &[&key]);
    let asking = Asking { site, ..Asking::of(&grant, category, summary, key) };
    if approvals::allowed(&asking) || free {
        return Answer::ok(verbs::Nothing {});
    }
    approvals::ask(&app, asking).unwrap_or_else(|| Answer::ok(verbs::Nothing {}))
}
#[tauri::command(async)]
pub fn agents_log(app: AppHandle, day: String) -> Vec<Value> {
    log::read_day(&app, &day)
}
#[tauri::command(async)]
pub fn agents_log_after(app: AppHandle, day: String, from: u64) -> log::After {
    log::read_after(&app, &day, from)
}
#[tauri::command(async)]
pub fn agents_log_days(app: AppHandle) -> Vec<String> {
    log::days(&app)
}
#[tauri::command(async)]
pub fn agents_log_clear(app: AppHandle, agent: Option<String>) -> Result<(), String> {
    log::clear(&app, agent.as_deref())
}
