use std::sync::Mutex;

use orden_base::Held as _;
use tauri::utils::config::Color;
use tauri::{AppHandle, Manager, Webview};

const LINE: &str = "/*! orden-pages ";
const NOTHING: &str = r#"{"clear":false,"sheets":[]}"#;
const WEAR: &str = r"(function () {
  var pages = __PAGES__;
  function wear() {
    document.querySelectorAll('style.orden-page-style').forEach(function (old) { old.remove(); });
    pages.sheets.forEach(function (one) {
      Promise.resolve().then(function () {
        if (!document.documentElement || !new RegExp(one.match).test(location.href)) return;
        var style = document.createElement('style');
        style.className = 'orden-page-style';
        style.textContent = one.css;
        document.documentElement.appendChild(style);
      });
    });
  }
  wear();
  document.addEventListener('DOMContentLoaded', wear);
})()";
static PAGES: Mutex<String> = Mutex::new(String::new());
#[tauri::command]
pub fn wear_page_styles(app: AppHandle, css: String) {
    let mut lines = css.lines().map(str::trim);
    let said = lines.find_map(|line| line.strip_prefix(LINE)?.strip_suffix("*/"));
    let read = serde_json::from_str::<serde_json::Value>(said.unwrap_or(NOTHING));
    *PAGES.held() = read.map_or_else(|_| NOTHING.to_string(), |pages| pages.to_string());
    let views = app.webviews();
    let pages = views.values().filter(|one| crate::web_tabs::is_page(one.label()));
    pages.for_each(worn);
}
pub fn with(scripts: String) -> String {
    let pages = PAGES.held().clone();
    let said = if pages.is_empty() { NOTHING } else { &pages };
    format!("{scripts}{};\n", WEAR.replace("__PAGES__", said))
}
pub fn worn(view: &Webview) {
    let _ = view.eval(with(String::new()));
}
#[must_use]
pub fn ground_of(said: &str) -> Option<Color> {
    let hex = said.trim().strip_prefix('#')?;
    let wide = match hex.len() {
        3 => hex.chars().flat_map(|one| [one, one]).collect::<String>(),
        6 => hex.to_owned(),
        _ => return None,
    };
    let at = |from: usize| u8::from_str_radix(wide.get(from..from + 2)?, 16).ok();
    Some(Color(at(0)?, at(2)?, at(4)?, 255))
}
#[cfg(test)]
mod tests {
    use super::ground_of;
    use tauri::utils::config::Color;

    #[test]
    fn a_ground_is_a_colour_in_hex() {
        assert_eq!(ground_of("#0e1013"), Some(Color(14, 16, 19, 255)));
        assert_eq!(ground_of(" #FBFCFD "), Some(Color(251, 252, 253, 255)));
        assert_eq!(ground_of("#fff"), Some(Color(255, 255, 255, 255)));
        for wrong in ["", "0e1013", "#0e10", "#zzzzzz", "rgb(1,2,3)", "#0e1013ff"] {
            assert_eq!(ground_of(wrong), None, "{wrong}");
        }
    }
}
