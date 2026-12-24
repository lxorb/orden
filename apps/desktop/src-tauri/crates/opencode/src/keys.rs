use orden_secrets::secrets::{withheld_delete, withheld_get, withheld_set};
use serde_json::{json, Map, Value};
use tauri::AppHandle;

const INDEX: &str = "opencode-keys";
pub fn valid(provider: &str) -> bool {
    (1..=48).contains(&provider.len())
        && provider.bytes().all(|one| {
            one.is_ascii_lowercase() || one.is_ascii_digit() || one == b'_' || one == b'-'
        })
}
fn account(provider: &str) -> String {
    format!("opencode-key-{provider}")
}
fn checked(provider: &str) -> Result<(), String> {
    if valid(provider) {
        Ok(())
    } else {
        Err(format!("{provider:?} is not a provider id"))
    }
}
fn listed(text: Option<String>) -> Vec<String> {
    let mut all: Vec<String> = text
        .and_then(|text| serde_json::from_str::<Vec<String>>(&text).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|one| valid(one))
        .collect();
    all.sort();
    all.dedup();
    all
}
fn kept(app: &AppHandle, providers: &[String]) -> Result<(), String> {
    withheld_set(app, INDEX, &serde_json::to_string(providers).unwrap_or_default())
}
pub fn providers(app: &AppHandle) -> Result<Vec<String>, String> {
    Ok(listed(withheld_get(app, INDEX)?))
}
pub fn set(app: &AppHandle, provider: &str, key: &str) -> Result<(), String> {
    checked(provider)?;
    let key = key.trim();
    if key.is_empty() {
        return Err("an empty key is no key".to_owned());
    }
    withheld_set(app, &account(provider), key)?;
    let mut all = providers(app)?;
    if let Err(at) = all.binary_search_by(|one| one.as_str().cmp(provider)) {
        all.insert(at, provider.to_owned());
    }
    kept(app, &all)
}
pub fn remove(app: &AppHandle, provider: &str) -> Result<(), String> {
    checked(provider)?;
    withheld_delete(app, &account(provider))?;
    let all: Vec<String> = providers(app)?.into_iter().filter(|one| one != provider).collect();
    kept(app, &all)
}
pub fn auth_of(keys: impl IntoIterator<Item = (String, String)>) -> Option<Value> {
    let all: Map<String, Value> = keys
        .into_iter()
        .filter(|(provider, key)| valid(provider) && !key.is_empty())
        .map(|(provider, key)| (provider, json!({ "type": "api", "key": key })))
        .collect();
    (!all.is_empty()).then_some(Value::Object(all))
}
pub fn auth(app: &AppHandle) -> Result<Option<Value>, String> {
    let mut keys = Vec::new();
    for provider in providers(app)? {
        if let Some(key) = withheld_get(app, &account(&provider))? {
            keys.push((provider, key));
        }
    }
    Ok(auth_of(keys))
}
pub fn secrets_in(auth: Option<&Value>) -> Vec<String> {
    auth.and_then(Value::as_object)
        .into_iter()
        .flat_map(|all| all.values())
        .filter_map(|one| one["key"].as_str())
        .filter(|key| key.len() >= 8)
        .map(str::to_owned)
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_provider_is_a_plain_id_and_its_key_goes_to_opencode_as_an_api_key() {
        for good in ["anthropic", "openai", "google", "openrouter", "my-gateway_2"] {
            assert!(valid(good), "{good}");
        }
        for bad in ["", "Anthropic", "a.b", "a/b", "../x", "a b", &"x".repeat(49)] {
            assert!(!valid(bad), "{bad:?}");
        }
        assert_eq!(
            listed(Some(r#"["openai","anthropic","openai","Bad.Id"]"#.into())),
            ["anthropic", "openai"]
        );
        assert!(listed(Some("nonsense".into())).is_empty() && listed(None).is_empty());
        let auth = auth_of([
            ("anthropic".to_owned(), "sk-ant-123456789".to_owned()),
            ("openai".to_owned(), String::new()),
            ("a.b".to_owned(), "sk-x".to_owned()),
        ])
        .expect("auth");
        assert_eq!(auth, json!({ "anthropic": { "type": "api", "key": "sk-ant-123456789" } }));
        assert_eq!(auth_of(Vec::new()), None);
        assert_eq!(secrets_in(Some(&auth)), ["sk-ant-123456789"]);
        assert!(secrets_in(None).is_empty());
        assert_eq!(account("openai"), "opencode-key-openai");
        assert_ne!(account("s"), INDEX);
    }
}
