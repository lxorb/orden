use serde_json::{json, Value};

pub const WORLD: &str = "orden";
fn registering(source: &str) -> Value {
    json!({ "source": source, "worldName": WORLD })
}
fn frame_of(tree: &Value) -> Option<&str> {
    tree.pointer("/frameTree/frame/id")?.as_str()
}
pub fn world_in(frame: &str) -> Value {
    json!({ "frameId": frame, "worldName": WORLD })
}
fn context_of(world: &Value) -> Option<i64> {
    world.get("executionContextId")?.as_i64()
}
fn evaluating(expression: &str, context: i64) -> Value {
    json!({
        "expression": expression,
        "contextId": context,
        "awaitPromise": true,
        "returnByValue": true,
    })
}
const IN_THE_PAGE: &[&str] = &["iframe", "worker"];
const IN_A_FRAME: &[&str] = &["iframe", "worker"];
fn attaching(kinds: &[&str]) -> Value {
    let filter: Vec<Value> = kinds.iter().map(|kind| json!({ "type": kind })).collect();
    json!({
        "autoAttach": true,
        "waitForDebuggerOnStart": true,
        "flatten": true,
        "filter": filter,
    })
}
#[derive(Debug, PartialEq, Eq)]
enum Attached {
    Frame(String),
    Held(String),
}
fn attached(said: &Value) -> Option<Attached> {
    let session = said.get("sessionId")?.as_str()?.to_string();
    if said.pointer("/targetInfo/type").and_then(Value::as_str) == Some("iframe") {
        return Some(Attached::Frame(session));
    }
    said.get("waitingForDebugger")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        .then_some(Attached::Held(session))
}
fn bindings() -> [(&'static str, Value); 6] {
    [
        crate::web_opens::BINDING,
        crate::web_swipe::BINDING,
        crate::web_pointer::BINDING,
        crate::web_painted::BINDING,
        crate::web_pass::BINDING,
        crate::web_typed::BINDING,
    ]
    .map(|name| ("Runtime.addBinding", json!({ "name": name, "executionContextName": WORLD })))
}
fn let_go() -> (&'static str, Value) {
    ("Runtime.runIfWaitingForDebugger", json!({}))
}
fn in_frame(scripts: &str) -> [(&'static str, Value); 4] {
    [
        ("Page.enable", json!({})),
        ("Page.addScriptToEvaluateOnNewDocument", registering(scripts)),
        ("Target.setAutoAttach", attaching(IN_A_FRAME)),
        let_go(),
    ]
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
pub use engine::{asking, sent, value};

mod engine {
    use std::time::Duration;

    use serde_json::{json, Value};
    use tauri::Webview;

    use crate::engine::devtools;

    use super::{
        attached, attaching, bindings, context_of, evaluating, frame_of, in_frame, let_go,
        registering, world_in, Attached, Sent, IN_THE_PAGE,
    };

    const PATIENCE: Duration = Duration::from_secs(10);
    pub(super) fn bound_again(method: &str) -> Vec<(&'static str, Value)> {
        if method == "Page.frameNavigated" {
            bindings().to_vec()
        } else {
            Vec::new()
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
                Some(crate::web_painted::BINDING) => crate::web_painted::heard,
                Some(crate::web_pass::BINDING) => {
                    crate::web_pass::binding_called(&page, &app, &window, &tab, session, params);
                    return;
                }
                Some(crate::web_typed::BINDING) => return crate::web_typed::heard(page.label()),
                _ => return,
            };
            heard(&app, &window, &tab, payload);
        });
    }
    const ON_EVERY_PAGE: &str = "Page.addScriptToEvaluateOnNewDocument";
    fn called(view: &Webview, method: &str, params: &Value) -> Option<Value> {
        devtools::call(view, None, method, params, PATIENCE).ok()
    }
    pub fn sent(view: &Webview, scripts: &str, go_on: impl FnOnce()) -> Sent {
        let enabled = called(view, "Page.enable", &json!({})).is_some();
        for (method, params) in bindings() {
            let _ = called(view, method, &params);
        }
        let ours = enabled && called(view, ON_EVERY_PAGE, &registering(scripts)).is_some();
        let frames = following(view, scripts);
        let _ = called(view, ON_EVERY_PAGE, &json!({ "source": crate::web_opens::PAGE_SCRIPT }));
        if ours && frames && scripts.contains(crate::web_typed::SCRIPT) {
            crate::web_typed::followed(view.label());
        }
        go_on();
        Sent { ours, frames }
    }
    fn following(view: &Webview, scripts: &str) -> bool {
        let telling = view.clone();
        let scripts = scripts.to_string();
        let heard = devtools::hear(view, move |method, session, params| {
            let again = bound_again(method);
            if !again.is_empty() {
                crate::web_typed::arrived(telling.label(), session, params);
                devtools::tell(&telling, session, again);
                return;
            }
            if method != "Target.attachedToTarget" {
                return;
            }
            let (session, said) = match attached(params) {
                Some(Attached::Frame(session)) => {
                    (session, bindings().into_iter().chain(in_frame(&scripts)).collect())
                }
                Some(Attached::Held(session)) => (session, vec![let_go()]),
                None => return,
            };
            devtools::tell(&telling, Some(&session), said);
        });
        heard.is_ok() && called(view, "Target.setAutoAttach", &attaching(IN_THE_PAGE)).is_some()
    }
    pub fn value(view: &Webview, expression: &str) -> Option<Value> {
        let tree = called(view, "Page.getFrameTree", &json!({}))?;
        let world = called(view, "Page.createIsolatedWorld", &world_in(frame_of(&tree)?))?;
        let context = context_of(&world)?;
        called(view, "Runtime.evaluate", &evaluating(expression, context))?
            .pointer("/result/value")
            .cloned()
    }
}
#[cfg(test)]
mod tests {
    use super::{
        attached, attaching, context_of, evaluating, frame_of, in_frame, let_go, registering,
        world_in, Attached, Sent, IN_A_FRAME, IN_THE_PAGE, WORLD,
    };
    use serde_json::json;

    #[test]
    fn the_trace_says_what_was_put_in() {
        let all = Sent { ours: true, frames: true };
        assert_eq!(all.said(), "Orden's own scripts in Orden's world");
        let none = Sent::default();
        assert_eq!(none.said(), "Orden's own scripts missing, not in other sites' frames");
    }
    #[test]
    fn orden_s_scripts_are_registered_in_orden_s_world_and_never_the_page_s() {
        let asked = registering("(function () {})()");
        assert_eq!(asked["worldName"], WORLD);
        assert_eq!(asked["source"], "(function () {})()");
        assert!(!WORLD.is_empty());
    }
    #[test]
    fn the_world_is_asked_for_in_the_page_s_own_frame() {
        let tree = json!({ "frameTree": { "frame": { "id": "4F2A" }, "childFrames": [] } });
        assert_eq!(frame_of(&tree), Some("4F2A"));
        assert_eq!(frame_of(&json!({})), None);
        let asked = world_in("4F2A");
        assert_eq!(asked["frameId"], "4F2A");
        assert_eq!(asked["worldName"], WORLD);
    }
    #[test]
    fn a_document_arriving_has_orden_s_binding_put_in_its_world() {
        let again = super::engine::bound_again("Page.frameNavigated");
        let names: Vec<&str> = again
            .iter()
            .map(|(method, params)| {
                assert_eq!(*method, "Runtime.addBinding");
                assert_eq!(params["executionContextName"], WORLD);
                params["name"].as_str().expect("a name")
            })
            .collect();
        assert_eq!(
            names,
            [
                crate::web_opens::BINDING,
                crate::web_swipe::BINDING,
                crate::web_pointer::BINDING,
                crate::web_painted::BINDING,
                crate::web_pass::BINDING,
                crate::web_typed::BINDING
            ]
        );
        assert!(super::engine::bound_again("Runtime.bindingCalled").is_empty());
    }
    #[test]
    fn a_frame_from_another_site_is_followed_and_held_until_it_has_orden_s_world() {
        let asked = attaching(IN_THE_PAGE);
        assert_eq!(asked["autoAttach"], true);
        assert_eq!(asked["waitForDebuggerOnStart"], true);
        assert_eq!(asked["flatten"], true);
        assert_eq!(asked["filter"], json!([{ "type": "iframe" }, { "type": "worker" }]));
        let frame = json!({
            "sessionId": "S1", "targetInfo": { "type": "iframe" }, "waitingForDebugger": true,
        });
        assert_eq!(attached(&frame), Some(Attached::Frame("S1".into())));
        assert_eq!(attached(&json!({})), None);
    }
    #[test]
    fn anything_else_held_at_its_start_is_let_go_and_given_nothing() {
        let mut worker = json!({
            "sessionId": "S2", "targetInfo": { "type": "worker" }, "waitingForDebugger": true,
        });
        assert_eq!(attached(&worker), Some(Attached::Held("S2".into())));
        assert_eq!(let_go().0, "Runtime.runIfWaitingForDebugger");
        worker["waitingForDebugger"] = json!(false);
        assert_eq!(attached(&worker), None);
        let unsaid = json!({ "sessionId": "S4", "targetInfo": { "type": "service_worker" } });
        assert_eq!(attached(&unsaid), None);
    }
    #[test]
    fn a_frame_is_given_orden_s_world_and_always_let_go_last() {
        let sent = in_frame("(function () {})()");
        let methods: Vec<&str> = sent.iter().map(|(method, _)| *method).collect();
        assert_eq!(
            methods,
            [
                "Page.enable",
                "Page.addScriptToEvaluateOnNewDocument",
                "Target.setAutoAttach",
                let_go().0,
            ]
        );
        assert_eq!(sent[1].1["worldName"], WORLD);
        assert_eq!(sent[2].1, attaching(IN_A_FRAME));
        assert_eq!(sent[2].1["filter"], json!([{ "type": "iframe" }, { "type": "worker" }]));
    }
    #[test]
    fn an_expression_runs_in_that_world_and_answers_with_its_value() {
        assert_eq!(context_of(&json!({ "executionContextId": 12 })), Some(12));
        assert_eq!(context_of(&json!({ "executionContextId": "12" })), None);
        assert_eq!(context_of(&json!({})), None);
        let asked = evaluating("1 + 1", 12);
        assert_eq!(asked["contextId"], 12);
        assert_eq!(asked["expression"], "1 + 1");
        assert_eq!(asked["awaitPromise"], true);
        assert_eq!(asked["returnByValue"], true);
    }
}
