use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use orden_base::Held as _;
use serde_json::Value;
use tauri::Webview;

pub const PAGE_SCRIPT: &str = include_str!("web_sound.js");
pub const SCRIPT: &str =
    "addEventListener('orden-sound', (event) => globalThis.ordenSounds?.(String(event.detail)))";
pub const BINDING: &str = "ordenSounds";
#[derive(Default)]
struct Page {
    sounding: HashSet<(Option<String>, i64)>,
    tops: HashMap<String, String>,
}
impl Page {
    fn hushed(&mut self, session: &str) {
        self.sounding.retain(|(one, _)| one.as_deref() != Some(session));
    }
}
static PAGES: LazyLock<Mutex<HashMap<String, Page>>> = LazyLock::new(Mutex::default);
fn changed(view: &Webview, change: impl FnOnce(&mut Page)) {
    let playing = {
        let mut pages = PAGES.held();
        let page = pages.entry(view.label().to_owned()).or_default();
        let before = !page.sounding.is_empty();
        change(page);
        let now = !page.sounding.is_empty();
        (now != before).then_some(now)
    };
    if let Some(playing) = playing {
        crate::web_page::sounds(view, playing);
    }
}
pub fn heard(view: &Webview, session: Option<&str>, called: &Value) {
    let Some(context) = called["executionContextId"].as_i64() else {
        return;
    };
    let frame = (session.map(str::to_owned), context);
    changed(view, |page| {
        if called["payload"] == "true" {
            page.sounding.insert(frame);
        } else {
            page.sounding.remove(&frame);
        }
    });
}
pub fn joined(view: &Webview, session: &str, frame: &Value) {
    if let Some(frame) = frame.as_str() {
        changed(view, |page| {
            page.tops.insert(session.to_owned(), frame.to_owned());
        });
    }
}
pub fn arrived(view: &Webview, session: Option<&str>, navigated: &Value) {
    let frame = &navigated["frame"];
    changed(view, |page| match session {
        None if frame.get("parentId").is_none() => page.sounding.clear(),
        Some(session) if page.tops.get(session).is_some_and(|top| frame["id"] == *top) => {
            page.hushed(session);
        }
        _ => {}
    });
}
pub fn left(view: &Webview, session: &str) {
    changed(view, |page| {
        page.tops.remove(session);
        page.hushed(session);
    });
}
pub fn forget(label: &str) {
    PAGES.held().remove(label);
}
