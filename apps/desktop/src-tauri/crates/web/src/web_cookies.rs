use crate::web_state::cookies::{ends, listed, now, settable, KEPT_FOR};
use orden_base::Held as _;

pub fn keep(view: &tauri::Webview, done: impl FnOnce() + Send + 'static) {
    use serde_json::json;

    use crate::engine::devtools::call;

    let view = view.clone();
    orden_base::lane::aside(move || {
        if let Ok(said) = call(&view, None, "Network.getAllCookies", &json!({}), PATIENCE) {
            let until = Some(now() + KEPT_FOR);
            let began = std::time::Instant::now();
            for one in listed(said).iter().filter(|one| ends(one).is_none()) {
                let Some(left) = PATIENCE.checked_sub(began.elapsed()) else {
                    break;
                };
                let _ = call(&view, None, "Network.setCookie", &settable(one, until), left);
            }
        }
        done();
    });
}
const PATIENCE: std::time::Duration = std::time::Duration::from_secs(2);
type Then = Box<dyn FnOnce() + Send>;
struct Last(std::sync::Mutex<Option<Then>>);
impl Drop for Last {
    fn drop(&mut self) {
        let then = self.0.held().take();
        if let Some(then) = then {
            then();
        }
    }
}
fn keeps(view: &tauri::Webview) -> bool {
    crate::web_tabs::is_page(view.label()) && !crate::web_tabs::is_private(view.label())
}
pub fn has_pages(window: &tauri::Window) -> bool {
    window.webviews().iter().any(keeps)
}
pub fn kept(views: Vec<tauri::Webview>, then: impl FnOnce() + Send + 'static) {
    let last = std::sync::Arc::new(Last(std::sync::Mutex::new(Some(Box::new(then)))));
    for page in views.into_iter().filter(keeps) {
        let last = last.clone();
        keep(&page.clone(), move || {
            if let Ok(engine) = crate::engine::engine() {
                (engine.save_cookies)(&page, Box::new(move || drop(last)));
            }
        });
    }
}
pub fn end(window: &tauri::Window) {
    let ending = window.clone();
    kept(window.webviews(), move || {
        let _ = ending.destroy();
    });
}
