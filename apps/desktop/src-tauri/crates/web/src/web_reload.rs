use tauri::Webview;

pub fn stop(view: &Webview) -> Result<(), String> {
    view.eval("window.stop()").map_err(|error| format!("that page could not be stopped: {error}"))
}
pub fn fresh(view: &Webview) {
    let past_the_cache = serde_json::json!({ "ignoreCache": true });
    crate::engine::devtools::tell(view, None, vec![("Page.reload", past_the_cache)]);
}
