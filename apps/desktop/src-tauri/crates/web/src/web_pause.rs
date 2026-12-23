use serde_json::json;
use tauri::AppHandle;

const PAUSE: &str = "document.querySelectorAll('audio, video').forEach(function (one) { if (!one.paused) { one.pause(); one.setAttribute('data-orden-paused', '') } })";
const PLAY: &str = "document.querySelectorAll('[data-orden-paused]').forEach(function (one) { one.removeAttribute('data-orden-paused'); one.play().catch(function () {}) })";
#[tauri::command(async)]
pub fn web_pause(app: AppHandle, tab: String, paused: bool) -> Result<bool, String> {
    let view = crate::web_tabs::found(&app, &tab)?;
    if paused {
        crate::web_tabs::on_the_page(&app, view.label(), |view| {
            let _ = view.hide();
        })
        .map_err(|error| format!("that page could not be hidden: {error}"))?;
    }
    let told = if paused {
        vec![
            ("Runtime.evaluate", json!({ "expression": PAUSE })),
            ("Page.setWebLifecycleState", json!({ "state": "frozen" })),
        ]
    } else {
        vec![
            ("Page.setWebLifecycleState", json!({ "state": "active" })),
            ("Runtime.evaluate", json!({ "expression": PLAY })),
        ]
    };
    crate::engine::devtools::tell(&view, None, told);
    Ok(true)
}
#[cfg(test)]
mod tests {
    use super::{PAUSE, PLAY};

    #[test]
    fn what_is_paused_is_marked_and_only_that_plays_again() {
        assert!(PAUSE.contains("if (!one.paused)"));
        assert!(PAUSE.contains("data-orden-paused"));
        assert!(PLAY.starts_with("document.querySelectorAll('[data-orden-paused]')"));
    }
}
