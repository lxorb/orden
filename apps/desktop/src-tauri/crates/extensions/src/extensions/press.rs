use orden_base::Held as _;
use std::collections::BTreeSet;
use std::sync::mpsc::{channel, Receiver};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use orden_web::engine::devtools;
use orden_web::web_tabs;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager as _, Webview};

use super::chromium::{closed, hidden};

const KIND: &str = "extension-press";
const SAYS: &str = "__ordenPressSays";
const HELD: &str = "__ordenPressHeld";
const WORKER: &str = include_str!("press_worker.js");
const PAGE: &str = include_str!("press_page.js");
const PATIENCE: Duration = Duration::from_secs(20);
const NOBODY: &str = "Could not establish connection. Receiving end does not exist.";
static PRESSED: Mutex<Option<Webview>> = Mutex::new(None);
static BEGINNING: orden_base::Slow<()> = orden_base::Slow::new(());
type Event = (String, Option<String>, Value);

#[tauri::command]
pub async fn extension_press(
    app: AppHandle,
    id: String,
    tab: String,
    command: Option<String>,
) -> Result<bool, String> {
    orden_base::lane::off_the_runtime(move || pressed(&app, &id, &tab, command.as_deref())).await
}
fn pressed(app: &AppHandle, id: &str, tab: &str, command: Option<&str>) -> Result<bool, String> {
    let (_, folder) = super::found(app, id)?;
    if !super::manifest::fields(&folder)?["background"]["service_worker"].is_string() {
        return Ok(false);
    }
    let label = web_tabs::label_of(tab).filter(|label| !web_tabs::is_private(label));
    let Some(page) = label.and_then(|label| app.get_webview(&label)) else {
        return Ok(false);
    };
    let data = web_tabs::data_of(page.label())?;
    let _beginning = BEGINNING.slowly();
    let view = hidden(app, &web_tabs::own_page(KIND), "about:blank", &data)
        .ok_or("that extension could not be reached")?;
    if let Some(before) = PRESSED.held().replace(view.clone()) {
        closed(&before);
    }
    let begun = Press::begun(&page, &view, id, command);
    let Ok(Some((press, events))) = begun else {
        let_go(&view);
        return begun.map(|_| false);
    };
    orden_base::lane::aside(move || press.followed(&events));
    Ok(true)
}
fn let_go(view: &Webview) {
    let mut held = PRESSED.held();
    if held.as_ref().is_some_and(|one| one.label() == view.label()) {
        *held = None;
    }
    drop(held);
    closed(view);
}
fn called(
    view: &Webview,
    session: Option<&str>,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    devtools::call(view, session, method, &params, PATIENCE)
}
fn attached(view: &Webview, target: &str) -> Result<String, String> {
    let asked = json!({ "targetId": target, "flatten": true });
    let said = called(view, None, "Target.attachToTarget", asked)?;
    said["sessionId"].as_str().map(str::to_owned).ok_or_else(|| "no session was made".to_owned())
}
#[derive(Debug, Default, PartialEq, Eq)]
struct Worlds {
    page: String,
    worker: Option<String>,
    origin: String,
    ids: BTreeSet<i64>,
}
#[derive(Debug, PartialEq)]
enum Heard {
    Nothing,
    Runs(String),
    Says(Value),
    Over,
}
impl Worlds {
    fn heard(&mut self, (method, session, params): &Event) -> Heard {
        let on_page = session.as_deref() == Some(self.page.as_str());
        let on_worker = session.is_some() && *session == self.worker;
        match method.as_str() {
            "Runtime.executionContextCreated" if on_page => {
                let world = &params["context"];
                if world["origin"] == self.origin.as_str() {
                    self.ids.extend(world["id"].as_i64());
                }
            }
            "Runtime.executionContextDestroyed" if on_page => {
                if let Some(id) = params["executionContextId"].as_i64() {
                    self.ids.remove(&id);
                }
            }
            "Runtime.executionContextsCleared" if on_page => return Heard::Over,
            "Target.detachedFromTarget" => {
                let gone = params["sessionId"].as_str();
                if gone == Some(&self.page) || (gone.is_some() && gone == self.worker.as_deref()) {
                    return Heard::Over;
                }
            }
            "ServiceWorker.workerVersionUpdated" if on_page && self.worker.is_none() => {
                let script = format!("{}/", self.origin);
                let runs = super::manifest::list(&params["versions"]).find(|one| {
                    one["runningStatus"] == "running"
                        && one["scriptURL"].as_str().is_some_and(|url| url.starts_with(&script))
                });
                if let Some(target) = runs.and_then(|one| one["targetId"].as_str()) {
                    return Heard::Runs(target.to_owned());
                }
            }
            "Runtime.bindingCalled" if on_worker && params["name"] == SAYS => {
                let said =
                    params["payload"].as_str().and_then(|raw| serde_json::from_str(raw).ok());
                return said.map_or(Heard::Nothing, Heard::Says);
            }
            _ => {}
        }
        Heard::Nothing
    }
}
struct Press {
    view: Webview,
    worlds: Worlds,
}
impl Press {
    fn begun(
        page: &Webview,
        view: &Webview,
        id: &str,
        command: Option<&str>,
    ) -> Result<Option<(Self, Receiver<Event>)>, String> {
        let info = called(page, None, "Target.getTargetInfo", json!({}))?;
        let target = info["targetInfo"]["targetId"].as_str().ok_or("that page has no target")?;
        let window = called(page, None, "Browser.getWindowForTarget", json!({}))
            .ok()
            .and_then(|said| said["windowId"].as_i64());
        let address = page.url().map_err(|error| error.to_string())?;
        let (tell, events) = channel();
        devtools::hear(view, move |method, session, params| {
            let _ = tell.send((method.to_owned(), session.map(str::to_owned), params.clone()));
        })?;
        let origin = format!("chrome-extension://{id}");
        let on = attached(view, target)?;
        for method in ["Runtime.enable", "ServiceWorker.enable"] {
            called(view, Some(&on), method, json!({}))?;
        }
        let scope = json!({ "scopeURL": format!("{origin}/") });
        called(view, Some(&on), "ServiceWorker.startWorker", scope)?;
        let worlds = Worlds { page: on, origin, ..Worlds::default() };
        let mut press = Self { view: view.clone(), worlds };
        let worker = attached(view, &press.running(&events)?)?;
        press.worlds.worker = Some(worker.clone());
        called(view, Some(&worker), "Runtime.addBinding", json!({ "name": SAYS }))?;
        let source = source(address.as_str(), window, number_of(target), command);
        let heard = evaluated(view, &worker, None, &source)?;
        Ok((heard == Value::Bool(true)).then_some((press, events)))
    }
    fn running(&mut self, events: &Receiver<Event>) -> Result<String, String> {
        let until = Instant::now() + PATIENCE;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let event = events.recv_timeout(left);
            match self.worlds.heard(&event.map_err(|_| "that extension did not start")?) {
                Heard::Runs(target) => return Ok(target),
                Heard::Over => return Err("that page went away".to_owned()),
                _ => {}
            }
        }
    }
    fn followed(mut self, events: &Receiver<Event>) {
        for event in events {
            match self.worlds.heard(&event) {
                Heard::Says(said) => self.delivered(said),
                Heard::Over => break,
                _ => {}
            }
        }
        let_go(&self.view);
    }
    fn delivered(&self, said: Value) {
        let Some(worker) = self.worlds.worker.clone() else {
            return;
        };
        let (view, page) = (self.view.clone(), self.worlds.page.clone());
        let ids = self.worlds.ids.clone();
        orden_base::lane::aside(move || {
            let source = PAGE.replace("ORDEN_MESSAGE", &said["message"].to_string());
            let answers = std::thread::scope(|on| {
                let asked = |id| {
                    on.spawn({
                        let (view, page, source) = (&view, &page, &source);
                        move || evaluated(view, page, Some(id), source).unwrap_or_default()
                    })
                };
                let asking: Vec<_> = ids.into_iter().map(asked).collect();
                asking.into_iter().filter_map(|one| one.join().ok()).collect::<Vec<_>>()
            });
            let _ = evaluated(&view, &worker, None, &answer(&said["ask"], &answers));
        });
    }
}
fn number_of(target: &str) -> u32 {
    target.get(..7).and_then(|start| u32::from_str_radix(start, 16).ok()).unwrap_or(1).max(1)
}
fn source(address: &str, window: Option<i64>, tab: u32, command: Option<&str>) -> String {
    WORKER
        .replace("ORDEN_SAYS", &json!(SAYS).to_string())
        .replace("ORDEN_HELD", &json!(HELD).to_string())
        .replace("ORDEN_WINDOW", &json!(window).to_string())
        .replace("ORDEN_TAB", &tab.to_string())
        .replace("ORDEN_COMMAND", &json!(command).to_string())
        .replace("ORDEN_ADDRESS", &json!(address).to_string())
}
fn answer(ask: &Value, answers: &[Value]) -> String {
    let settled = if answers.is_empty() {
        format!("reject(new Error({}))", json!(NOBODY))
    } else {
        let said = answers.iter().find(|one| !one.is_null()).unwrap_or(&Value::Null);
        format!("resolve({said} ?? undefined)")
    };
    format!("(() => {{ const {{ waiting }} = globalThis[{}], one = waiting.get({ask}); waiting.delete({ask}); one?.{settled} }})()", json!(HELD))
}
fn evaluated(
    view: &Webview,
    session: &str,
    world: Option<i64>,
    expression: &str,
) -> Result<Value, String> {
    let mut asked =
        json!({ "expression": expression, "awaitPromise": true, "returnByValue": true });
    if let Some(world) = world {
        asked["contextId"] = world.into();
    }
    let said = called(view, Some(session), "Runtime.evaluate", asked)?;
    match said.get("exceptionDetails") {
        Some(thrown) => Err(thrown["text"].as_str().unwrap_or("it failed").to_owned()),
        None => Ok(said["result"]["value"].clone()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "chrome-extension://hnlpidgbnmikgkmccephgaljihheckii";
    fn worlds() -> Worlds {
        Worlds {
            page: "P".into(),
            worker: Some("W".into()),
            origin: ORIGIN.into(),
            ..Worlds::default()
        }
    }
    fn event(method: &str, session: &str, params: Value) -> Event {
        (method.into(), Some(session.into()), params)
    }
    #[test]
    fn a_message_goes_only_to_the_worlds_of_that_extension_in_that_page() {
        let mut worlds = worlds();
        for (session, id, origin) in
            [("P", 1, ORIGIN), ("P", 2, "https://a.example"), ("X", 3, ORIGIN), ("P", 4, ORIGIN)]
        {
            let made = json!({ "context": { "id": id, "origin": origin } });
            worlds.heard(&event("Runtime.executionContextCreated", session, made));
        }
        let gone = json!({ "executionContextId": 4 });
        worlds.heard(&event("Runtime.executionContextDestroyed", "P", gone));
        assert_eq!(worlds.ids, BTreeSet::from([1]));
    }
    #[test]
    fn a_press_ends_with_its_page_or_its_worker_and_with_nothing_else() {
        for (method, session, params, ends) in [
            ("Runtime.executionContextsCleared", "P", json!({}), true),
            ("Runtime.executionContextsCleared", "W", json!({}), false),
            ("Target.detachedFromTarget", "", json!({ "sessionId": "P" }), true),
            ("Target.detachedFromTarget", "", json!({ "sessionId": "W" }), true),
            ("Target.detachedFromTarget", "", json!({ "sessionId": "X" }), false),
        ] {
            let over = worlds().heard(&event(method, session, params)) == Heard::Over;
            assert_eq!(over, ends, "{method} {session}");
        }
    }
    #[test]
    fn a_worker_is_pressed_only_once_it_runs_and_only_that_extension_s() {
        let version = |status: &str, origin: &str| json!({ "versions": [{ "runningStatus": status, "scriptURL": format!("{origin}/a.js"), "targetId": "T" }] });
        let mut worlds = Worlds { worker: None, ..worlds() };
        let mut heard =
            |params| worlds.heard(&event("ServiceWorker.workerVersionUpdated", "P", params));
        assert_eq!(heard(version("starting", ORIGIN)), Heard::Nothing);
        assert_eq!(heard(version("running", "https://a.example")), Heard::Nothing);
        assert_eq!(heard(version("running", ORIGIN)), Heard::Runs("T".into()));
    }
    #[test]
    fn only_the_worker_can_send_a_message_to_the_page() {
        let said = json!({ "name": SAYS, "payload": r#"{"ask":1,"message":"m"}"# });
        let from = |session| worlds().heard(&event("Runtime.bindingCalled", session, said.clone()));
        assert_eq!(from("P"), Heard::Nothing);
        assert_eq!(from("W"), Heard::Says(json!({ "ask": 1, "message": "m" })));
    }
}
