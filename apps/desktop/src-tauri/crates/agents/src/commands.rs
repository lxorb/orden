use serde_json::Value;
use tauri::{AppHandle, Manager as _};

use crate::approvals::{Asking, Call};
use crate::verbs::{self, Answer, Approval, Category, Code};
use crate::{approvals, files, http, log, state, stop, Caller};

#[tauri::command(async)]
pub fn agents_stop(
    webview: tauri::Webview,
    app: AppHandle,
    agent: Option<String>,
    thread: Option<String>,
    gone: Option<bool>,
) -> Result<bool, String> {
    orden_base::labels::from_the_app(&webview)?;
    if let Some(thread) = thread.filter(|one| crate::is_thread(one)) {
        stop::end_thread(&app, &thread);
        if gone.unwrap_or(false) {
            forget_always(&app, &thread);
        }
        return Ok(false);
    }
    Ok(match agent {
        Some(agent) => {
            stop::halt(&app, &agent);
            false
        }
        None => stop::stop(&app),
    })
}
#[tauri::command(async)]
pub fn agents_resume(
    webview: tauri::Webview,
    app: AppHandle,
    agent: Option<String>,
) -> Result<(), String> {
    orden_base::labels::from_the_app(&webview)?;
    stop::resume(&app, agent.as_deref());
    Ok(())
}
#[tauri::command(async)]
pub fn agents_paths(
    webview: tauri::Webview,
    app: AppHandle,
    paths: Vec<String>,
) -> Result<Vec<String>, String> {
    orden_base::labels::from_the_app(&webview)?;
    let home = app.path().home_dir().ok();
    paths
        .iter()
        .map(|one| files::found_here(one, home.as_deref()).map(|path| path.display().to_string()))
        .collect()
}
#[tauri::command]
pub async fn agents_dialog_path(
    webview: tauri::Webview,
    app: AppHandle,
    agent: String,
    path: String,
    write: bool,
    call: Option<Call>,
) -> Answer {
    orden_base::lane::off_the_runtime(move || -> Answer {
        if let Err(why) = orden_base::labels::from_the_app(&webview) {
            return Answer::error(Code::NotGranted, why);
        }
        let Some(mut grant) = state(&app).grants.by_id(&app, &agent) else {
            return Answer::error(Code::NotGranted, "there is no such agent");
        };
        grant.call = call;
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
pub async fn agents_picture(
    webview: tauri::Webview,
    app: AppHandle,
    agent: Option<String>,
    thread: Option<String>,
    call: Option<Call>,
    from: PictureFrom,
) -> Answer {
    orden_base::lane::off_the_runtime(move || -> Answer {
        if let Err(why) = orden_base::labels::from_the_app(&webview) {
            return Answer::error(Code::NotGranted, why);
        }
        let caller = match agent.map(|id| state(&app).grants.by_id(&app, &id)) {
            None => Caller::Reader,
            Some(None) => return Answer::error(Code::NotGranted, "there is no such agent"),
            Some(Some(mut grant)) => {
                grant.set_thread(thread);
                grant.call = call;
                Caller::Agent(Box::new(grant))
            }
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
    orden_base::labels::from_the_app(&webview)?;
    let mut kept = always.is_none();
    let approval = approvals::answer(&app, &id, allow, |approval| {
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
    webview: tauri::Webview,
    app: AppHandle,
    thread: String,
    kinds: Vec<String>,
) -> Result<bool, String> {
    orden_base::labels::from_the_app(&webview)?;
    if !crate::is_thread(&thread) {
        return Err("that is no thread".to_owned());
    }
    state(&app).grants.carry_kinds(&app, &thread, kinds)
}
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn agents_ask(
    webview: tauri::Webview,
    app: AppHandle,
    agent: String,
    category: Category,
    summary: String,
    verb: String,
    key: String,
    site: Option<String>,
    thread: Option<String>,
    call: Option<Call>,
) -> Answer {
    if let Err(why) = orden_base::labels::from_the_app(&webview) {
        return Answer::error(Code::NotGranted, why);
    }
    let Some(mut grant) = state(&app).grants.by_id(&app, &agent) else {
        return Answer::error(Code::NotGranted, "there is no such agent");
    };
    grant.set_thread(thread);
    grant.call = call;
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
pub fn agents_log(
    webview: tauri::Webview,
    app: AppHandle,
    day: String,
) -> Result<Vec<Value>, String> {
    orden_base::labels::from_the_app(&webview)?;
    Ok(log::read_day(&app, &day))
}
#[tauri::command(async)]
pub fn agents_log_after(
    webview: tauri::Webview,
    app: AppHandle,
    day: String,
    from: u64,
) -> Result<log::After, String> {
    orden_base::labels::from_the_app(&webview)?;
    Ok(log::read_after(&app, &day, from))
}
#[tauri::command(async)]
pub fn agents_log_days(webview: tauri::Webview, app: AppHandle) -> Result<Vec<String>, String> {
    orden_base::labels::from_the_app(&webview)?;
    Ok(log::days(&app))
}
#[tauri::command(async)]
pub fn agents_log_clear(
    webview: tauri::Webview,
    app: AppHandle,
    agent: Option<String>,
) -> Result<(), String> {
    orden_base::labels::from_the_app(&webview)?;
    log::clear(&app, agent.as_deref())
}
