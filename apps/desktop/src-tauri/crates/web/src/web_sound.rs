use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use orden_base::Held as _;
use serde_json::Value;
use tauri::Webview;

pub const PAGE_SCRIPT: &str = include_str!("web_sound.js");
pub const SCRIPT: &str =
    "addEventListener('orden-sound', (event) => globalThis.ordenSounds?.(String(event.detail)))";
pub const BINDING: &str = "ordenSounds";
type Frames = HashSet<(Option<String>, i64)>;
static SOUNDING: LazyLock<Mutex<HashMap<String, Frames>>> = LazyLock::new(Mutex::default);
fn changed(view: &Webview, change: impl FnOnce(&mut Frames)) {
    let playing = {
        let mut pages = SOUNDING.held();
        let frames = pages.entry(view.label().to_owned()).or_default();
        let before = !frames.is_empty();
        change(frames);
        let now = !frames.is_empty();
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
    changed(view, |frames| {
        if called["payload"] == "true" {
            frames.insert(frame);
        } else {
            frames.remove(&frame);
        }
    });
}
pub fn arrived(view: &Webview, session: Option<&str>, navigated: &Value) {
    if session.is_none() && navigated.pointer("/frame/parentId").is_none() {
        changed(view, HashSet::clear);
    }
}
pub fn left(view: &Webview, session: &str) {
    changed(view, |frames| frames.retain(|(one, _)| one.as_deref() != Some(session)));
}
pub fn forget(label: &str) {
    SOUNDING.held().remove(label);
}
