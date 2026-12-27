#[cfg(target_os = "macos")]
pub(crate) mod macos;
#[cfg(any(windows, test))]
mod toast;
#[cfg(windows)]
mod windows;

use orden_base::wire::Wire;
use orden_base::words::is_id;
use orden_base::Held as _;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager as _};

const PRESSED: Wire<()> = Wire::new("orden://notice");
const LONGEST_TAG: usize = 64;
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    pub tag: String,
    pub title: String,
    pub body: String,
    #[cfg_attr(not(any(windows, test)), allow(dead_code))]
    pub from: String,
    #[cfg_attr(not(any(windows, target_os = "macos", test)), allow(dead_code))]
    pub silent: bool,
    pub lead: String,
    #[cfg_attr(not(any(windows, target_os = "macos", test)), allow(dead_code))]
    pub reply: Option<Reply>,
}
#[derive(Clone, Debug, Deserialize)]
#[cfg_attr(not(any(windows, target_os = "macos", test)), allow(dead_code))]
pub struct Reply {
    pub placeholder: String,
    pub send: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct Pressed {
    id: String,
    lead: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip)]
    window: String,
}
static PRESSES: Mutex<Vec<Pressed>> = Mutex::new(Vec::new());
#[derive(Clone, Debug, Serialize)]
pub struct Up {
    id: String,
    #[serde(skip)]
    tag: String,
    lead: String,
}
static UP: Mutex<Option<Vec<Up>>> = Mutex::new(None);
fn in_up<T>(app: &AppHandle, alter: impl FnOnce(&mut Vec<Up>) -> T) -> T {
    let mut held = UP.held();
    alter(held.get_or_insert_with(|| {
        if !probing() {
            forget_left(app);
        }
        Vec::new()
    }))
}
fn named(up: &mut Vec<Up>, name: &str) -> Vec<Up> {
    up.extract_if(.., |one| one.id == name || one.tag == name).collect()
}
fn probing() -> bool {
    orden_placement::placement::away().is_some()
}
#[tauri::command(async)]
pub fn notice_show(webview: tauri::Webview, app: AppHandle, notice: Notice) -> Result<(), String> {
    show(&app, webview.window().label(), notice)
}
pub fn show(app: &AppHandle, window: &str, notice: Notice) -> Result<(), String> {
    if !is_id(&notice.tag, LONGEST_TAG) {
        return Err("a notice is named by plain characters".into());
    }
    if probing() && !(cfg!(windows) && std::env::var_os("ORDEN_PROBE_NOTICES").is_some()) {
        return Ok(());
    }
    let id = crate::reminders::fresh_nonce();
    in_up(app, |up| {
        shown(app, window, &notice, &id, up)?;
        up.retain(|one| one.tag != notice.tag);
        up.push(Up { id, tag: notice.tag, lead: notice.lead });
        Ok(())
    })
}
#[tauri::command(async)]
pub fn notices_up(app: AppHandle) -> Vec<Up> {
    in_up(&app, |up| up.clone())
}
#[tauri::command(async)]
pub fn notice_clear(app: AppHandle, name: String) {
    clear(&app, &name);
}
pub fn clear(app: &AppHandle, name: &str) {
    in_up(app, |up| {
        let gone = named(up, name);
        #[cfg(windows)]
        windows::take_back(app, &gone);
        #[cfg(target_os = "macos")]
        macos::take_back(&gone);
        #[cfg(not(any(windows, target_os = "macos")))]
        drop(gone);
    });
}
pub fn clear_all(app: &AppHandle) {
    #[cfg(windows)]
    windows::clear_all(app);
    #[cfg(target_os = "macos")]
    {
        let _ = app;
        macos::take_back(&UP.held().take().unwrap_or_default());
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = app;
}
fn forget_left(app: &AppHandle) {
    #[cfg(windows)]
    windows::clear_all(app);
    #[cfg(target_os = "macos")]
    macos::forget_left();
    #[cfg(not(windows))]
    let _ = app;
}
#[cfg_attr(not(any(windows, target_os = "macos")), allow(clippy::unnecessary_wraps))]
fn shown(
    app: &AppHandle,
    window: &str,
    notice: &Notice,
    id: &str,
    up: &[Up],
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let _ = (id, up);
        windows::show(app, window, notice, probing()).map_err(|error| error.message())
    }
    #[cfg(target_os = "macos")]
    {
        macos::show(app, window, notice, id, up)
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (window, id, up);
        let (app, title, body) = (app.clone(), notice.title.clone(), notice.body.clone());
        let on_the_window = app.clone();
        let _ = on_the_window.run_on_main_thread(move || {
            if let Some(host) = crate::reminders::host() {
                (host.notify)(&app, title, body);
            }
        });
        Ok(())
    }
}
fn answering(app: &AppHandle, window: &str) -> Option<tauri::Window> {
    app.get_window(window).or_else(|| orden_base::labels::host(app))
}
#[tauri::command(async)]
pub fn notices_pressed(webview: tauri::Webview, app: AppHandle) -> Vec<Pressed> {
    let here = webview.window();
    let mut held = PRESSES.held().clone();
    held.retain(|one| answering(&app, &one.window).is_some_and(|it| it.label() == here.label()));
    held
}
#[tauri::command(async)]
pub fn notice_press_taken(id: String) {
    PRESSES.held().retain(|one| one.id != id);
}
pub fn window_gone(app: &AppHandle) {
    let held = PRESSES.held().clone();
    for window in held.iter().filter_map(|one| answering(app, &one.window)) {
        let _ = PRESSED.tell(app, window.label(), &());
    }
}
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
pub fn answered(app: &AppHandle, window: &str, lead: &str, text: Option<String>) {
    let opens = text.is_none();
    let id = crate::reminders::fresh_nonce();
    PRESSES.held().push(Pressed { id, lead: lead.into(), text, window: window.into() });
    let Some(window) = answering(app, window) else {
        #[cfg(target_os = "macos")]
        if let Some(host) = crate::reminders::host() {
            (host.reopen)(app);
        }
        return;
    };
    if opens {
        let _ = window.show();
        orden_placement::placement::raised(&window);
    }
    let _ = PRESSED.tell(app, window.label(), &());
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_page_reads_a_notice_as_it_writes_one() {
        let read: Notice = serde_json::from_value(serde_json::json!({
            "tag": "c_1", "title": "Lucile", "body": "Hi", "from": "#thesis", "silent": false,
            "lead": "{\"to\":\"todos\"}", "reply": { "placeholder": "Reply", "send": "Send" },
        }))
        .expect("the page's shape");
        assert_eq!(read.reply.map(|reply| reply.send), Some("Send".to_string()));
        let press = |text: Option<&str>| Pressed {
            id: "00ff".into(),
            lead: read.lead.clone(),
            text: text.map(str::to_string),
            window: "main".into(),
        };
        let said = |one: Pressed| serde_json::to_value(one).expect("a press");
        let lead = "{\"to\":\"todos\"}";
        assert_eq!(said(press(None)), serde_json::json!({ "id": "00ff", "lead": lead }));
        assert_eq!(
            said(press(Some("ok"))),
            serde_json::json!({ "id": "00ff", "lead": lead, "text": "ok" })
        );
    }
    #[test]
    fn one_shown_again_is_not_taken_back_by_the_name_of_the_one_before() {
        let one = |id: &str, tag: &str| Up { id: id.into(), tag: tag.into(), lead: String::new() };
        let mut up = vec![one("n2", "c_1"), one("n3", "c_2")];
        assert!(named(&mut up, "n1").is_empty());
        assert_eq!(named(&mut up, "n2").len(), 1);
        assert_eq!(named(&mut up, "c_2").len(), 1);
        assert!(up.is_empty());
    }
    #[test]
    fn a_press_is_held_until_it_is_named_as_taken() {
        let press = |id: &str| Pressed {
            id: id.into(),
            lead: String::new(),
            text: None,
            window: "main".into(),
        };
        PRESSES.held().extend([press("a"), press("b")]);
        notice_press_taken("a".into());
        notice_press_taken("a".into());
        let left: Vec<_> = PRESSES.held().drain(..).map(|one| one.id).collect();
        assert_eq!(left, ["b"]);
    }
}
