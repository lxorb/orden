use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::mpsc::{sync_channel, Receiver, Sender, SyncSender};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{Manager as _, Webview};
use tauri_runtime_cef::{allocate_devtools_message_id, DevToolsProtocol, WebviewCefExt as _};

type Hearing = Arc<dyn Fn(&str, Option<&str>, &Value) + Send + Sync>;
#[derive(Default)]
struct Page {
    waiting: Mutex<HashMap<i64, SyncSender<Result<Value, String>>>>,
    hearing: Mutex<Vec<Hearing>>,
    observed: Mutex<bool>,
}
type Waits = Receiver<Result<Value, String>>;
const CLOSED: &str = "the page has closed";
type Pages = Mutex<HashMap<String, Arc<Page>>>;
static PAGES: LazyLock<Pages> = LazyLock::new(Mutex::default);
fn standing(view: &Webview) -> Result<(), String> {
    let own = |one: &Webview| std::ptr::from_ref(&*one.resources_table()).addr();
    let now = view.app_handle().get_webview(view.label());
    now.filter(|now| own(now) == own(view)).map(|_| ()).ok_or_else(|| CLOSED.to_string())
}
fn page(view: &Webview) -> Result<Arc<Page>, String> {
    let found = page_in(&PAGES, view.label(), |made| {
        standing(view)?;
        let heard = Arc::clone(made);
        view.on_dev_tools_protocol(move |said| {
            if let DevToolsProtocol::Message(raw) = said {
                if let Ok(message) = serde_json::from_slice::<Value>(&raw) {
                    read(&heard, &message);
                }
            }
        })
        .map_err(|error| format!("the page's agent could not be reached: {error}"))
    })?;
    standing(view).map(|()| found)
}
fn page_in(
    pages: &Pages,
    label: &str,
    register: impl FnOnce(&Arc<Page>) -> Result<(), String>,
) -> Result<Arc<Page>, String> {
    let found = Arc::clone(pages.held().entry(label.to_string()).or_default());
    let mut observed = found.observed.held();
    if !*observed {
        register(&found)?;
        *observed = true;
    }
    drop(observed);
    Ok(found)
}
fn read(page: &Page, message: &Value) {
    let session = message.get("sessionId").and_then(Value::as_str);
    if let Some(id) = message.get("id").and_then(Value::as_i64) {
        let waiting = page.waiting.held().remove(&id);
        if let Some(waiting) = waiting {
            let _ = waiting.try_send(answer(message));
        }
        return;
    }
    let Some(method) = message.get("method").and_then(Value::as_str) else {
        return;
    };
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let hearing = page.hearing.held().clone();
    for one in hearing {
        one(method, session, &params);
    }
}
struct Said<V> {
    view: V,
    id: i64,
    words: Vec<u8>,
}
static LINE: LazyLock<Sender<Said<Webview>>> =
    LazyLock::new(|| orden_base::lane::lane(|said| handed_to_the_page(&said)));
fn handed_to_the_page(said: &Said<Webview>) {
    if let Err(error) = said.view.send_dev_tools_message(&said.words) {
        let page = PAGES.held().get(said.view.label()).cloned();
        let waiting = page.and_then(|page| page.waiting.held().remove(&said.id));
        if let Some(waiting) = waiting {
            let _ =
                waiting.try_send(Err(format!("the page's agent could not be reached: {error}")));
        }
    }
}
fn said_in<V: Clone>(
    line: &Sender<Said<V>>,
    view: &V,
    session: Option<&str>,
    said: &[(&'static str, Value)],
) {
    for (method, params) in said {
        let Ok(id) = allocate_devtools_message_id() else {
            return;
        };
        let id = i64::from(id);
        let words = asking(id, method, params, session).to_string().into_bytes();
        let _ = line.send(Said { view: view.clone(), id, words });
    }
}
fn waits(pages: &Pages, label: &str, page: &Arc<Page>, id: i64) -> Result<Waits, String> {
    let pages = pages.held();
    if !pages.get(label).is_some_and(|now| Arc::ptr_eq(now, page)) {
        return Err(CLOSED.to_string());
    }
    let (answered, waiting) = sync_channel(1);
    page.waiting.held().insert(id, answered);
    Ok(waiting)
}
pub(super) fn answer(message: &Value) -> Result<Value, String> {
    if let Some(error) = message.get("error") {
        return Err(error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("the page refused")
            .to_string());
    }
    Ok(message.get("result").cloned().unwrap_or(Value::Null))
}
pub(super) fn asking(id: i64, method: &str, params: &Value, session: Option<&str>) -> Value {
    let mut message = json!({ "id": id, "method": method, "params": params });
    if let Some(session) = session {
        message["sessionId"] = Value::from(session);
    }
    message
}
pub fn call(
    view: &Webview,
    session: Option<&str>,
    method: &str,
    params: &Value,
    patience: Duration,
) -> Result<Value, String> {
    let page = page(view)?;
    let id = i64::from(
        allocate_devtools_message_id()
            .map_err(|_| "the page's agent has answered all it will".to_string())?,
    );
    let waiting = waits(&PAGES, view.label(), &page, id)?;
    let words = asking(id, method, params, session).to_string().into_bytes();
    let _ = LINE.send(Said { view: view.clone(), id, words });
    let outcome = if orden_base::lane::on_window_thread() {
        orden_base::logs::say(
            view.app_handle(),
            "warn",
            &format!("stall: {method} was asked on the window's thread, which answers it"),
        );
        Err(format!("{method} cannot be answered on the window's thread"))
    } else {
        let answered = waiting.recv_timeout(patience);
        answered.unwrap_or_else(|_| Err(format!("the page did not answer {method}")))
    };
    page.waiting.held().remove(&id);
    outcome
}
pub fn tell(view: &Webview, session: Option<&str>, said: Vec<(&'static str, Value)>) {
    said_in(&LINE, view, session, &said);
}
pub fn hear(
    view: &Webview,
    heard: impl Fn(&str, Option<&str>, &Value) + Send + Sync + 'static,
) -> Result<(), String> {
    page(view)?.hearing.held().push(Arc::new(heard));
    Ok(())
}
pub fn let_go_of(label: &str) {
    forget(&PAGES, label);
}
fn forget(pages: &Pages, label: &str) {
    if let Some(page) = pages.held().remove(label) {
        page.waiting.held().clear();
    }
}
#[cfg(test)]
mod tests {
    use orden_base::Held as _;
    use serde_json::json;

    use std::sync::mpsc::channel;
    use std::sync::Arc;
    use std::time::Duration;

    use super::{answer, asking, forget, page_in, read, said_in, waits, Page, Pages, Said};

    #[test]
    fn what_a_page_is_told_reaches_it_in_the_order_it_was_said() {
        let (arrived, heard) = channel();
        let (all_said, waiting) = channel::<()>();
        let line = orden_base::lane::lane(move |said: Said<u8>| {
            let _ = waiting.recv();
            arrived.send(said.view).unwrap();
        });
        for view in 0..20 {
            said_in(&line, &view, None, &[("Input.dispatchDragEvent", json!({}))]);
        }
        drop((line, all_said));
        assert_eq!(heard.iter().collect::<Vec<_>>(), (0..20).collect::<Vec<u8>>());
    }

    #[test]
    fn a_page_closing_never_waits_for_another_being_registered() {
        let pages: Arc<Pages> = Arc::default();
        let (registering, registered) = channel();
        let (window, waiting_for_window) = channel::<()>();
        let building = Arc::clone(&pages);
        let builder = orden_base::lane::beside(move || {
            page_in(&building, "web-a", |_| {
                registering.send(()).unwrap();
                waiting_for_window.recv().map_err(|error| error.to_string())
            })
            .map(|_| ())
        });
        registered.recv().unwrap();
        let (closed, closing) = channel();
        let window_thread = Arc::clone(&pages);
        orden_base::lane::aside(move || {
            forget(&window_thread, "web-b");
            closed.send(()).unwrap();
        });
        let answered = closing.recv_timeout(Duration::from_secs(5));
        window.send(()).unwrap();
        builder.join().unwrap();
        assert!(answered.is_ok(), "closing a page waited for another being registered");
    }
    #[test]
    fn a_page_is_observed_once_and_after_a_failure_again() {
        let pages = Pages::default();
        let mut tries = 0;
        let failed = page_in(&pages, "web-a", |_| {
            tries += 1;
            Err("not yet".to_string())
        });
        assert!(failed.is_err());
        let first = page_in(&pages, "web-a", |_| {
            tries += 1;
            Ok(())
        })
        .unwrap();
        let again = page_in(&pages, "web-a", |_| {
            tries += 1;
            Ok(())
        })
        .unwrap();
        assert_eq!(tries, 2);
        assert!(Arc::ptr_eq(&first, &again));
        forget(&pages, "web-a");
        let fresh = page_in(&pages, "web-a", |_| Ok(())).unwrap();
        assert!(!Arc::ptr_eq(&first, &fresh));
    }
    #[test]
    fn a_page_that_closes_ends_every_wait_for_its_answer() {
        let pages = Pages::default();
        let page = page_in(&pages, "web-a", |_| Ok(())).unwrap();
        let waiting = waits(&pages, "web-a", &page, 1).unwrap();
        forget(&pages, "web-a");
        assert_eq!(waiting.try_recv(), Err(std::sync::mpsc::TryRecvError::Disconnected));
        assert!(waits(&pages, "web-a", &page, 2).is_err());
    }
    #[test]
    fn an_answer_is_its_result_or_the_agent_s_words() {
        assert_eq!(
            answer(&json!({ "id": 3, "result": { "identifier": "4" } })),
            Ok(json!({ "identifier": "4" }))
        );
        assert_eq!(
            answer(&json!({ "id": 3, "error": { "code": -32000, "message": "No frame" } })),
            Err("No frame".to_string())
        );
        assert_eq!(answer(&json!({ "id": 4 })), Ok(json!(null)));
    }
    #[test]
    fn a_call_names_its_session_only_when_it_has_one() {
        let page = asking(7, "Runtime.evaluate", &json!({ "expression": "1" }), None);
        assert!(page.get("sessionId").is_none());
        let frame = asking(7, "Runtime.evaluate", &json!({}), Some("S1"));
        assert_eq!(frame["sessionId"], "S1");
        assert_eq!(frame["id"], 7);
    }
    #[test]
    fn an_event_reaches_every_hearer_with_its_session() {
        let page = Page::default();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let noting = seen.clone();
        page.hearing.held().push(std::sync::Arc::new(
            move |method: &str, session: Option<&str>, _: &serde_json::Value| {
                noting.held().push((method.to_string(), session.map(str::to_string)));
            },
        ));
        read(
            &page,
            &json!({ "method": "Target.attachedToTarget", "params": {}, "sessionId": "S9" }),
        );
        read(&page, &json!({ "id": 99, "result": {} }));
        assert_eq!(
            *seen.held(),
            vec![("Target.attachedToTarget".to_string(), Some("S9".to_string()))]
        );
    }
}
