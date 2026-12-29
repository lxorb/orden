use std::time::Duration;

use serde_json::{json, Value};
use tauri::{Manager as _, Webview};

use crate::engine::devtools;

pub const WORLD: &str = "orden";
const PATIENCE: Duration = Duration::from_secs(10);
type Ask = (&'static str, Value);
const LET_GO: &str = "Runtime.runIfWaitingForDebugger";
const ON_EVERY_PAGE: &str = "Page.addScriptToEvaluateOnNewDocument";
fn registering(source: &str) -> Ask {
    (ON_EVERY_PAGE, json!({ "source": source, "worldName": WORLD }))
}
fn sounding() -> Ask {
    (ON_EVERY_PAGE, json!({ "source": crate::web_sound::PAGE_SCRIPT }))
}
fn attaching() -> Ask {
    let asked = json!({
        "autoAttach": true,
        "waitForDebuggerOnStart": true,
        "flatten": true,
        "filter": [{ "type": "iframe" }, { "type": "worker" }],
    });
    ("Target.setAutoAttach", asked)
}
fn bindings() -> Vec<Ask> {
    [
        crate::web_opens::BINDING,
        crate::web_swipe::BINDING,
        crate::web_pointer::BINDING,
        crate::web_load::BINDING,
        crate::web_pass::BINDING,
        crate::web_typed::BINDING,
        crate::web_sound::BINDING,
        #[cfg(target_os = "linux")]
        crate::page_lift::BINDING,
    ]
    .into_iter()
    .map(|name| ("Runtime.addBinding", json!({ "name": name, "executionContextName": WORLD })))
    .collect()
}
fn attached<'a>(event: &'a Value, scripts: &str) -> Option<(&'a str, Vec<Ask>)> {
    let session = event["sessionId"].as_str()?;
    if event["targetInfo"]["type"] == "iframe" {
        let mut asks = bindings();
        asks.extend([("Page.enable", json!({})), registering(scripts), sounding(), attaching()]);
        asks.push((LET_GO, json!({})));
        return Some((session, asks));
    }
    (event["waitingForDebugger"] == true).then(|| (session, vec![(LET_GO, json!({}))]))
}
#[derive(Default)]
pub struct Sent {
    ours: bool,
    frames: bool,
}
impl Sent {
    pub fn said(&self) -> String {
        let ours = if self.ours { "in Orden's world" } else { "missing" };
        let frames = if self.frames { "" } else { ", not in other sites' frames" };
        format!("Orden's own scripts {ours}{frames}")
    }
}
pub fn asking(view: &Webview, app: &tauri::AppHandle, window: &str) {
    let (app, window) = (app.clone(), window.to_string());
    let page = view.clone();
    let _ = devtools::hear(view, move |method, session, params| {
        if method != "Runtime.bindingCalled" {
            return;
        }
        let Some(payload) = params.get("payload").and_then(Value::as_str) else {
            return;
        };
        let Some(tab) = crate::web_tabs::tab_of(page.label()) else {
            return;
        };
        let name = params.get("name").and_then(Value::as_str);
        let heard: fn(&tauri::AppHandle, &str, &str, &str) = match name {
            Some(crate::web_opens::BINDING) => crate::web_opens::heard_on_chromium,
            Some(crate::web_swipe::BINDING) => crate::web_swipe::heard,
            Some(crate::web_pointer::BINDING) => crate::web_pointer::heard,
            Some(crate::web_load::BINDING) => {
                return crate::web_load::hears(&app, page.label(), crate::web_load::Heard::Paints);
            }
            Some(crate::web_pass::BINDING) => {
                crate::web_pass::binding_called(&page, &app, &window, &tab, session, params);
                return;
            }
            Some(crate::web_sound::BINDING) => {
                return crate::web_sound::heard(&page, session, params);
            }
            Some(crate::web_typed::BINDING) => return crate::web_typed::heard(page.label()),
            #[cfg(target_os = "linux")]
            Some(crate::page_lift::BINDING) => {
                return crate::page_lift::heard(page.label(), payload);
            }
            _ => return,
        };
        heard(&app, &window, &tab, payload);
    });
}
fn called(view: &Webview, (method, params): Ask) -> bool {
    devtools::call(view, None, method, &params, PATIENCE).is_ok()
}
pub fn shown(view: &Webview) {
    let _ = called(view, ("Page.enable", json!({})));
    let _ = crate::web_tabs::on_the_page(view.app_handle(), view.label(), |view| {
        let _ = view.show();
    });
}
pub fn sent(view: &Webview, scripts: &str, go_on: impl FnOnce()) -> Sent {
    let enabled = called(view, ("Page.enable", json!({})));
    for binding in bindings() {
        let _ = called(view, binding);
    }
    #[cfg(target_os = "linux")]
    let _ = called(view, (crate::page_lift::ON, json!({ "enabled": true })));
    let ours = enabled && called(view, registering(scripts));
    let frames = following(view, scripts);
    let _ = called(view, (ON_EVERY_PAGE, json!({ "source": crate::web_opens::PAGE_SCRIPT })));
    let _ = called(view, sounding());
    if ours && frames && scripts.contains(crate::web_typed::SCRIPT) {
        crate::web_typed::followed(view.label());
    }
    go_on();
    Sent { ours, frames }
}
fn following(view: &Webview, scripts: &str) -> bool {
    let telling = view.clone();
    let scripts = scripts.to_string();
    let heard = devtools::hear(view, move |method, session, params| match method {
        "Page.frameNavigated" => {
            crate::web_typed::arrived(telling.label(), session, params);
            crate::web_sound::arrived(&telling, session, params);
            devtools::tell(&telling, session, bindings());
        }
        "Target.attachedToTarget" => {
            if let Some((session, asks)) = attached(params, &scripts) {
                crate::web_sound::joined(&telling, session, &params["targetInfo"]["targetId"]);
                devtools::tell(&telling, Some(session), asks);
            }
        }
        #[cfg(target_os = "linux")]
        "Input.dragIntercepted" => crate::page_lift::began(&telling, &params["data"]),
        "Target.detachedFromTarget" => {
            crate::web_sound::left(&telling, params["sessionId"].as_str().unwrap_or_default());
        }
        _ => {}
    });
    heard.is_ok() && called(view, attaching())
}
pub fn world_in(frame: &str) -> Value {
    json!({ "frameId": frame, "worldName": WORLD })
}
pub fn value(view: &Webview, expression: &str) -> Option<Value> {
    evaluated(view, WORLD, expression, PATIENCE).ok()
}
pub fn evaluated(
    view: &Webview,
    world: &str,
    expression: &str,
    patience: Duration,
) -> Result<Value, String> {
    let call = |method, params: Value| devtools::call(view, None, method, &params, patience);
    let tree = call("Page.getFrameTree", json!({}))?;
    let frame = tree["frameTree"]["frame"]["id"].as_str().ok_or("the page has no frame")?;
    let made = json!({ "frameId": frame, "worldName": world });
    let made = call("Page.createIsolatedWorld", made)?;
    let context = made["executionContextId"].as_i64().ok_or("the page made no world to run in")?;
    let answered = call(
        "Runtime.evaluate",
        json!({
            "expression": expression,
            "contextId": context,
            "awaitPromise": true,
            "returnByValue": true,
        }),
    )?;
    if let Some(thrown) = answered.get("exceptionDetails") {
        let said = thrown["exception"]["description"].as_str().or_else(|| thrown["text"].as_str());
        return Err(said.unwrap_or("the script failed").to_owned());
    }
    let value = answered.pointer("/result/value").cloned();
    value.ok_or_else(|| "the script answered nothing".to_owned())
}
#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{attached, attaching, bindings, registering, sounding, Sent, LET_GO, WORLD};

    #[test]
    fn the_trace_says_what_was_put_in() {
        let all = Sent { ours: true, frames: true };
        assert_eq!(all.said(), "Orden's own scripts in Orden's world");
        let none = Sent::default();
        assert_eq!(none.said(), "Orden's own scripts missing, not in other sites' frames");
    }
    #[test]
    fn a_frame_from_another_site_is_given_orden_s_world_and_always_let_go_last() {
        let frame = json!({
            "sessionId": "S1", "waitingForDebugger": true,
            "targetInfo": { "targetId": "T1", "type": "iframe", "url": "https://b.example/" },
        });
        let (session, asks) = attached(&frame, "(function () {})()").expect("a frame");
        assert_eq!(session, "S1");
        let (bound, rest) = asks.split_at(bindings().len());
        assert_eq!(bound, bindings());
        assert!(bound.iter().all(|(_, params)| params["executionContextName"] == WORLD));
        let script = registering("(function () {})()");
        assert_eq!(script.1["worldName"], WORLD);
        assert_eq!(
            rest,
            [("Page.enable", json!({})), script, sounding(), attaching(), (LET_GO, json!({}))]
        );
        assert_eq!(attaching().1["waitForDebuggerOnStart"], true);
    }
    #[test]
    fn anything_else_held_at_its_start_is_let_go_and_given_nothing() {
        let mut worker = json!({ "sessionId": "S2", "targetInfo": { "type": "worker" } });
        assert_eq!(attached(&worker, ""), None);
        worker["waitingForDebugger"] = json!(false);
        assert_eq!(attached(&worker, ""), None);
        worker["waitingForDebugger"] = json!(true);
        assert_eq!(attached(&worker, ""), Some(("S2", vec![(LET_GO, json!({}))])));
        assert_eq!(attached(&json!({}), ""), None);
    }
}
