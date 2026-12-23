pub const SCRIPT: &str = include_str!("web_media.js");
pub const UNPLAYABLE: &str = "orden-media-unplayable";
const HEARD: &str = "orden://web-unplayable";
pub fn heard(app: &tauri::AppHandle, window: &str, tab: &str) {
    use tauri::Emitter;

    let _ = app.emit_to(window, HEARD, serde_json::json!({ "tab": tab }));
}
#[cfg(test)]
mod tests {
    use super::{SCRIPT, UNPLAYABLE};

    #[test]
    fn the_script_asks_under_the_name_the_crate_reads() {
        assert!(SCRIPT.contains(UNPLAYABLE));
    }
}
