use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::atomic::Ordering;
use std::sync::mpsc::sync_channel;
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::AppHandle;
use tauri_runtime_electron::wire::{AgentAnswer, AgentPage, AgentSaid};

use orden_agent_web::cdp;
use orden_agent_web::engines::View;
use orden_agent_web::quiet::{self, Owner, Said};
use orden_agent_web::tabs;
use orden_agents::verbs::{Dialog, DialogKind, Download, DownloadState};

type Hearing = Arc<dyn Fn(&str, Option<&str>, &Value) + Send + Sync>;
const PAUSED: &str = "Fetch.requestPaused";
struct Page {
    owner: Owner,
    app: AppHandle,
    url: Mutex<String>,
    main: Mutex<Option<String>>,
    hearing: Mutex<Vec<Hearing>>,
    dialog: Mutex<Option<Held>>,
}
struct Held {
    number: u64,
    shell: u64,
    offered: Vec<String>,
}
#[derive(Clone)]
pub struct Windowless {
    label: String,
    page: Arc<Page>,
}
static PAGES: Mutex<Option<HashMap<String, Windowless>>> = Mutex::new(None);
fn page(label: &str) -> Option<Windowless> {
    PAGES.held().as_ref()?.get(label).cloned()
}
fn shell() -> Result<&'static tauri_runtime_electron::Shell, String> {
    super::shell().map_err(|error| error.to_string())
}
impl orden_agent_web::engines::Windowless for Windowless {
    fn label(&self) -> &str {
        &self.label
    }
    fn url(&self) -> String {
        self.page.url.held().clone()
    }
    fn close(&self) {
        gone(&self.page);
        if let Ok(shell) = shell() {
            let _ = shell.agent_close(&self.label);
        }
    }
    fn ask(
        &self,
        session: Option<&str>,
        method: &str,
        params: &Value,
    ) -> Result<cdp::Answering, String> {
        let shell = shell()?;
        let (answered, answer) = sync_channel(1);
        let (label, session, method, params) =
            (self.label.clone(), session.map(str::to_string), method.to_string(), params.clone());
        std::thread::spawn(move || {
            let said = shell.agent_call(&label, session.as_deref(), &method, params, cdp::PATIENCE);
            let _ = answered.try_send(said);
        });
        Ok(answer)
    }
    fn hear(&self, heard: orden_agent_web::engines::Heard) {
        self.page.hearing.held().push(Arc::from(heard));
    }
}
impl Windowless {
    fn tell(&self, session: Option<&str>, method: &str, params: Value) {
        if let Ok(shell) = shell() {
            let _ = shell.agent_tell(&self.label, session, method, params);
        }
    }
}
pub(crate) fn shared(label: &str) -> Option<Arc<dyn orden_agent_web::engines::Windowless>> {
    page(label).map(|one| Arc::new(one) as Arc<dyn orden_agent_web::engines::Windowless>)
}
pub(crate) fn hear() {
    let Ok(shell) = shell() else {
        return;
    };
    shell.on_agent(|label, said| {
        if let Some(found) = page(&label) {
            heard(&found, said);
        }
    });
}
pub fn build(
    app: &AppHandle,
    owner: &Owner,
    store: Option<&str>,
    size: (u32, u32),
    going: Option<&str>,
) -> Result<(), String> {
    let shell = shell()?;
    let downloads = orden_web::downloads::folder(app)?.join("Orden agents").join(&owner.agent);
    let events = cdp::EVENTS.split('|').chain([PAUSED]).map(str::to_string).collect();
    let page = Arc::new(Page {
        owner: owner.clone(),
        app: app.clone(),
        url: Mutex::new("about:blank".into()),
        main: Mutex::new(None),
        hearing: Mutex::new(Vec::new()),
        dialog: Mutex::new(None),
    });
    let handle = Windowless { label: owner.label.clone(), page: Arc::clone(&page) };
    PAGES.held().get_or_insert_with(HashMap::new).insert(handle.label.clone(), handle.clone());
    let made = shell.agent_page(
        AgentPage {
            label: owner.label.clone(),
            store: store.map(str::to_string),
            width: size.0,
            height: size.1,
            events,
            downloads: downloads.to_string_lossy().into_owned(),
            most: quiet::MOST_DOWNLOAD,
        },
        tabs::BUILDING,
    );
    if let Err(why) = made {
        gone(&page);
        return Err(why);
    }
    cdp::follow_view(&View::Windowless(Arc::new(handle.clone())), &handle.label);
    let main = shell
        .agent_call(&handle.label, None, "Page.getFrameTree", json!({}), cdp::PATIENCE)
        .ok()
        .and_then(|tree| tree.pointer("/frameTree/frame/id")?.as_str().map(str::to_string));
    *page.main.held() = main;
    for (method, params) in quieting() {
        shell.agent_call(&handle.label, None, method, params, cdp::PATIENCE)?;
    }
    if let Some(url) = going {
        handle.tell(None, "Page.navigate", json!({ "url": url }));
    }
    Ok(())
}
fn quieting() -> [(&'static str, Value); 4] {
    [
        ("Page.enable", json!({})),
        ("Page.setInterceptFileChooserDialog", json!({ "enabled": true })),
        (
            "Page.addScriptToEvaluateOnNewDocument",
            json!({ "source": quiet::STUBS, "runImmediately": true }),
        ),
        (
            "Fetch.enable",
            json!({ "patterns": [{ "urlPattern": "*", "resourceType": "Document" }] }),
        ),
    ]
}
fn gone(page: &Arc<Page>) {
    if let Some(all) = PAGES.held().as_mut() {
        if all.get(&page.owner.label).is_some_and(|one| Arc::ptr_eq(&one.page, page)) {
            all.remove(&page.owner.label);
        }
    }
    page.dialog.held().take();
    quiet::release(&page.owner.label);
}
fn heard(found: &Windowless, said: AgentSaid) {
    let page = &found.page;
    let owner = &page.owner;
    match said {
        AgentSaid::Heard { method, session, params } => {
            if method == PAUSED {
                paused(found, session.as_deref(), &params);
                return;
            }
            let hearing = page.hearing.held().clone();
            for one in hearing {
                one(&method, session.as_deref(), &params);
            }
        }
        AgentSaid::Dialog { number, dialog, message, default, url, offered } => {
            let kind = match dialog.as_str() {
                "confirm" => DialogKind::Confirm,
                "prompt" => DialogKind::Prompt,
                "beforeunload" => DialogKind::Beforeunload,
                "sign-in" => DialogKind::SignIn,
                "certificate" => DialogKind::Certificate,
                _ => DialogKind::Alert,
            };
            let message = match kind {
                DialogKind::SignIn => quiet::signing_in(&message),
                DialogKind::Certificate => quiet::certificates(offered.iter().map(String::as_str)),
                _ => message,
            };
            hold(page, number, kind, message, default.unwrap_or_default(), url, offered);
        }
        AgentSaid::Popup { url } => popup(page, url),
        AgentSaid::Address { url } => {
            page.url.held().clone_from(&url);
            tabs::set(&owner.tab, |one| one.url = url);
        }
        AgentSaid::Title { title } => {
            tabs::set(&owner.tab, |one| one.title = title);
            told(page);
        }
        AgentSaid::Loading { loading } => {
            tabs::set(&owner.tab, |one| one.loading = loading);
            if !loading {
                told(page);
            }
        }
        AgentSaid::Download { url, path, state } => downloaded(owner, url, path, &state),
        AgentSaid::Refused { text } => quiet::say(&owner.label, "warning", text),
        AgentSaid::Closed => gone(page),
    }
}
fn told(page: &Page) {
    if let Some(tab) = tabs::find(&page.owner.agent, &page.owner.tab) {
        tabs::said(&page.app, &tab);
    }
}
fn paused(found: &Windowless, session: Option<&str>, params: &Value) {
    let Some(request) = params.get("requestId").and_then(Value::as_str) else {
        return;
    };
    let main = found.page.main.held().clone();
    let top = session.is_none()
        && params
            .get("frameId")
            .and_then(Value::as_str)
            .is_some_and(|frame| main.as_deref() == Some(frame));
    let url = params.pointer("/request/url").and_then(Value::as_str).unwrap_or_default();
    let refused = if top { tabs::may_open(&found.page.owner, url).err() } else { None };
    if let Some(why) = refused {
        quiet::say(
            &found.page.owner.label,
            "warning",
            format!("Orden stopped the page going to {url}: {why}"),
        );
        found.tell(
            session,
            "Fetch.failRequest",
            json!({ "requestId": request, "errorReason": "BlockedByClient" }),
        );
        return;
    }
    if top {
        tabs::set(&found.page.owner.tab, |one| one.loading = true);
    }
    found.tell(session, "Fetch.continueRequest", json!({ "requestId": request }));
}
fn popup(opener: &Arc<Page>, url: String) {
    let owner = opener.owner.clone();
    if let Err(why) = tabs::may_open(&owner, &url) {
        quiet::say(&owner.label, "warning", format!("Orden refused a window to {url}: {why}"));
        return;
    }
    let Some(tab) = tabs::reserve_popup(&owner, &url) else {
        return;
    };
    let app = opener.app.clone();
    std::thread::spawn(move || {
        let Some(held) = tabs::held(&tab) else {
            return;
        };
        let popup = Owner { agent: owner.agent.clone(), tab: tab.clone(), label: held.label() };
        match build(&app, &popup, held.store_name.as_deref(), held.size, Some(&url)) {
            Ok(()) => tabs::said(&app, &held),
            Err(why) => {
                quiet::say(&owner.label, "warning", format!("Orden could not open {url}: {why}"));
            }
        }
    });
}
fn downloaded(owner: &Owner, url: String, path: String, state: &str) {
    let state = match state {
        "done" => DownloadState::Done,
        "too-large" => DownloadState::TooLarge,
        "failed" => DownloadState::Failed,
        _ => DownloadState::Going,
    };
    if state == DownloadState::Going
        || quiet::downloads_of(&owner.agent, None).iter().all(|one| one.path != path)
    {
        quiet::noted(
            &owner.agent,
            Download { tab: owner.tab.clone(), url, path: path.clone(), state },
        );
    }
    if state != DownloadState::Going {
        quiet::moved(&owner.agent, &path, state);
    }
}
fn hold(
    page: &Arc<Page>,
    shell: u64,
    kind: DialogKind,
    message: String,
    default: String,
    url: String,
    offered: Vec<String>,
) {
    let number = quiet::NUMBER.fetch_add(1, Ordering::Relaxed);
    let before = page.dialog.held().replace(Held { number, shell, offered });
    if let Some(before) = before {
        give(page, &before, &Said::only(false));
    }
    quiet::hold(
        &page.owner.label,
        Dialog {
            kind,
            message: cdp::cut(message, 4_000),
            default_text: (kind == DialogKind::Prompt).then_some(default),
            url,
            open_ms: 0,
        },
    );
    let late = Arc::clone(page);
    std::thread::spawn(move || {
        std::thread::sleep(quiet::DIALOG_PATIENCE);
        settle(&late, Some(number), &Said::only(kind == DialogKind::Alert));
    });
}
pub fn answer_dialog(_app: &AppHandle, label: &str, said: Said) -> Result<(), String> {
    let found = page(label).ok_or("the page has closed")?;
    settle(&found.page, None, &said);
    Ok(())
}
fn settle(page: &Arc<Page>, number: Option<u64>, said: &Said) {
    let held = {
        let mut dialog = page.dialog.held();
        if dialog.as_ref().is_some_and(|one| number.is_none_or(|number| one.number == number)) {
            dialog.take()
        } else {
            None
        }
    };
    let Some(held) = held else {
        return;
    };
    quiet::release(&page.owner.label);
    give(page, &held, said);
}
fn give(page: &Page, held: &Held, said: &Said) {
    let answer = AgentAnswer {
        accept: said.accept,
        text: said.text.clone(),
        username: said.username.clone(),
        password: said.password.clone(),
        chosen: said.chosen(held.offered.iter().map(String::as_str)),
    };
    if let Ok(shell) = shell() {
        let _ = shell.agent_answer(&page.owner.label, held.shell, answer);
    }
}
