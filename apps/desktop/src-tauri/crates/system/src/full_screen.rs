use orden_base::Held as _;
use std::sync::Mutex;

static FULL: Mutex<Vec<String>> = Mutex::new(Vec::new());
fn note(label: &str, on: bool) {
    let mut full = FULL.held();
    full.retain(|one| one != label);
    if on {
        full.push(label.to_owned());
    }
}
pub fn is_on(label: &str) -> bool {
    FULL.held().iter().any(|one| one == label)
}
#[tauri::command(async)]
pub fn window_fullscreen(window: tauri::Window, on: bool) -> Result<(), String> {
    note(window.label(), on);
    if away() {
        return Ok(());
    }
    window.set_fullscreen(on).map_err(|error| format!("could not change full screen: {error}"))
}
#[tauri::command(async)]
pub fn window_is_fullscreen(window: tauri::Window) -> bool {
    if away() {
        return is_on(window.label());
    }
    window.is_fullscreen().unwrap_or(false)
}
fn away() -> bool {
    orden_placement::placement::asked_away()
}
#[cfg(test)]
mod tests {
    use super::{is_on, note};

    #[test]
    fn a_window_says_what_it_was_last_asked() {
        note("one", true);
        note("one", true);
        note("other", true);
        note("one", false);
        assert!(!is_on("one"));
        assert!(is_on("other"));
        note("other", false);
        assert!(!is_on("other"));
    }
}
