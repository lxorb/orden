use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager as _};

pub const UNCLAIMED_FOR: Duration = Duration::from_secs(10);
fn waited(since: Instant, now: Instant) -> bool {
    now.duration_since(since) >= UNCLAIMED_FOR
}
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
    let mut kept = false;
    for (label, view) in app.webviews() {
        if label == window || view.window().label() != window {
            continue;
        }
        match left(&label, crate::downloads::lingers(app, &label)) {
            Left::Lingering => continue,
            Left::Page => {
                kept |= crate::open_page::of(&label, |page| page.unclaimed = Some(now)).is_some();
            }
            Left::Other => {}
        }
        crate::page_hide::out_of_sight(&view);
        let _ = view.hide();
    }
    if !kept {
        return;
    }
    let app = app.clone();
    orden_base::lane::aside(move || {
        std::thread::sleep(UNCLAIMED_FOR);
        let closing = app.clone();
        let _ = app.run_on_main_thread(move || {
            let now = Instant::now();
            let overdue = |since: &mut Instant| waited(*since, now);
            for (page, _) in crate::open_page::each(|page| page.unclaimed.take_if(overdue)) {
                crate::web_tabs::close_page(&closing, &page);
            }
        });
    });
}
pub fn claim(page: &str) -> bool {
    crate::open_page::of(page, |page| page.unclaimed.take()).flatten().is_some()
}
#[cfg(test)]
mod tests {
    use super::{claim, left, waited, Duration, Instant, Left, UNCLAIMED_FOR};

    #[test]
    fn a_page_the_reloaded_app_does_not_claim_in_time_is_closed_and_a_claimed_one_is_kept() {
        let start = Instant::now();
        crate::open_page::built("web-claimed/global");
        crate::open_page::of("web-claimed/global", |page| page.unclaimed = Some(start));
        assert!(claim("web-claimed/global"));
        assert!(!claim("web-claimed/global"));
        assert!(!waited(start, start + Duration::from_secs(1)));
        assert!(waited(start, start + UNCLAIMED_FOR));
    }
    #[test]
    fn a_reload_hides_every_view_the_app_does_not_own_keeps_tab_pages_and_leaves_downloads_alone() {
        assert_eq!(left("web-a", false), Left::Page);
        assert_eq!(left("web-a", true), Left::Lingering);
        assert_eq!(left(&crate::web_tabs::own_page("extension-popup"), false), Left::Other);
    }
}
