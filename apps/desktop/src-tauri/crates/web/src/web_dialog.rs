use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};

use orden_base::Held as _;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter as _, Manager as _, Webview};

pub const ASKED: &str = "orden://web-dialog";
pub const GONE: &str = "orden://web-dialog-gone";
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Said {
    pub id: u64,
    pub kind: String,
    pub message: String,
    pub default: Option<String>,
    pub origin: Option<String>,
    pub reload: bool,
}
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Dialog {
    pub tab: String,
    #[serde(flatten)]
    pub said: Said,
}
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Gone {
    pub tab: String,
    pub id: u64,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Heard {
    Asked(Said),
    Gone(u64),
}
#[derive(Debug, PartialEq)]
pub enum Told {
    Asked(Dialog),
    Gone(Gone),
}
#[must_use]
pub fn read(tab: &str, said: serde_json::Value) -> Option<Told> {
    let tab = tab.to_owned();
    Some(match serde_json::from_value(said).ok()? {
        Heard::Asked(said) => Told::Asked(Dialog { tab, said }),
        Heard::Gone(id) => Told::Gone(Gone { tab, id }),
    })
}
pub fn asking(
    page: crate::engine::Page,
    app: &AppHandle,
    label: &str,
    window: &str,
) -> crate::engine::Page {
    let (app, label, window) = (app.clone(), label.to_owned(), window.to_owned());
    let tab = crate::web_tabs::opened_for(&label).unwrap_or_default().to_owned();
    crate::engine::dialogs(
        page,
        Box::new(move |said| match read(&tab, said) {
            Some(Told::Asked(Dialog { said, .. })) if crate::web_tabs::tab_of(&label).is_none() => {
                let leaves = said.kind == "beforeunload";
                crate::engine::engine().is_ok_and(|one| (one.dialog_answer)(said.id, leaves, None))
            }
            Some(Told::Asked(_)) if !crate::web_page_ui::takes(&window, "dialog") => false,
            Some(Told::Asked(dialog)) => app.emit_to(&window, ASKED, dialog).is_ok(),
            Some(Told::Gone(gone)) => app.emit_to(&window, GONE, gone).is_ok(),
            None => false,
        }),
    )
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
    let said = |at: &str| params.pointer(at).and_then(Value::as_str).unwrap_or_default().to_owned();
    let origin = Some(said("/authChallenge/origin")).filter(|one| !one.is_empty());
    let tab = crate::web_tabs::tab_of(page.label());
    let dialog = tab.filter(|_| crate::web_page_ui::takes(window, "dialog")).map(|tab| Dialog {
        tab,
        said: Said {
            id,
            kind: "sign-in".into(),
            message: said("/authChallenge/realm"),
            default: None,
            origin,
            reload: false,
        },
    });
    SIGNING_IN.held().insert(id, (page.label().to_owned(), request.to_owned()));
    if dialog.is_some_and(|dialog| app.emit_to(window, ASKED, dialog).is_ok()) {
        return;
    }
    SIGNING_IN.held().remove(&id);
    answer_fetch(page, "Fetch.continueWithAuth", request, Some(signed_in(false, None, None)));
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
#[tauri::command]
pub fn web_dialog_answer(
    app: AppHandle,
    tab: String,
    id: u64,
    ok: bool,
    text: Option<String>,
    user: Option<String>,
) -> Result<(), String> {
    let _ = tab;
    if let Some((label, request)) = SIGNING_IN.held().remove(&id) {
        let page = app.get_webview(&label).ok_or("that page has closed")?;
        let auth = signed_in(ok, user, text);
        answer_fetch(&page, "Fetch.continueWithAuth", &request, Some(auth));
        return Ok(());
    }
    let answer = crate::engine::engine()?.dialog_answer;
    tauri::Manager::run_on_main_thread(&app, move || {
        answer(id, ok, text);
    })
    .map_err(|error| format!("that dialog could not be answered: {error}"))
}
#[cfg(test)]
mod tests {
    use super::{read, signed_in, Told, ASKED, GONE};

    #[test]
    fn a_sign_in_is_answered_with_its_user_name_and_password_or_cancelled() {
        assert_eq!(
            signed_in(true, Some("ada".into()), Some("pw".into())),
            serde_json::json!({ "response": "ProvideCredentials", "username": "ada", "password": "pw" })
        );
        assert_eq!(
            signed_in(false, Some("ada".into()), Some("pw".into())),
            serde_json::json!({ "response": "CancelAuth" })
        );
        assert_eq!(signed_in(true, None, None), serde_json::json!({ "response": "CancelAuth" }));
    }

    #[test]
    fn a_page_s_dialog_is_said_as_orden_web_dialog_and_its_going_as_orden_web_dialog_gone() {
        assert_eq!(ASKED, "orden://web-dialog");
        assert_eq!(GONE, "orden://web-dialog-gone");
        let said = serde_json::json!({ "id": 4, "kind": "prompt", "message": "Name?", "default": "",
            "origin": "https://a.example", "reload": false });
        let Some(Told::Asked(dialog)) = read("t1", serde_json::json!({ "asked": said.clone() }))
        else {
            panic!("a dialog");
        };
        let mut wanted = said;
        wanted["tab"] = serde_json::json!("t1");
        assert_eq!(serde_json::to_value(&dialog).expect("json"), wanted);
        let Some(Told::Gone(gone)) = read("t1", serde_json::json!({ "gone": 4 })) else {
            panic!("a dialog gone");
        };
        assert_eq!(
            serde_json::to_value(&gone).expect("json"),
            serde_json::json!({ "tab": "t1", "id": 4 })
        );
        assert_eq!(read("t1", serde_json::json!({ "asked": { "id": 1 } })), None);
    }
}
