use orden_base::wire::Wire;
use tauri::{AppHandle, Manager as _, Webview};

use crate::web_tabs::tab_of;

const INTO_SCRIPT: &str = include_str!("keyboard_into.js");
const LEFT: Wire<Left> = Wire::new("orden://keyboard-left-page");
#[derive(Clone, Debug, serde::Serialize)]
struct Left {
    tab: String,
    next: bool,
}
pub fn window_came_back(app: &AppHandle, window: &str) {
    if orden_placement::placement::away().is_none() {
        if let Some(interface) = app.get_webview(window) {
            let _ = interface.set_focus();
        }
    }
}
fn window_of(app: &AppHandle, page: &str) -> Option<String> {
    let window = app.get_webview(page)?.window().label().to_string();
    (page != window).then_some(window)
}
pub fn pressed(app: &AppHandle, label: &str, press: crate::web_keys::Press, unused: bool) -> bool {
    let Some(window) = window_of(app, label) else {
        return false;
    };
    let Some(said) = crate::web_keys::app_key(&window, press, unused) else {
        if cfg!(target_os = "linux") && !unused {
            if let Some(said) = crate::web_keys::told(press) {
                let _ = crate::web_keys::PRESSED.tell(app, &window, &said);
            }
        }
        return !unused && extension_pressed(app, window, label, press);
    };
    let telling = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = crate::web_keys::PRESSED.tell(&telling, &window, &said);
    });
    true
}
const EXTENSION_KEY: Wire<ExtensionPressed> = Wire::new("orden://extension-key");
#[derive(Clone, Debug, serde::Serialize)]
struct ExtensionPressed {
    tab: String,
    #[serde(flatten)]
    asked: crate::web_keys::ExtensionKey,
}
fn extension_pressed(
    app: &AppHandle,
    window: String,
    label: &str,
    press: crate::web_keys::Press,
) -> bool {
    let tab = tab_of(label).filter(|_| !crate::web_tabs::is_private(label));
    let Some((tab, asked)) = tab.zip(crate::web_keys::extension_key(&window, press)) else {
        return false;
    };
    if !press.repeat {
        let said = ExtensionPressed { tab, asked };
        let telling = app.clone();
        let _ = app.run_on_main_thread(move || {
            let _ = EXTENSION_KEY.tell(&telling, &window, &said);
        });
    }
    true
}
pub fn left(app: &AppHandle, label: &str, next: bool) {
    let (Some(window), Some(tab)) = (window_of(app, label), tab_of(label)) else {
        return;
    };
    let telling = app.clone();
    let _ = app.run_on_main_thread(move || {
        let _ = LEFT.tell(&telling, &window, &Left { tab, next });
    });
}
#[tauri::command]
pub fn keyboard_into(webview: Webview, tab: String, last: bool) -> bool {
    let window = webview.window().label().to_string();
    let Ok(page) = crate::web_tabs::found(webview.app_handle(), &tab) else {
        return false;
    };
    page.window().label() == window
        && page.eval(format!("globalThis.ordenIntoLast = {last};\n{INTO_SCRIPT}")).is_ok()
}
