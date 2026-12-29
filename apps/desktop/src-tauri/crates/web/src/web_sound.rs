use std::collections::{HashMap, HashSet};

use serde_json::Value;
use tauri::Webview;

pub const PAGE_SCRIPT: &str = include_str!("web_sound.js");
pub const SCRIPT: &str =
    "addEventListener('orden-sound', (event) => globalThis.ordenSounds?.(String(event.detail)))";
pub const BINDING: &str = "ordenSounds";
#[derive(Default)]
pub struct Sounds {
    sounding: HashSet<(Option<String>, i64)>,
    tops: HashMap<String, String>,
}
impl Sounds {
    fn hushed(&mut self, session: &str) {
        self.sounding.retain(|(one, _)| one.as_deref() != Some(session));
    }
}
fn changed(view: &Webview, change: impl FnOnce(&mut Sounds)) {
    let playing = crate::open_page::of(view.label(), |page| {
        let sounds = &mut page.shown.sounds;
        let before = !sounds.sounding.is_empty();
        change(sounds);
        let now = !sounds.sounding.is_empty();
        (now != before).then_some(now)
    });
    if let Some(playing) = playing.flatten() {
        crate::web_page::sounds(view, playing);
    }
}
pub fn frames(view: &Webview) -> Vec<String> {
    crate::open_page::of(view.label(), |page| page.shown.sounds.tops.keys().cloned().collect())
        .unwrap_or_default()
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
