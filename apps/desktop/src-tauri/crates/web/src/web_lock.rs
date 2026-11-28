use tauri::AppHandle;

const SCRIPT: &str = include_str!("web_lock.js");
#[must_use]
pub fn script(on: bool) -> String {
    format!("globalThis.ordenLockOn = {on};\n{}", SCRIPT.trim().trim_start_matches(';'))
}
#[tauri::command]
pub fn web_lock(app: AppHandle, tab: String, on: bool) -> Result<(), String> {
    crate::web_tabs::found(&app, &tab)?
        .eval(script(on))
        .map_err(|error| format!("that page could not be locked: {error}"))
}
#[cfg(test)]
mod tests {
    use super::script;

    #[test]
    fn the_script_is_told_whether_the_page_is_locked_and_takes_its_listeners_off_again() {
        assert!(script(true).starts_with("globalThis.ordenLockOn = true;\n(function () {"));
        assert!(script(false).starts_with("globalThis.ordenLockOn = false;\n(function () {"));
        assert!(script(true).trim_end().ends_with("})()"));
        assert!(script(true).contains("removeEventListener"));
    }
}
