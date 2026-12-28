use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};

use orden_base::wire::Wire;
use orden_base::Held as _;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager as _, Webview};

use crate::engine::{engine, Page};

const MENU: Wire<Asked<Menu>> = Wire::new("orden://web-menu");
const DIALOG: Wire<Asked<Dialog>> = Wire::new("orden://web-dialog");
const DIALOG_GONE: Wire<Gone> = Wire::new("orden://web-dialog-gone");
const PERMISSION: Wire<Asked<Permission>> = Wire::new("orden://web-permission");
const PERMISSION_GONE: Wire<Gone> = Wire::new("orden://web-permission-gone");
pub enum Ask {
    Menu(Menu),
    Dialog(Dialog),
    DialogGone(u64),
    Permission(Permission),
    PermissionGone(u64),
}
#[derive(Serialize)]
struct Asked<T> {
    tab: String,
    #[serde(flatten)]
    asked: T,
}
#[derive(Serialize)]
struct Gone {
    tab: String,
    id: u64,
}
#[derive(Serialize)]
pub struct Menu {
    pub id: u64,
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
    pub link: Option<String>,
    pub image: Option<String>,
    pub keys: bool,
    pub items: Vec<MenuItem>,
}
#[derive(Serialize)]
pub struct MenuItem {
    pub command: i32,
    pub label: String,
    pub kind: &'static str,
    pub enabled: bool,
    pub checked: bool,
    pub does: Option<&'static str>,
    pub name: Option<&'static str>,
    pub items: Vec<MenuItem>,
}
#[derive(Serialize)]
pub struct Dialog {
    pub id: u64,
    pub kind: &'static str,
    pub message: String,
    pub default: Option<String>,
    pub origin: Option<String>,
    pub reload: bool,
}
#[derive(Serialize)]
pub struct Permission {
    pub id: u64,
    pub origin: String,
    pub asks: Vec<&'static str>,
}
pub fn asking(page: Page, app: &AppHandle, label: &str, window: &str) -> Page {
    let (app, label, window) = (app.clone(), label.to_owned(), window.to_owned());
    crate::engine::asks(
        page,
        Arc::new(move |said| {
            let tab = crate::web_tabs::opened_for(&label).unwrap_or_default().to_owned();
            let is_tab =
                crate::web_tabs::tab_of(&label).is_some() && !crate::web_tabs::is_ending(&label);
            let takes = |kind| crate::web_page_ui::takes(&window, kind);
            match said {
                Ask::Menu(asked) => {
                    is_tab
                        && takes("menu")
                        && MENU.tell(&app, &window, &Asked { tab, asked }).is_ok()
                }
                Ask::Dialog(asked) if !is_tab => engine().is_ok_and(|engine| {
                    (engine.dialog_answer)(asked.id, asked.kind == "beforeunload", None)
                }),
                Ask::Dialog(asked) => {
                    takes("dialog") && DIALOG.tell(&app, &window, &Asked { tab, asked }).is_ok()
                }
                Ask::Permission(asked) if !is_tab => {
                    engine().is_ok_and(|engine| (engine.permission_answer)(asked.id, false))
                }
                Ask::Permission(asked) => {
                    takes("permission")
                        && PERMISSION.tell(&app, &window, &Asked { tab, asked }).is_ok()
                }
                Ask::DialogGone(id) => DIALOG_GONE.tell(&app, &window, &Gone { tab, id }).is_ok(),
                Ask::PermissionGone(id) => {
                    PERMISSION_GONE.tell(&app, &window, &Gone { tab, id }).is_ok()
                }
            }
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
    let tab = crate::web_tabs::tab_of(page.label());
    SIGNING_IN.held().insert(id, (page.label().to_owned(), request.to_owned()));
    let shown = tab.filter(|_| crate::web_page_ui::takes(window, "dialog")).is_some_and(|tab| {
        let challenge = &params["authChallenge"];
        let asked = Dialog {
            id,
            kind: "sign-in",
            message: challenge["realm"].as_str().unwrap_or_default().to_owned(),
            default: None,
            origin: challenge["origin"].as_str().filter(|one| !one.is_empty()).map(str::to_owned),
            reload: false,
        };
        DIALOG.tell(app, window, &Asked { tab, asked }).is_ok()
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
    use super::signed_in;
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
}
