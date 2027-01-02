use orden_base::Held as _;
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::Instant;

use tauri::{async_runtime::Sender, Url};

#[derive(Default)]
pub struct OpenPage {
    pub surface: Option<String>,
    pub waiting: Vec<Sender<()>>,
    pub onward: crate::web_tabs::Onward<Url>,
    pub unclaimed: Option<Instant>,
    pub loading: crate::web_load::Loading,
    pub typed: crate::web_typed::Typed,
    pub shown: Shown,
}
#[derive(Default)]
pub struct Shown {
    pub followed: Option<crate::web_follow::Followed>,
    pub cut: crate::web_cut::Given,
    pub drawing: crate::web_drawing::Watching,
    pub sounds: crate::web_sound::Sounds,
    #[cfg(target_os = "linux")]
    pub lift: crate::page_lift::Said,
}
static PAGES: Mutex<BTreeMap<String, OpenPage>> = Mutex::new(BTreeMap::new());
pub fn built(label: &str) {
    PAGES.held().entry(label.to_owned()).or_default();
}
pub fn gone(label: &str) {
    PAGES.held().remove(label);
}
pub fn of<T>(label: &str, look: impl FnOnce(&mut OpenPage) -> T) -> Option<T> {
    PAGES.held().get_mut(label).map(look)
}
pub fn each<T>(mut look: impl FnMut(&mut OpenPage) -> Option<T>) -> Vec<(String, T)> {
    PAGES.held().iter_mut().filter_map(|(label, page)| Some((label.clone(), look(page)?))).collect()
}
