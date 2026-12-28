use orden_base::Held as _;
use std::collections::BTreeMap;
use std::sync::mpsc::{sync_channel, SyncSender};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager as _};

use super::devtools::{call, hear, tell};

const ENABLED: Duration = Duration::from_secs(10);
const ASKED: Duration = Duration::from_secs(3);
const PAUSED_WITHIN: Duration = Duration::from_secs(5);
const MOST_FRAMES: usize = 40;
static WAITING: Mutex<BTreeMap<String, SyncSender<Value>>> = Mutex::new(BTreeMap::new());
pub(crate) fn watch(app: &AppHandle, label: &str) {
    let Some(view) = app.get_webview(label) else {
        return;
    };
    let heard_view = view.clone();
    let heard_label = label.to_owned();
    let heard = hear(&view, move |method, session, params| {
        if method != "Debugger.paused" || session.is_some() {
            return;
        }
        let waiting = WAITING.held().remove(&heard_label);
        match waiting {
            Some(waiting) => {
                let _ = waiting.try_send(params.clone());
            }
            None => tell(&heard_view, None, vec![("Debugger.resume", json!({}))]),
        }
    });
    if heard.is_ok() {
        let (method, params) = enabled();
        let _ = call(&view, None, method, &params, ENABLED);
    }
}
pub(crate) fn stack(app: &AppHandle, label: &str) -> Option<String> {
    let view = app.get_webview(label)?;
    let (told, heard) = sync_channel(1);
    WAITING.held().insert(label.to_owned(), told);
    let asked = call(&view, None, "Debugger.pause", &json!({}), ASKED);
    let paused = heard.recv_timeout(PAUSED_WITHIN).ok();
    WAITING.held().remove(label);
    if paused.is_some() {
        for _ in 0..3 {
            if call(&view, None, "Debugger.resume", &json!({}), ASKED).is_ok() {
                break;
            }
        }
    } else {
        tell(&view, None, withdrawn());
    }
    match (paused, asked) {
        (Some(paused), _) => Some(frames(&paused)),
        (None, Err(error)) => Some(format!("the page could not be paused: {error}")),
        (None, Ok(_)) => Some("the page did not pause".to_owned()),
    }
}
fn enabled() -> (&'static str, Value) {
    ("Debugger.enable", json!({ "maxScriptsCacheSize": 0 }))
}
fn withdrawn() -> Vec<(&'static str, Value)> {
    vec![("Debugger.disable", json!({})), enabled()]
}
fn frames(paused: &Value) -> String {
    paused
        .get("callFrames")
        .and_then(Value::as_array)
        .map(|frames| frames.iter().take(MOST_FRAMES).map(frame).collect::<Vec<_>>().join("\n"))
        .unwrap_or_default()
}
fn frame(one: &Value) -> String {
    let name = one.get("functionName").and_then(Value::as_str).filter(|name| !name.is_empty());
    let url = one.get("url").and_then(Value::as_str).unwrap_or_default();
    let at = |key: &str| {
        one.get("location").and_then(|place| place.get(key)).and_then(Value::as_u64).unwrap_or(0)
            + 1
    };
    format!(
        "    at {} ({url}:{}:{})",
        name.unwrap_or("<anonymous>"),
        at("lineNumber"),
        at("columnNumber")
    )
}
#[cfg(test)]
mod tests {
    use super::{enabled, frames, withdrawn};
    use serde_json::json;

    #[test]
    fn a_pause_that_did_not_come_is_withdrawn_and_the_debugger_kept_on() {
        let said: Vec<&str> = withdrawn().iter().map(|(method, _)| *method).collect();
        assert_eq!(said, ["Debugger.disable", "Debugger.enable"]);
    }

    #[test]
    fn a_script_that_was_let_go_is_not_kept_for_the_debugger() {
        assert_eq!(enabled(), ("Debugger.enable", json!({ "maxScriptsCacheSize": 0 })));
    }

    #[test]
    fn a_paused_page_is_said_as_a_script_stack() {
        let paused = json!({ "callFrames": [
            { "functionName": "spin", "url": "http://tauri.localhost/assets/index-AbC.js", "location": { "lineNumber": 11, "columnNumber": 344 } },
            { "functionName": "", "url": "", "location": { "lineNumber": 0 } }
        ] });
        assert_eq!(
            frames(&paused),
            "    at spin (http://tauri.localhost/assets/index-AbC.js:12:345)\n    at <anonymous> (:1:1)"
        );
    }
}
