use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager as _};

pub const UNCLAIMED_FOR: Duration = Duration::from_secs(10);
#[derive(Default)]
struct Kept {
    pages: HashMap<String, Instant>,
}
impl Kept {
    fn keep(&mut self, page: &str, now: Instant) {
        self.pages.insert(page.to_string(), now);
    }
    fn claim(&mut self, page: &str) -> bool {
        self.pages.remove(page).is_some()
    }
    fn unclaimed(&mut self, now: Instant) -> Vec<String> {
        let waited = |_: &String, since: &mut Instant| now.duration_since(*since) >= UNCLAIMED_FOR;
        self.pages.extract_if(waited).map(|(page, _)| page).collect()
    }
}
static KEPT: LazyLock<Mutex<Kept>> = LazyLock::new(Mutex::default);
#[derive(Debug, PartialEq, Eq)]
enum Left {
    Page,
    Lingering,
    Other,
}
fn left(label: &str, lingering: bool) -> Left {
    if !crate::web_tabs::is_page(label) {
        Left::Other
    } else if lingering {
        Left::Lingering
    } else {
        Left::Page
    }
}
pub fn app_reloaded(app: &AppHandle, window: &str) {
    let now = Instant::now();
    for (label, view) in app.webviews() {
        if label == window || view.window().label() != window {
            continue;
        }
        match left(&label, crate::downloads::lingers(app, &label)) {
            Left::Lingering => continue,
            Left::Page => KEPT.held().keep(&label, now),
            Left::Other => {}
        }
        crate::page_hide::out_of_sight(&view);
        let _ = view.hide();
        crate::keyboard::placed(app, &view, false);
    }
    if KEPT.held().pages.is_empty() {
        return;
    }
    let app = app.clone();
    orden_base::lane::aside(move || {
        std::thread::sleep(UNCLAIMED_FOR);
        let closing = app.clone();
        let _ = app.run_on_main_thread(move || {
            let gone = KEPT.held().unclaimed(Instant::now());
            for page in gone {
                crate::web_tabs::close_page(&closing, &page);
            }
        });
    });
}
pub fn claim(page: &str) -> bool {
    KEPT.held().claim(page)
}
#[cfg(test)]
mod tests {
    use super::{left, Duration, Instant, Kept, Left, UNCLAIMED_FOR};

    #[test]
    fn a_page_the_reloaded_app_does_not_claim_in_time_is_closed_and_a_claimed_one_is_kept() {
        let start = Instant::now();
        let mut kept = Kept::default();
        kept.keep("web-a", start);
        kept.keep("web-b", start);
        assert!(kept.claim("web-a"));
        assert!(!kept.claim("web-a"));
        assert_eq!(kept.unclaimed(start + Duration::from_secs(1)), Vec::<String>::new());
        assert_eq!(kept.unclaimed(start + UNCLAIMED_FOR), vec!["web-b".to_string()]);
        assert!(!kept.claim("web-b"));
    }
    #[test]
    fn a_reload_hides_every_view_the_app_does_not_own_keeps_tab_pages_and_leaves_downloads_alone() {
        assert_eq!(left("web-a", false), Left::Page);
        assert_eq!(left("web-a", true), Left::Lingering);
        assert_eq!(left(&crate::web_tabs::own_page("extension-popup"), false), Left::Other);
    }
}
