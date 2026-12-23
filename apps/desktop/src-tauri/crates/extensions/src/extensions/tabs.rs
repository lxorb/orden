use orden_base::Held as _;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use tauri::{AppHandle, Url};

const LISTINGS: usize = 20;
const AGAIN: std::time::Duration = std::time::Duration::from_secs(1);
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Kept {
    pub store: Option<String>,
    pub private: bool,
}
fn kept_in(profile: &Path) -> Kept {
    Kept {
        store: orden_web::web_stores::of_profile(profile),
        private: profile.as_os_str().is_empty(),
    }
}
type Opened = (Url, Kept);
static EARLY: Mutex<Vec<Opened>> = Mutex::new(Vec::new());
pub type Open = fn(&AppHandle, String, Kept);
static STARTED: OnceLock<(AppHandle, Open)> = OnceLock::new();
pub fn opened(url: Url, profile: PathBuf) {
    let kept = kept_in(&profile);
    let mut early = EARLY.held();
    match STARTED.get() {
        Some((app, open)) => handed(app.clone(), *open, (url, kept)),
        None => early.push((url, kept)),
    }
}
pub fn start(app: &AppHandle, open: Open) {
    let mut early = EARLY.held();
    let _ = STARTED.set((app.clone(), open));
    for one in early.drain(..) {
        handed(app.clone(), open, one);
    }
}
fn handed(app: AppHandle, open: Open, (url, kept): Opened) {
    orden_base::lane::aside(move || {
        let known = || url.scheme() != "chrome-extension" || orden_web::extension_ids::ours(&url);
        for _ in 0..LISTINGS {
            if known() {
                break;
            }
            let _ = super::listed(&app);
            if !known() {
                std::thread::sleep(AGAIN);
            }
        }
        let say = |said: &str| orden_base::logs::say(&app, "info", &format!("extensions: {said}"));
        if orden_web::web_tabs::tab_may_open(&url) {
            say("a tab one opened, as a tab of Orden's");
            open(&app, url.to_string(), kept);
        } else {
            say(&format!("a tab at a {}: address was not opened", url.scheme()));
        }
    });
}
#[cfg(test)]
mod tests {
    use super::{kept_in, Kept};
    use std::path::Path;

    #[test]
    fn a_tab_an_extension_opens_keeps_to_the_web_data_it_was_opened_in() {
        let root = Path::new("/config/chromium");
        assert_eq!(
            kept_in(&root.join("store-note_3f9a0c17e2b4d685")),
            Kept { store: Some("note_3f9a0c17e2b4d685".into()), private: false }
        );
        assert_eq!(kept_in(root), Kept { store: None, private: false });
        assert_eq!(kept_in(Path::new("")), Kept { store: None, private: true });
    }
}
