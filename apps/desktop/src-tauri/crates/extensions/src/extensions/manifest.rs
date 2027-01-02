use std::fs;
use std::path::Path;

use base64::prelude::{Engine as _, BASE64_STANDARD};
use orden_base::paths::{made, write_into_draft};
use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Shortcut {
    pub command: String,
    pub key: String,
}
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    pub name: String,
    #[serde(skip_serializing)]
    pub version: String,
    pub icon: Option<String>,
    pub popup: Option<String>,
    pub options: Option<String>,
    pub action: bool,
    pub permissions: Vec<String>,
    pub shortcuts: Vec<Shortcut>,
}
pub fn read(folder: &Path) -> Result<About, String> {
    let manifest = fields(folder)?;
    Ok(about(&manifest, |key| message(folder, &manifest, key)))
}
pub fn json(file: &Path) -> Option<Value> {
    let text = fs::read_to_string(file).ok()?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}
pub fn fields(folder: &Path) -> Result<Value, String> {
    let file = folder.join("manifest.json");
    json(&file).filter(Value::is_object).ok_or_else(|| {
        let why = if file.is_file() { "'s manifest cannot be read" } else { " has no manifest" };
        format!("that extension{why}")
    })
}
pub fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}
pub fn words(value: &Value) -> impl Iterator<Item = &str> {
    list(value).filter_map(Value::as_str)
}
pub const OLD: &str = "It uses an old format this browser no longer runs";
pub fn runs(folder: &Path) -> Result<(), String> {
    let file = folder.join("manifest.json");
    let manifest = json(&file).ok_or(if file.is_file() {
        "Its description of itself cannot be read"
    } else {
        "Its files are missing"
    })?;
    if manifest["manifest_version"].as_u64().is_none_or(|version| version < 3) {
        return Err(OLD.to_owned());
    }
    let locales = folder.join("_locales");
    let lacks = match manifest["default_locale"].as_str() {
        Some(language) if !locales.join(language).join("messages.json").is_file() => {
            Some(format!("_locales/{language} is missing"))
        }
        None if locales.is_dir() => Some("it names no default language".to_owned()),
        _ => needed(&manifest)
            .find(|path| !folder.join(path).is_file())
            .map(|path| format!("{path} is missing")),
    };
    lacks.map_or(Ok(()), |lacks| Err(format!("Its files are incomplete: {lacks}")))
}
fn needed(manifest: &Value) -> impl Iterator<Item = String> + '_ {
    let scripts = list(&manifest["content_scripts"])
        .flat_map(|one| words(&one["js"]).chain(words(&one["css"])));
    let icons = manifest["icons"].as_object().into_iter().flat_map(Map::values);
    let worker = manifest["background"]["service_worker"].as_str().into_iter();
    worker.chain(scripts).chain(icons.filter_map(Value::as_str)).filter_map(inside)
}
pub fn keyed(folder: &Path, key: &[u8]) -> Result<(), String> {
    let mut manifest = fields(folder)?;
    manifest["key"] = BASE64_STANDARD.encode(key).into();
    write_into_draft(&folder.join("manifest.json"), format!("{manifest:#}").as_bytes())
}
pub fn bare(folder: &Path, into: &Path, version: &str) -> Result<(), String> {
    let mut manifest = fields(folder)?;
    let name = read(folder)?.name;
    if let Some(fields) = manifest.as_object_mut() {
        fields.retain(|field, _| {
            matches!(field.as_str(), "manifest_version" | "key") || field.ends_with("permissions")
        });
    }
    manifest["name"] = name.into();
    manifest["version"] = version.into();
    made(into)?;
    write_into_draft(&into.join("manifest.json"), manifest.to_string().as_bytes())
}
pub fn id(folder: &Path) -> Option<String> {
    let key = BASE64_STANDARD.decode(fields(folder).ok()?["key"].as_str()?).ok()?;
    Some(super::crx::id_of_key(&key))
}
fn about(manifest: &Value, lookup: impl Fn(&str) -> Option<String>) -> About {
    let text = |field: &str| manifest[field].as_str().unwrap_or_default().to_owned();
    let name = text("name");
    let named = name.strip_prefix("__MSG_").and_then(|rest| rest.strip_suffix("__"));
    let buttons = ["action", "browser_action", "page_action"].map(|field| &manifest[field]);
    let action = buttons.into_iter().find(|one| !one.is_null());
    let page = |value: &Value| value.as_str().and_then(inside);
    let granted = words(&manifest["permissions"]).chain(words(&manifest["host_permissions"]));
    let matched = list(&manifest["content_scripts"]).flat_map(|one| words(&one["matches"]));
    let mut seen = std::collections::HashSet::new();
    About {
        icon: picture(&manifest["icons"])
            .or_else(|| action.and_then(|one| picture(&one["default_icon"]))),
        popup: action.and_then(|one| page(&one["default_popup"])),
        options: page(&manifest["options_ui"]["page"]).or_else(|| page(&manifest["options_page"])),
        action: action.is_some(),
        permissions: granted
            .chain(matched)
            .filter(|one| seen.insert(*one))
            .map(str::to_owned)
            .collect(),
        shortcuts: if cfg!(target_os = "macos") {
            on_a_mac(&manifest["commands"])
        } else {
            Vec::new()
        },
        version: text("version"),
        name: named.and_then(lookup).unwrap_or(name),
    }
}
fn on_a_mac(commands: &Value) -> Vec<Shortcut> {
    let asked = |(command, about): (&String, &Value)| {
        let keys = &about["suggested_key"];
        let key = mac_key(keys["mac"].as_str().or_else(|| keys["default"].as_str())?)?;
        Some(Shortcut { command: command.clone(), key })
    };
    commands.as_object().into_iter().flatten().filter_map(asked).collect()
}
fn mac_key(said: &str) -> Option<String> {
    let parts = said.split('+').map(|part| match part.trim() {
        "Ctrl" | "Command" => "Meta".to_owned(),
        "MacCtrl" => "Ctrl".to_owned(),
        "Option" => "Alt".to_owned(),
        "Comma" => ",".to_owned(),
        "Period" => ".".to_owned(),
        arrow @ ("Up" | "Down" | "Left" | "Right") => format!("Arrow{arrow}"),
        letter if letter.len() == 1 => letter.to_ascii_lowercase(),
        other => other.to_owned(),
    });
    let parts: Vec<String> = parts.collect();
    let the_system_s = parts.len() == 2 && parts[0] == "Meta";
    (!the_system_s).then(|| parts.join("-"))
}
pub fn picture(icons: &Value) -> Option<String> {
    let sizes = icons.as_object().into_iter().flatten();
    let largest = sizes
        .filter_map(|(size, path)| Some((size.parse::<u32>().ok()?, path.as_str()?)))
        .max_by_key(|(size, _)| *size);
    largest.map(|(_, path)| path).or(icons.as_str()).and_then(inside)
}
fn inside(path: &str) -> Option<String> {
    let path = path.trim_start_matches('/');
    let page = path.split(['?', '#']).next().unwrap_or_default();
    let fine = !page.is_empty()
        && !page.contains(':')
        && !page.contains('\\')
        && page.split('/').all(|part| !part.is_empty() && part != "..");
    fine.then(|| path.to_owned())
}
fn message(folder: &Path, manifest: &Value, key: &str) -> Option<String> {
    let language = manifest["default_locale"].as_str();
    let language = language.filter(|language| !language.contains(['/', '\\', '.']))?;
    let messages = json(&folder.join("_locales").join(language).join("messages.json"))?;
    let mut all = messages.as_object()?.iter();
    let (_, entry) = all.find(|(name, _)| name.eq_ignore_ascii_case(key))?;
    entry["message"].as_str().map(str::to_owned)
}
#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{about, bare, id, inside, on_a_mac, runs, OLD};

    fn fault(folder: &std::path::Path) -> Option<String> {
        runs(folder).err()
    }
    #[test]
    fn a_bare_extension_has_the_id_and_the_permissions_and_nothing_that_runs() {
        let home = tempfile::tempdir().expect("a folder");
        let (own, key) = super::super::firefox::id_and_key("{a@b}");
        let whole = json!({
            "manifest_version": 3, "name": "Pass", "version": "1.1", "key": key,
            "permissions": ["storage"], "optional_host_permissions": ["<all_urls>"],
            "background": { "service_worker": "a.js" }, "content_scripts": [{ "js": ["b.js"] }],
            "action": { "default_popup": "c.html" }, "icons": { "16": "d.png" }
        });
        orden_base::paths::put(home.path().join("manifest.json"), whole.to_string())
            .expect("a manifest");
        let into = home.path().join(".bare").join("1.0");
        bare(home.path(), &into, "1.0").expect("made");
        let text = std::fs::read_to_string(into.join("manifest.json")).expect("a manifest");
        let made: serde_json::Value = serde_json::from_str(&text).expect("a manifest");
        assert_eq!(
            made,
            json!({
                "manifest_version": 3, "name": "Pass", "version": "1.0", "key": key,
                "permissions": ["storage"], "optional_host_permissions": ["<all_urls>"]
            })
        );
        assert_eq!((id(&into), fault(&into)), (Some(own), None));
    }

    #[test]
    fn a_folder_s_id_is_the_one_chromium_gives_its_key() {
        let folder = tempfile::tempdir().expect("a folder");
        let (own, key) = super::super::firefox::id_and_key("{a@b}");
        let written = |manifest: serde_json::Value| {
            orden_base::paths::put(folder.path().join("manifest.json"), manifest.to_string())
                .expect("a manifest");
        };
        written(json!({ "manifest_version": 3, "key": key }));
        assert_eq!(id(folder.path()), Some(own));
        written(json!({ "manifest_version": 3 }));
        assert_eq!(id(folder.path()), None);
        written(json!({ "key": "not base64 !" }));
        assert_eq!(id(folder.path()), None);
    }
    #[test]
    fn a_manifest_v3_extension_says_its_button_options_and_permissions() {
        let manifest = json!({
            "name": "__MSG_extName__",
            "version": "2025.1.1",
            "icons": { "16": "img/16.png", "128": "img/128.png", "48": "img/48.png" },
            "action": { "default_popup": "popup.html" },
            "options_ui": { "page": "options.html#general" },
            "permissions": ["storage", "tabs"],
            "host_permissions": ["<all_urls>"],
            "content_scripts": [{ "matches": ["<all_urls>", "https://*.example.com/*"] }]
        });
        let said = about(&manifest, |key| (key == "extName").then(|| "uBlock".to_owned()));
        assert_eq!(said.name, "uBlock");
        assert_eq!(said.version, "2025.1.1");
        assert_eq!(said.icon.as_deref(), Some("img/128.png"));
        assert_eq!(said.popup.as_deref(), Some("popup.html"));
        assert_eq!(said.options.as_deref(), Some("options.html#general"));
        assert!(said.action);
        assert_eq!(said.permissions, ["storage", "tabs", "<all_urls>", "https://*.example.com/*"]);
    }
    #[test]
    fn a_manifest_v2_button_and_a_plain_name_are_read_too() {
        let manifest = json!({
            "name": "Vimium",
            "version": "2.1",
            "browser_action": { "default_icon": "icon.png" },
            "options_page": "/pages/options.html"
        });
        let said = about(&manifest, |_| None);
        assert_eq!(said.name, "Vimium");
        assert_eq!(said.icon.as_deref(), Some("icon.png"));
        assert_eq!(said.popup, None);
        assert_eq!(said.options.as_deref(), Some("pages/options.html"));
        assert!(said.action);
    }
    #[test]
    fn a_shortcut_is_the_one_chromium_reads_on_a_mac_and_never_command_with_a_key_alone() {
        let commands = json!({
            "_execute_action": { "suggested_key": { "default": "Ctrl+Shift+Y", "mac": "MacCtrl+Shift+Y" } },
            "fill": { "suggested_key": { "default": "Ctrl+Shift+L", "linux": "Alt+L" } },
            "next": { "suggested_key": { "default": "Alt+Right" } },
            "copy": { "suggested_key": { "default": "Ctrl+C" } },
            "unbound": { "description": "No key" }
        });
        let mut said = on_a_mac(&commands);
        said.sort_by(|a, b| a.command.cmp(&b.command));
        let said: Vec<_> = said.iter().map(|one| (&*one.command, &*one.key)).collect();
        assert_eq!(
            said,
            [
                ("_execute_action", "Ctrl-Shift-y"),
                ("fill", "Meta-Shift-l"),
                ("next", "Alt-ArrowRight")
            ]
        );
    }
    #[test]
    fn a_page_outside_the_extension_is_nobody_s() {
        for bad in ["../x.html", "https://evil.example/", "a/../../b.html", "a\\b.html", ""] {
            assert_eq!(inside(bad), None, "{bad}");
        }
    }
    #[test]
    fn what_chromium_would_refuse_to_load_is_named_before_it_is_handed_over() {
        let folder = tempfile::tempdir().expect("a folder");
        let at = folder.path();
        let said = |manifest: serde_json::Value| {
            orden_base::paths::put(at.join("manifest.json"), manifest.to_string())
                .expect("a manifest");
            fault(at)
        };
        assert_eq!(fault(at).as_deref(), Some("Its files are missing"));
        orden_base::paths::put(at.join("manifest.json"), "not json").expect("a manifest");
        assert_eq!(fault(at).as_deref(), Some("Its description of itself cannot be read"));
        for old in [json!({ "manifest_version": 2 }), json!({}), json!({ "manifest_version": "3" })]
        {
            assert_eq!(said(old).as_deref(), Some(OLD));
        }
        assert_eq!(said(json!({ "manifest_version": 3 })), None);
        let full = json!({
            "manifest_version": 3,
            "background": { "service_worker": "/sw.js" },
            "content_scripts": [{ "js": ["a.js"], "css": ["a.css"] }],
            "icons": { "16": "icons/16.png" }
        });
        assert_eq!(
            said(full.clone()).as_deref(),
            Some("Its files are incomplete: sw.js is missing")
        );
        std::fs::create_dir_all(at.join("icons")).expect("a folder");
        for file in ["sw.js", "a.js", "a.css", "icons/16.png"] {
            orden_base::paths::put(at.join(file), "").expect("a file");
        }
        assert_eq!(said(full), None);
        let worded = json!({ "manifest_version": 3, "default_locale": "en" });
        assert_eq!(
            said(worded.clone()).as_deref(),
            Some("Its files are incomplete: _locales/en is missing")
        );
        std::fs::create_dir_all(at.join("_locales/en")).expect("a folder");
        assert_eq!(
            said(json!({ "manifest_version": 3 })).as_deref(),
            Some("Its files are incomplete: it names no default language")
        );
        orden_base::paths::put(at.join("_locales/en/messages.json"), "{}").expect("words");
        assert_eq!(said(worded), None);
    }
}
