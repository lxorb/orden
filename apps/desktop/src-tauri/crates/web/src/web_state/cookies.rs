use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{json, Map, Value};
use tauri::Webview;

use super::cdp;

pub const KEPT_FOR: f64 = 400.0 * 24.0 * 60.0 * 60.0;
const SET: [&str; 10] = [
    "name",
    "value",
    "path",
    "secure",
    "httpOnly",
    "sameSite",
    "priority",
    "partitionKey",
    "sourceScheme",
    "sourcePort",
];
pub fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |since| since.as_secs_f64())
}
pub fn listed(mut answered: Value) -> Vec<Value> {
    let list = answered.pointer_mut("/cookies").and_then(Value::as_array_mut);
    list.map(std::mem::take).unwrap_or_default()
}
pub fn ends(cookie: &Value) -> Option<f64> {
    cookie["expires"].as_f64().filter(|_| cookie["session"] != true)
}
pub fn settable(cookie: &Value, session_until: Option<f64>) -> Value {
    let kept = |key: &&str| Some(((*key).to_owned(), cookie.get(*key)?.clone()));
    let mut out: Map<String, Value> = SET.iter().filter_map(kept).collect();
    let domain = cookie["domain"].as_str().unwrap_or_default();
    if domain.starts_with('.') {
        out.insert("domain".into(), json!(domain));
    } else {
        let scheme = if cookie["secure"] == true { "https" } else { "http" };
        let path = cookie["path"].as_str().unwrap_or("/");
        out.insert("url".into(), json!(format!("{scheme}://{domain}{path}")));
    }
    if let Some(end) = ends(cookie).or(session_until) {
        out.insert("expires".into(), json!(end));
    }
    Value::Object(out)
}
pub async fn every(view: &Webview) -> Result<Vec<Value>, String> {
    cdp::call(view, "Network.getAllCookies", &json!({})).await.map(listed)
}
pub async fn put(view: &Webview, cookies: &[Value]) -> Result<(), String> {
    if cookies.is_empty() {
        return Ok(());
    }
    let until = Some(now() + KEPT_FOR);
    let list: Vec<Value> = cookies.iter().map(|one| settable(one, until)).collect();
    cdp::call(view, "Network.setCookies", &json!({ "cookies": list })).await.map(drop)
}
#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{settable, KEPT_FOR};

    #[test]
    fn a_cookie_is_set_as_the_engine_said_it() {
        let said = json!({
            "name": "__Host-sid", "value": "v", "domain": "moodle.ethz.ch", "path": "/",
            "expires": 1_900_000_000.25, "size": 10, "httpOnly": true, "secure": true,
            "session": false, "sameSite": "Strict", "priority": "High",
            "sourceScheme": "Secure", "sourcePort": 443,
            "partitionKey": { "topLevelSite": "https://ethz.ch", "hasCrossSiteAncestor": true },
        });
        assert_eq!(
            settable(&said, Some(0.0)),
            json!({
                "name": "__Host-sid", "value": "v", "url": "https://moodle.ethz.ch/", "path": "/",
                "expires": 1_900_000_000.25, "httpOnly": true, "secure": true,
                "sameSite": "Strict", "priority": "High",
                "sourceScheme": "Secure", "sourcePort": 443,
                "partitionKey": { "topLevelSite": "https://ethz.ch", "hasCrossSiteAncestor": true },
            }),
            "a host-only cookie is set by address"
        );
    }
    #[test]
    fn a_session_cookie_ends_when_asked_or_stays_one() {
        let said = json!({
            "name": "sid", "value": "1", "domain": ".ethz.ch", "path": "/",
            "expires": -1, "session": true,
        });
        let back = settable(&said, Some(1000.0 + KEPT_FOR));
        assert_eq!(back["domain"], ".ethz.ch");
        assert!(back.get("url").is_none());
        assert_eq!(back["expires"], 1000.0 + KEPT_FOR);
        assert!(settable(&said, None).get("expires").is_none());
    }
}
