use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};

use serde_json::Value;

pub const SCRIPT: &str = include_str!("web_typed.js");
pub const BINDING: &str = "ordenTyped";
#[derive(Default)]
struct Typed {
    pages: HashMap<String, Option<bool>>,
}
impl Typed {
    fn followed(&mut self, label: &str) {
        self.pages.entry(label.to_owned()).or_insert(Some(false));
    }
    fn heard(&mut self, label: &str) {
        self.pages.insert(label.to_owned(), Some(true));
    }
    fn arrived(&mut self, label: &str, session: Option<&str>, navigated: &Value) {
        if session.is_some() || navigated.pointer("/frame/parentId").is_some() {
            return;
        }
        if let Some(typed) = self.pages.get_mut(label) {
            let anew = navigated["type"] != "BackForwardCacheRestore";
            *typed = anew.then_some(false);
        }
    }
    fn said(&self, label: &str) -> Option<bool> {
        self.pages.get(label).copied().flatten()
    }
}
static TYPED: LazyLock<Mutex<Typed>> = LazyLock::new(Mutex::default);
pub fn followed(label: &str) {
    TYPED.held().followed(label);
}
pub fn heard(label: &str) {
    TYPED.held().heard(label);
}
pub fn arrived(label: &str, session: Option<&str>, navigated: &Value) {
    TYPED.held().arrived(label, session, navigated);
}
pub fn forget(label: &str) {
    TYPED.held().pages.remove(label);
}
#[must_use]
pub fn said(label: &str) -> Option<bool> {
    TYPED.held().said(label)
}
#[cfg(test)]
mod tests {
    use super::{Typed, BINDING, SCRIPT};
    use serde_json::json;

    #[test]
    fn a_page_is_untyped_only_while_every_frame_of_this_document_was_listened_to() {
        let mut typed = Typed::default();
        assert_eq!(typed.said("p"), None);
        typed.arrived("p", None, &json!({ "frame": { "id": "1" }, "type": "Navigation" }));
        assert_eq!(typed.said("p"), None);
        typed.followed("p");
        assert_eq!(typed.said("p"), Some(false));
        typed.heard("p");
        typed.arrived("p", None, &json!({ "frame": { "id": "2", "parentId": "1" } }));
        typed.arrived("p", Some("another site"), &json!({ "frame": { "id": "3" } }));
        assert_eq!(typed.said("p"), Some(true));
        typed.arrived("p", None, &json!({ "frame": { "id": "1" }, "type": "Navigation" }));
        assert_eq!(typed.said("p"), Some(false));
        let back = json!({ "frame": { "id": "1" }, "type": "BackForwardCacheRestore" });
        typed.arrived("p", None, &back);
        assert_eq!(typed.said("p"), None);
    }
    #[test]
    fn the_script_hears_typing_in_every_frame_and_says_through_the_binding() {
        assert!(SCRIPT.contains(&format!("globalThis.{BINDING}")));
        assert!(SCRIPT.contains("isTrusted"));
        assert!(!SCRIPT.contains("window.top"));
        assert!(!SCRIPT.contains("preventDefault"));
    }
}
