use std::time::Duration;

use serde_json::json;
use tauri::{AppHandle, Manager as _};

use crate::engines::View;
use orden_agents::endpoint::{self, SOON};
use orden_agents::grants::Spaces;
use orden_agents::verbs::{window, ReaderTab};

const LENDING: Duration = Duration::from_secs(15);
fn listed(app: &AppHandle) -> Option<Vec<ReaderTab>> {
    endpoint::ask(app, window::READER_TABS, json!({}), SOON)
        .ok()
        .and_then(|value| serde_json::from_value(value).ok())
}
pub fn every_tab(app: &AppHandle) -> Vec<ReaderTab> {
    listed(app).unwrap_or_else(|| pages(app))
}
pub fn tabs(app: &AppHandle, spaces: &Spaces) -> Vec<ReaderTab> {
    listed(app)
        .unwrap_or_default()
        .into_iter()
        .filter(|tab| match (spaces, &tab.space) {
            (Spaces::All(_), _) => true,
            (Spaces::Named(_), None) => false,
            (Spaces::Named(_), Some(space)) => spaces.reach(space),
        })
        .collect()
}
fn pages(app: &AppHandle) -> Vec<ReaderTab> {
    app.webviews()
        .into_iter()
        .filter_map(|(label, view)| {
            Some(ReaderTab {
                id: orden_web::web_tabs::tab_of(&label)?,
                title: String::new(),
                url: view.url().map(|url| url.to_string()).unwrap_or_default(),
                space: None,
                front: false,
                on_screen: false,
            })
        })
        .collect()
}
pub fn page(app: &AppHandle, tab: &str) -> Option<View> {
    let _ = endpoint::ask(app, window::LEND, json!({ "tab": tab }), LENDING);
    crate::engines::view(app, &orden_web::web_tabs::label_of(tab)?)
}
