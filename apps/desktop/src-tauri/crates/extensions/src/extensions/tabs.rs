use orden_base::Held as _;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use tauri::{AppHandle, Url};

static APP: OnceLock<AppHandle> = OnceLock::new();
const LISTINGS: usize = 20;
const AGAIN: std::time::Duration = std::time::Duration::from_secs(1);
type Opened = (Url, Option<String>);
static EARLY: Mutex<Vec<Opened>> = Mutex::new(Vec::new());
pub type Open = fn(&AppHandle, String, Option<String>);
static OPEN: OnceLock<Open> = OnceLock::new();
pub fn opened(url: Url, profile: PathBuf) {
    let store = orden_web::web_stores::of_profile(&profile);
    let mut early = EARLY.held();
    match APP.get() {
        Some(app) => handed(app.clone(), (url, store)),
        None => early.push((url, store)),
    }
}
pub fn start(app: &AppHandle, open: Open) {
    let mut early = EARLY.held();
    let _ = OPEN.set(open);
    let _ = APP.set(app.clone());
    for one in early.drain(..) {
        handed(app.clone(), one);
    }
}
fn handed(app: AppHandle, (url, store): Opened) {
    std::thread::spawn(move || {
        let unknown =
            |url: &Url| url.scheme() == "chrome-extension" && !orden_web::extension_ids::ours(url);
        for _ in 0..LISTINGS {
            if !unknown(&url) {
                break;
            }
            let _ = super::listed(&app);
            if unknown(&url) {
                std::thread::sleep(AGAIN);
            }
        }
        if orden_web::web_tabs::tab_may_open(&url) {
            orden_base::logs::say(
                &app,
                "info",
                "extensions: a tab one opened, as a tab of Orden's",
            );
            if let Some(open) = OPEN.get() {
                open(&app, url.to_string(), store);
            }
        } else {
            orden_base::logs::say(
                &app,
                "info",
                &format!("extensions: a tab at a {}: address was not opened", url.scheme()),
            );
        }
    });
}
