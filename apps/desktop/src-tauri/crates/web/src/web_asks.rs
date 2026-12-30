use std::sync::Arc;

use orden_base::wire::Wire;
use serde::Serialize;
use tauri::{AppHandle, Manager as _};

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
    pub popup: bool,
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
                crate::web_tabs::tab_of(&label).is_some() && app.get_webview(&label).is_some();
            let takes = |kind| crate::web_page_ui::takes(&window, kind);
            match said {
                Ask::Menu(asked) => {
                    is_tab
                        && takes("menu")
                        && MENU.tell(&app, &window, &Asked { tab, asked }).is_ok()
                }
                Ask::Dialog(asked) if !is_tab => engine().is_ok_and(|engine| {
                    (engine.dialog_answer)(asked.id, asked.kind == "beforeunload", None, None)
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
    let answer = engine()?.dialog_answer;
    answered(&app, move || {
        answer(id, ok, text, user);
    })
}
