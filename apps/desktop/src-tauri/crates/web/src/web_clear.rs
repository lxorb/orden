use std::time::Duration;

use serde::Deserialize;
use tauri::{Manager as _, Webview};

use crate::web_state::restore_view::Hidden;

const PATIENCE: Duration = Duration::from_secs(30);
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Clearing {
    pub since: f64,
    pub site: bool,
    pub cache: bool,
}
impl Clearing {
    const fn any(self) -> bool {
        self.site || self.cache
    }
    fn always(self) -> bool {
        self.since <= 0.0
    }
}
#[tauri::command]
pub async fn web_clear(
    webview: Webview,
    stores: Vec<Option<String>>,
    clearing: Clearing,
    sites: Option<Vec<String>>,
) -> Result<(), String> {
    let sites = sites.unwrap_or_default();
    if !clearing.any() {
        return Ok(());
    }
    for store in stores {
        let page = Hidden::open(&webview.window(), store.as_deref()).await?;
        engine::clear(page.view(), clearing, &sites).await?;
    }
    Ok(())
}
#[tauri::command]
pub async fn web_drop(
    webview: Webview,
    store: String,
    sites: Option<Vec<String>>,
) -> Result<bool, String> {
    let data = crate::engine::WebData::named(Some(&store))?;
    if data == crate::engine::WebData::GLOBAL {
        return Err("the shared data is never dropped".to_string());
    }
    let _alone = crate::web_tabs::way_into(&data).lock_owned().await;
    if crate::web_tabs::any_in(webview.app_handle().webviews().keys(), &data) {
        return Ok(false);
    }
    let whole = Clearing { since: 0.0, site: true, cache: true };
    web_clear(webview, vec![Some(store)], whole, sites).await?;
    Ok(true)
}
mod engine {
    use serde_json::{json, Value};

    use super::{Clearing, PATIENCE};

    pub(super) fn asks(clearing: Clearing, sites: &[String]) -> Vec<(&'static str, Value)> {
        let mut asks = Vec::new();
        if clearing.site {
            if clearing.always() {
                asks.push(("Network.clearBrowserCookies", json!({})));
            }
            for origin in sites {
                asks.push((
                    "Storage.clearDataForOrigin",
                    json!({ "origin": origin, "storageTypes": "all" }),
                ));
            }
        }
        if clearing.cache {
            asks.push(("Network.clearBrowserCache", json!({})));
        }
        asks
    }
    pub async fn clear(
        page: &tauri::Webview,
        clearing: Clearing,
        sites: &[String],
    ) -> Result<(), String> {
        let page = page.clone();
        let asks = asks(clearing, sites);
        orden_base::lane::off_the_runtime(move || {
            for (method, params) in asks {
                crate::engine::devtools::call(&page, None, method, &params, PATIENCE)?;
            }
            Ok(())
        })
        .await
    }
}
#[cfg(test)]
mod tests {
    use super::Clearing;

    #[test]
    fn what_the_window_says_is_read() {
        let said: Clearing =
            serde_json::from_str(r#"{"since":1700000000000,"site":true,"cache":false}"#)
                .expect("a clearing");
        assert_eq!(said, Clearing { since: 1_700_000_000_000.0, site: true, cache: false });
        assert!(!said.always());
    }
    #[test]
    fn chromium_is_asked_site_by_site() {
        let sites = vec!["https://a.example".to_string()];
        let ranged = Clearing { since: 5.0, site: true, cache: true };
        let methods: Vec<&str> =
            super::engine::asks(ranged, &sites).into_iter().map(|(method, _)| method).collect();
        assert_eq!(methods, ["Storage.clearDataForOrigin", "Network.clearBrowserCache"]);
        let always = Clearing { since: 0.0, ..ranged };
        assert_eq!(super::engine::asks(always, &sites)[0].0, "Network.clearBrowserCookies");
    }
}
