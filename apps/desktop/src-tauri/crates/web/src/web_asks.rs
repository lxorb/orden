use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

use orden_base::Held as _;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter as _, Manager as _, Webview};

use crate::engine::{engine, Page};

fn told(kind: &str, tab: &str, mut said: Value) -> (String, Value) {
    if let Some(id) = said.get("gone") {
        return (format!("orden://web-{kind}-gone"), json!({ "tab": tab, "id": id }));
    }
    let mut asked = said["asked"].take();
    asked["tab"] = tab.into();
    (format!("orden://web-{kind}"), asked)
}
pub fn asking(page: Page, app: &AppHandle, label: &str, window: &str) -> Page {
    let (app, label, window) = (app.clone(), label.to_owned(), window.to_owned());
    crate::engine::asks(
        page,
        Arc::new(move |kind, said| {
            let tab = crate::web_tabs::opened_for(&label).unwrap_or_default();
            if let Some(asked) = said.get("asked") {
                if crate::web_tabs::tab_of(&label).is_none() {
                    return refused(kind, asked);
                }
                if !crate::web_page_ui::takes(&window, kind) {
                    return false;
                }
            }
            let (event, said) = told(kind, tab, said);
            app.emit_to(&window, &event, said).is_ok()
        }),
    )
}
fn refused(kind: &str, asked: &Value) -> bool {
    let (Ok(engine), Some(id)) = (engine(), asked["id"].as_u64()) else {
        return false;
    };
    match kind {
        "dialog" => (engine.dialog_answer)(id, asked["kind"] == "beforeunload", None),
        "permission" => (engine.permission_answer)(id, false),
        _ => false,
    }
}
static SIGNING_IN: LazyLock<Mutex<HashMap<u64, (String, String)>>> = LazyLock::new(Mutex::default);
static NEXT: AtomicU64 = AtomicU64::new(1 << 40);
pub fn signing_in(view: &Webview, app: &AppHandle, window: &str) {
    let (page, app, window) = (view.clone(), app.clone(), window.to_owned());
    let heard = crate::engine::devtools::hear(view, move |method, session, params| {
        let (None, Some(request)) = (session, params["requestId"].as_str()) else {
            return;
        };
        match method {
            "Fetch.requestPaused" => answer_fetch(&page, "Fetch.continueRequest", request, None),
            "Fetch.authRequired" => asked_sign_in(&page, &app, &window, request, params),
            _ => {}
        }
    });
    if heard.is_ok() {
        let patterns = json!([{ "urlPattern": "*", "resourceType": "Document" }]);
        let asked = json!({ "handleAuthRequests": true, "patterns": patterns });
        let patience = std::time::Duration::from_secs(5);
        if let Err(error) =
            crate::engine::devtools::call(view, None, "Fetch.enable", &asked, patience)
        {
            eprintln!("a web tab's sign-ins cannot be asked: {error}");
        }
    }
}
fn asked_sign_in(page: &Webview, app: &AppHandle, window: &str, request: &str, params: &Value) {
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let tab = crate::web_tabs::tab_of(page.label());
    SIGNING_IN.held().insert(id, (page.label().to_owned(), request.to_owned()));
    let shown = tab.filter(|_| crate::web_page_ui::takes(window, "dialog")).is_some_and(|tab| {
        let challenge = &params["authChallenge"];
        let asked = json!({
            "id": id,
            "kind": "sign-in",
            "message": challenge["realm"].as_str().unwrap_or_default(),
            "default": null,
            "origin": challenge["origin"].as_str().filter(|one| !one.is_empty()),
            "reload": false,
        });
        let (event, said) = told("dialog", &tab, json!({ "asked": asked }));
        app.emit_to(window, &event, said).is_ok()
    });
    if !shown {
        SIGNING_IN.held().remove(&id);
        answer_fetch(page, "Fetch.continueWithAuth", request, Some(signed_in(false, None, None)));
    }
}
fn answer_fetch(page: &Webview, method: &'static str, request: &str, auth: Option<Value>) {
    let mut said = json!({ "requestId": request });
    if let Some(auth) = auth {
        said["authChallengeResponse"] = auth;
    }
    crate::engine::devtools::tell(page, None, vec![(method, said)]);
}
fn signed_in(ok: bool, user: Option<String>, password: Option<String>) -> Value {
    match user.filter(|_| ok) {
        Some(user) => json!({
            "response": "ProvideCredentials",
            "username": user,
            "password": password.unwrap_or_default(),
        }),
        None => json!({ "response": "CancelAuth" }),
    }
}
fn answered(app: &AppHandle, answer: impl FnOnce() + Send + 'static) -> Result<(), String> {
    app.run_on_main_thread(answer).map_err(|error| format!("that page was not answered: {error}"))
}
#[tauri::command]
pub fn web_menu_pick(app: AppHandle, id: u64, command: Option<i32>) -> Result<(), String> {
    let pick = engine()?.menu_pick;
    answered(&app, move || {
        pick(id, command);
    })
}
#[tauri::command]
pub fn web_permission_answer(app: AppHandle, id: u64, allow: bool) -> Result<(), String> {
    let answer = engine()?.permission_answer;
    answered(&app, move || {
        answer(id, allow);
    })
}
#[tauri::command]
pub fn web_dialog_answer(
    app: AppHandle,
    id: u64,
    ok: bool,
    text: Option<String>,
    user: Option<String>,
) -> Result<(), String> {
    if let Some((label, request)) = SIGNING_IN.held().remove(&id) {
        let page = app.get_webview(&label).ok_or("that page has closed")?;
        let auth = signed_in(ok, user, text);
        answer_fetch(&page, "Fetch.continueWithAuth", &request, Some(auth));
        return Ok(());
    }
    let answer = engine()?.dialog_answer;
    answered(&app, move || {
        answer(id, ok, text);
    })
}
#[cfg(test)]
mod tests {
    use super::{signed_in, told};
    use serde_json::json;

    #[test]
    fn a_sign_in_is_answered_with_its_user_name_and_password_or_cancelled() {
        assert_eq!(
            signed_in(true, Some("ada".into()), Some("pw".into())),
            json!({ "response": "ProvideCredentials", "username": "ada", "password": "pw" })
        );
        assert_eq!(
            signed_in(false, Some("ada".into()), Some("pw".into())),
            json!({ "response": "CancelAuth" })
        );
        assert_eq!(signed_in(true, None, None), json!({ "response": "CancelAuth" }));
    }
    #[test]
    fn what_a_page_asks_is_said_whole_with_its_tab_and_its_going_by_its_number() {
        let asked = json!({ "id": 5, "origin": "https://a.example", "asks": ["camera"] });
        assert_eq!(
            told("permission", "t1", json!({ "asked": asked })),
            (
                "orden://web-permission".to_owned(),
                json!({ "id": 5, "origin": "https://a.example", "asks": ["camera"], "tab": "t1" })
            )
        );
        assert_eq!(
            told("dialog", "t1", json!({ "gone": 4 })),
            ("orden://web-dialog-gone".to_owned(), json!({ "tab": "t1", "id": 4 }))
        );
    }
}
