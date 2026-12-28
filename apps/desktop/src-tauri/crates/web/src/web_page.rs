use orden_base::wire::Wire;
use serde::Serialize;
use tauri::AppHandle;

const PAGE: Wire<Heard> = Wire::new("orden://web-page");
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "said", rename_all = "lowercase")]
enum Said {
    Sound { playing: bool },
    Fill { on: bool },
    Zoom { factor: f64 },
    Step { step: Step },
    Arrived { url: String, failure: Failure },
    Crashed,
    Closed,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Failure {
    Offline,
    Unknown,
    Unreachable,
    Slow,
    Certificate,
    Blocked,
    Other,
}
impl Failure {
    pub fn of(code: i32) -> Option<Self> {
        Some(match code {
            0 | -1 | -3 | -301 | -302 => return None,
            -106 | -21 => Self::Offline,
            -105 | -137 | -6 => Self::Unknown,
            -7 | -118 => Self::Slow,
            -102..=-100 | -104 | -109 | -15 | -324 => Self::Unreachable,
            -107 | -113 | -501 | -299..=-200 => Self::Certificate,
            -10 | -20 | -22 | -27 => Self::Blocked,
            _ => Self::Other,
        })
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    In,
    Out,
    Reset,
}
#[derive(Serialize)]
struct Heard {
    tab: String,
    #[serde(flatten)]
    said: Said,
}
pub fn ended(view: &tauri::Webview) {
    heard(view, Said::Crashed);
}
pub fn closed(view: &tauri::Webview) {
    heard(view, Said::Closed);
}
pub fn failed(app: &AppHandle, page: &str, url: &str, code: i32) {
    if let Some(failure) = Failure::of(code) {
        said_by(app, page, Said::Arrived { url: url.to_string(), failure });
    }
}
pub fn stepped(app: &AppHandle, page: &str, step: Step) {
    said_by(app, page, Said::Step { step });
}
pub fn sounds(view: &tauri::Webview, playing: bool) {
    heard(view, Said::Sound { playing });
}
pub fn filled(app: &AppHandle, page: &str, on: bool) {
    said_by(app, page, Said::Fill { on });
}
fn said_by(app: &AppHandle, page: &str, said: Said) {
    use tauri::Manager;

    if let Some(view) = app.get_webview(page) {
        heard(&view, said);
    }
}
fn heard(view: &tauri::Webview, said: Said) {
    if let Some(tab) = crate::web_tabs::tab_of(view.label()) {
        let _ = PAGE.tell(view, view.window().label(), &Heard { tab, said });
    }
}
pub fn actual_size(app: &AppHandle, window: &str, tab: &str) {
    let Ok(view) = crate::web_tabs::found(app, tab) else {
        return;
    };
    if view.set_zoom(crate::page_scale::web(1.0)).is_ok() {
        let heard = Heard { tab: tab.to_string(), said: Said::Zoom { factor: 1.0 } };
        let _ = PAGE.tell(app, window, &heard);
    }
}
#[tauri::command]
pub fn web_mute(app: AppHandle, tab: String, muted: bool) -> Result<(), String> {
    mute(&crate::web_tabs::found(&app, &tab)?, muted)
}
#[tauri::command]
pub fn web_unfill(app: AppHandle, tab: String) -> Result<(), String> {
    (crate::engine::engine()?.unfill)(&crate::web_tabs::found(&app, &tab)?)
}
pub fn mute(view: &tauri::Webview, muted: bool) -> Result<(), String> {
    (crate::engine::engine()?.mute)(view, muted)
}
#[cfg(test)]
mod tests {
    use super::Failure;

    #[test]
    fn chromium_s_net_errors_are_read_as_what_they_mean() {
        assert_eq!(Failure::of(-3), None);
        assert_eq!(Failure::of(-302), None);
        assert_eq!(Failure::of(-106), Some(Failure::Offline));
        assert_eq!(Failure::of(-105), Some(Failure::Unknown));
        assert_eq!(Failure::of(-118), Some(Failure::Slow));
        assert_eq!(Failure::of(-102), Some(Failure::Unreachable));
        assert_eq!(Failure::of(-202), Some(Failure::Certificate));
        assert_eq!(Failure::of(-20), Some(Failure::Blocked));
        assert_eq!(Failure::of(-310), Some(Failure::Other));
    }
}
