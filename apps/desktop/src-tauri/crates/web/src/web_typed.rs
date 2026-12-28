use serde_json::Value;

pub const SCRIPT: &str = include_str!("web_typed.js");
pub const BINDING: &str = "ordenTyped";
#[derive(Clone, Copy, Default, PartialEq)]
pub enum Typed {
    #[default]
    Unheard,
    Unsure,
    No,
    Yes,
}
impl Typed {
    fn followed(&mut self) {
        if *self == Self::Unheard {
            *self = Self::No;
        }
    }
    fn arrived(&mut self, session: Option<&str>, navigated: &Value) {
        let within = session.is_some() || navigated.pointer("/frame/parentId").is_some();
        if !within && *self != Self::Unheard {
            let back = navigated["type"] == "BackForwardCacheRestore";
            *self = if back { Self::Unsure } else { Self::No };
        }
    }
    fn said(self) -> Option<bool> {
        match self {
            Self::Unheard | Self::Unsure => None,
            Self::No => Some(false),
            Self::Yes => Some(true),
        }
    }
}
pub fn followed(label: &str) {
    crate::open_page::of(label, |page| page.typed.followed());
}
pub fn heard(label: &str) {
    crate::open_page::of(label, |page| page.typed = Typed::Yes);
}
pub fn arrived(label: &str, session: Option<&str>, navigated: &Value) {
    crate::open_page::of(label, |page| page.typed.arrived(session, navigated));
}
#[must_use]
pub fn said(label: &str) -> Option<bool> {
    crate::open_page::of(label, |page| page.typed.said()).flatten()
}
#[cfg(test)]
mod tests {
    use super::{Typed, BINDING, SCRIPT};
    use serde_json::json;

    #[test]
    fn a_page_is_untyped_only_while_every_frame_of_this_document_was_listened_to() {
        let mut typed = Typed::default();
        assert_eq!(typed.said(), None);
        typed.arrived(None, &json!({ "frame": { "id": "1" }, "type": "Navigation" }));
        assert_eq!(typed.said(), None);
        typed.followed();
        assert_eq!(typed.said(), Some(false));
        typed = Typed::Yes;
        typed.arrived(None, &json!({ "frame": { "id": "2", "parentId": "1" } }));
        typed.arrived(Some("another site"), &json!({ "frame": { "id": "3" } }));
        assert_eq!(typed.said(), Some(true));
        typed.arrived(None, &json!({ "frame": { "id": "1" }, "type": "Navigation" }));
        assert_eq!(typed.said(), Some(false));
        let back = json!({ "frame": { "id": "1" }, "type": "BackForwardCacheRestore" });
        typed.arrived(None, &back);
        assert_eq!(typed.said(), None);
    }
    #[test]
    fn the_script_hears_typing_in_every_frame_and_says_through_the_binding() {
        assert!(SCRIPT.contains(&format!("globalThis.{BINDING}")));
        assert!(SCRIPT.contains("isTrusted"));
        assert!(!SCRIPT.contains("window.top"));
        assert!(!SCRIPT.contains("preventDefault"));
    }
}
