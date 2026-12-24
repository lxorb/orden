use std::fs;
use std::path::{Path, PathBuf};

use base64::prelude::{Engine as _, BASE64_STANDARD};
use orden_base::paths::{at_most, made, write_into_draft};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest as _, Sha256};
use tauri::Url;

use super::manifest::{list, picture, words};

const FOLDER: &str = "orden";
const FIREFOX_JS: &str = include_str!("firefox/firefox.js");
const POLYFILL_JS: &str = include_str!("firefox/browser-polyfill.js");
const BRIDGE_JS: &str = include_str!("firefox/bridge.js");
const HOST_JS: &str = include_str!("firefox/host.js");
const ICON_PNG: &[u8] = include_bytes!("../../../../icons/128x128.png");
const PAGE_SCRIPTS: &str = r#"<script src="/orden/firefox.js"></script><script src="/orden/browser-polyfill.js"></script>"#;
const BACKGROUND_SCRIPTS: &str = r#"<script src="/orden/bridge.js"></script><script src="/orden/firefox.js"></script><script src="/orden/browser-polyfill.js"></script>"#;
const BACKGROUND_PAGE: &str = "orden/background.html";
const FIREFOX_VERSION: &str = "140.0";
const MOST_READ: u64 = 64 * 1024 * 1024;
const ED25519_SPKI: [u8; 12] =
    [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Gaps {
    pub said: Vec<String>,
    pub apis: Vec<String>,
}
impl Gaps {
    pub fn is_empty(&self) -> bool {
        self.said.is_empty() && self.apis.is_empty()
    }
    fn say(&mut self, what: &str) {
        add(&mut self.said, what);
    }
    fn api(&mut self, what: &str) {
        add(&mut self.apis, what);
    }
}
pub fn id_and_key(guid: &str) -> (String, String) {
    let seed = Sha256::digest(format!("orden firefox add-on\0{guid}"));
    let key = [&ED25519_SPKI[..], &seed[..]].concat();
    (super::crx::id_of_key(&key), BASE64_STANDARD.encode(&key))
}
#[derive(Clone, Debug, PartialEq, Eq)]
enum Background {
    Page(String),
    Scripts(Vec<String>, bool),
    Worker(String, bool),
}
#[derive(Debug)]
pub struct Translated {
    pub manifest: Value,
    pub layer: Value,
    pub gaps: Gaps,
    background: Option<Background>,
}
pub fn translate(firefox: &Value, key: &str) -> Translated {
    let mut gaps = Gaps::default();
    let version = firefox["version"].as_str().unwrap_or("0");
    let chromium = chromium_version(version);
    let icons = drawable(&firefox["icons"]);
    let action = there(&firefox["action"]).or(there(&firefox["browser_action"]));
    let page_action = there(&firefox["page_action"]);
    if action.is_some() && page_action.is_some() {
        gaps.api("pageAction");
    }
    let (options, sidebar) = (&firefox["options_ui"], &firefox["sidebar_action"]);
    if sidebar.is_object() {
        gaps.say("sidebar");
    }
    let background = background_of(&firefox["background"]);
    let host = Some(json!({ "service_worker": "orden/host.js" }));
    let (worker, page, scripts) = match &background {
        None => (None, None, None),
        Some(Background::Page(page)) => (host, Some(page.as_str()), None),
        Some(Background::Scripts(scripts, _)) => (host, Some(BACKGROUND_PAGE), Some(scripts)),
        Some(Background::Worker(_, module)) => {
            let kind = module.then(|| json!("module"));
            let worker = [("service_worker", Some(json!("orden/worker.js"))), ("type", kind)];
            (Some(object(worker)), None, None)
        }
    };
    let (mut permissions, mut hosts) = split(&firefox["permissions"], &mut gaps);
    let (mut optional, mut optional_hosts) = split(&firefox["optional_permissions"], &mut gaps);
    for (hosts, more) in [
        (&mut hosts, &firefox["host_permissions"]),
        (&mut optional_hosts, &firefox["optional_host_permissions"]),
    ] {
        for one in patterns(more) {
            add(hosts, &one);
        }
    }
    for one in ["scripting", "storage"].into_iter().chain(page.map(|_| "offscreen")) {
        add(&mut permissions, one);
    }
    optional.retain(|one| !permissions.contains(one) && !NEVER_OPTIONAL.contains(&one.as_str()));
    let policy = &firefox["content_security_policy"];
    let policy = policy.as_str().or(policy["extension_pages"].as_str()).unwrap_or_default();
    let policy = policy.contains("'wasm-unsafe-eval'").then(
        || json!({ "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" }),
    );
    let layer = object([
        ("firefox", Some(json!(FIREFOX_VERSION))),
        ("icon", icons.as_ref().and_then(picture).map(Value::String)),
        ("pageAction", page_action.filter(|_| action.is_none()).map(|_| json!("action"))),
        ("sidebar", path(&sidebar["default_panel"])),
        ("sidebarTitle", sidebar["default_title"].as_str().map(Value::from)),
        ("background", page.map(Value::from)),
        ("scripts", scripts.map(|scripts| json!(scripts))),
    ]);
    let mut out = firefox.as_object().cloned().unwrap_or_default();
    out.retain(|field, _| !DROPPED.contains(&field.as_str()));
    if chromium != version && !out.contains_key("version_name") {
        out.insert("version_name".into(), json!(version));
    }
    let manifest = with(
        out,
        [
            ("manifest_version", Some(json!(3))),
            ("key", Some(json!(key))),
            ("version", Some(json!(chromium))),
            ("icons", icons),
            ("action", action.or(page_action).map(button)),
            (
                "options_ui",
                options.is_object().then(|| {
                    let tab = there(&options["open_in_tab"]).cloned();
                    object([("page", path(&options["page"])), ("open_in_tab", tab)])
                }),
            ),
            ("background", worker),
            ("permissions", Some(json!(permissions))),
            ("host_permissions", listed(hosts)),
            ("optional_permissions", listed(optional)),
            ("optional_host_permissions", listed(optional_hosts)),
            (
                "content_scripts",
                listed(list(&firefox["content_scripts"]).filter_map(content_script).collect()),
            ),
            ("web_accessible_resources", listed(accessible(&firefox["web_accessible_resources"]))),
            ("content_security_policy", policy),
            ("commands", firefox["commands"].as_object().map(shortcuts)),
        ],
    );
    Translated { manifest, layer, gaps, background }
}
fn with<const N: usize>(mut out: Map<String, Value>, set: [(&str, Option<Value>); N]) -> Value {
    for (field, value) in set {
        match value {
            Some(value) => out.insert(field.to_owned(), value),
            None => out.remove(field),
        };
    }
    Value::Object(out)
}
fn object<const N: usize>(fields: [(&str, Option<Value>); N]) -> Value {
    with(Map::new(), fields)
}
fn there(value: &Value) -> Option<&Value> {
    Some(value).filter(|value| !value.is_null())
}
fn listed<T: Serialize>(all: Vec<T>) -> Option<Value> {
    (!all.is_empty()).then(|| json!(all))
}
fn add(all: &mut Vec<String>, one: &str) {
    if !all.iter().any(|held| held == one) {
        all.push(one.to_owned());
    }
}
const DROPPED: [&str; 15] = [
    "browser_action",
    "page_action",
    "sidebar_action",
    "browser_specific_settings",
    "applications",
    "developer",
    "author",
    "protocol_handlers",
    "user_scripts",
    "theme",
    "theme_experiment",
    "dictionaries",
    "l10n_resources",
    "hidden",
    "chrome_settings_overrides",
];
const ONLY_FIREFOX: [&str; 19] = [
    "contextualIdentities",
    "menus.overrideContext",
    "theme",
    "find",
    "dns",
    "pkcs11",
    "tabHide",
    "webRequestBlocking",
    "webRequestFilterResponse",
    "webRequestFilterResponse.serviceWorkerScript",
    "browserSettings",
    "captivePortal",
    "geckoProfiler",
    "telemetry",
    "normandyAddonStudy",
    "networkStatus",
    "urlbar",
    "mozillaAddons",
    "trialML",
];
const NEVER_OPTIONAL: [&str; 9] = [
    "debugger",
    "declarativeNetRequest",
    "devtools",
    "geolocation",
    "mdns",
    "proxy",
    "tts",
    "ttsEngine",
    "wallpaper",
];
fn split(all: &Value, gaps: &mut Gaps) -> (Vec<String>, Vec<String>) {
    let (mut names, mut hosts) = (Vec::new(), Vec::new());
    for one in words(all) {
        match one {
            "webRequestBlocking" => gaps.say("blocking"),
            "contextualIdentities" => gaps.say("containers"),
            "tabHide" => gaps.say("hiddenTabs"),
            "dns" | "pkcs11" | "menus.overrideContext" | "browserSettings" | "captivePortal" => {
                gaps.api(one);
            }
            _ => {}
        }
        if one == "<all_urls>" || one.contains("://") {
            if pattern(one) {
                add(&mut hosts, one);
            }
        } else if !ONLY_FIREFOX.contains(&one) {
            add(&mut names, if one == "menus" { "contextMenus" } else { one });
        }
    }
    (names, hosts)
}
fn relatives(all: &Value) -> Vec<String> {
    words(all).map(relative).collect()
}
fn patterns(all: &Value) -> Vec<String> {
    words(all).filter(|one| pattern(one)).map(str::to_owned).collect()
}
fn pattern(said: &str) -> bool {
    let Some((scheme, rest)) = said.split_once("://") else {
        return said == "<all_urls>";
    };
    let host = rest.split_once('/').map(|(host, _)| host);
    ["*", "http", "https", "ws", "wss", "ftp", "file", "urn"].contains(&scheme)
        && host.is_some_and(|host| {
            let name = host.strip_prefix("*.").unwrap_or(host);
            host.is_empty() == (scheme == "file") && (host == "*" || !name.contains('*'))
        })
}
fn background_of(background: &Value) -> Option<Background> {
    let module = background["type"] == "module";
    let scripts = relatives(&background["scripts"]);
    if let Some(page) = background["page"].as_str() {
        Some(Background::Page(relative(page)))
    } else if scripts.is_empty() {
        let worker = background["service_worker"].as_str()?;
        Some(Background::Worker(relative(worker), module))
    } else {
        Some(Background::Scripts(scripts, module))
    }
}
fn relative(path: &str) -> String {
    let mut path = path.trim();
    while let Some(rest) = path.strip_prefix("./").or(path.strip_prefix('/')) {
        path = rest;
    }
    path.to_owned()
}
fn path(value: &Value) -> Option<Value> {
    value.as_str().map(|path| json!(relative(path)))
}
fn ends_in(path: &Path, endings: &[&str]) -> bool {
    let ending = path.extension().unwrap_or_default();
    endings.iter().any(|one| ending.eq_ignore_ascii_case(one))
}
fn draws(icon: &Value) -> bool {
    let file = icon.as_str().and_then(|path| path.split('#').next()).unwrap_or_default();
    !file.is_empty() && !ends_in(Path::new(file), &["svg"])
}
fn drawable(icons: &Value) -> Option<Value> {
    let Some(sizes) = icons.as_object() else {
        return path(icons).filter(|_| draws(icons));
    };
    let kept: Map<String, Value> = sizes
        .iter()
        .filter(|(size, icon)| size.parse::<u32>().is_ok() && draws(icon))
        .filter_map(|(size, icon)| Some((size.clone(), path(icon)?)))
        .collect();
    (!kept.is_empty()).then_some(Value::Object(kept))
}
fn button(action: &Value) -> Value {
    object([
        ("default_popup", path(&action["default_popup"])),
        ("default_title", there(&action["default_title"]).cloned()),
        ("default_icon", drawable(&action["default_icon"])),
    ])
}
fn content_script(script: &Value) -> Option<Value> {
    let matches = listed(patterns(&script["matches"]))?;
    let mut js = relatives(&script["js"]);
    if !js.is_empty() && script["world"] != "MAIN" {
        js.splice(0..0, [format!("{FOLDER}/firefox.js"), format!("{FOLDER}/browser-polyfill.js")]);
    }
    let excluded = there(&script["exclude_matches"]).map(|all| json!(patterns(all)));
    let set = [
        ("cookieStoreId", None),
        ("matches", Some(matches)),
        ("exclude_matches", excluded),
        ("js", listed(js)),
        ("css", listed(relatives(&script["css"]))),
    ];
    Some(with(script.as_object()?.clone(), set))
}
fn accessible(resources: &Value) -> Vec<Value> {
    let plain = listed(relatives(resources))
        .map(|plain| json!({ "resources": plain, "matches": ["<all_urls>"] }));
    let own = list(resources).filter_map(|one| {
        let files = listed(relatives(&one["resources"]))?;
        let matches = patterns(&one["matches"]);
        if matches.is_empty() && one["extension_ids"].is_null() {
            return None;
        }
        let matches: Vec<String> = matches.iter().map(|one| origin_of(one)).collect();
        let matches = there(&one["matches"]).map(|_| json!(matches));
        Some(with(one.as_object()?.clone(), [("resources", Some(files)), ("matches", matches)]))
    });
    plain.into_iter().chain(own).collect()
}
fn origin_of(pattern: &str) -> String {
    let Some((scheme, rest)) = pattern.split_once("://") else {
        return pattern.to_owned();
    };
    format!("{scheme}://{}/*", rest.split('/').next().unwrap_or_default())
}
fn shortcuts(commands: &Map<String, Value>) -> Value {
    const ITS_BUTTON: [&str; 3] =
        ["_execute_browser_action", "_execute_page_action", "_execute_action"];
    const PLATFORMS: [&str; 5] = ["default", "windows", "mac", "linux", "chromeos"];
    let mut out = Map::new();
    let mut bound = 0;
    let mut ordered: Vec<(&String, &Value)> = commands.iter().collect();
    ordered.sort_by_key(|(name, _)| !name.starts_with("_execute_"));
    for (name, command) in ordered {
        let own = !ITS_BUTTON.contains(&name.as_str());
        let name = if own { name.as_str() } else { "_execute_action" };
        if (own && name.starts_with('_')) || out.contains_key(name) {
            continue;
        }
        let description = command["description"].as_str().filter(|one| !one.trim().is_empty());
        let mut keys = command["suggested_key"].as_object().cloned().unwrap_or_default();
        keys.retain(|platform, key| {
            PLATFORMS.contains(&platform.as_str())
                && key.as_str().is_some_and(|key| shortcut(key, platform == "mac"))
        });
        let keys = (!keys.is_empty() && bound < 4).then_some(Value::Object(keys));
        bound += usize::from(keys.is_some());
        let description = own.then(|| json!(description.unwrap_or(name)));
        let kept = object([("description", description), ("suggested_key", keys)]);
        out.insert(name.to_owned(), kept);
    }
    Value::Object(out)
}
fn shortcut(said: &str, mac: bool) -> bool {
    const MEDIA: [&str; 4] = ["MediaNextTrack", "MediaPlayPause", "MediaPrevTrack", "MediaStop"];
    const KEYS: [&str; 13] = [
        "Comma", "Period", "Home", "End", "PageUp", "PageDown", "Space", "Insert", "Delete", "Up",
        "Down", "Left", "Right",
    ];
    let parts: Vec<&str> = said.split('+').map(str::trim).collect();
    let Some((key, modifiers)) = parts.split_last() else {
        return false;
    };
    if MEDIA.contains(key) {
        return modifiers.is_empty();
    }
    let has = |one: &str| modifiers.contains(&one);
    let known = KEYS.contains(key)
        || (key.len() == 1 && key.bytes().all(|byte| byte.is_ascii_alphanumeric()));
    let fine = modifiers.iter().enumerate().all(|(at, one)| {
        !modifiers[..at].contains(one)
            && (["Ctrl", "Alt", "Shift"].contains(one)
                || (mac && ["Command", "MacCtrl"].contains(one)))
    });
    known && fine && modifiers.iter().any(|one| *one != "Shift") && !(has("Ctrl") && has("Alt"))
}
pub fn chromium_version(version: &str) -> String {
    let parts: Vec<&str> = version.split('.').collect();
    let digits =
        |part: &str| -> String { part.chars().take_while(char::is_ascii_digit).take(5).collect() };
    let number = |part: &&str| digits(part).parse::<u32>().unwrap_or(0).min(65_535);
    let whole = |part: &&str| digits(part) == **part && part.parse::<u16>().is_ok();
    let mut numbers: Vec<u32> = parts.iter().map(number).collect();
    if parts.len() > 4 || !parts.iter().all(whole) {
        let hash = Sha256::digest(version.as_bytes());
        numbers.resize(3, 0);
        numbers.push(1 + u32::from_le_bytes([hash[0], hash[1], hash[2], hash[3]]) % 65_000);
    }
    numbers.iter().map(u32::to_string).collect::<Vec<_>>().join(".")
}
pub fn converted(folder: &Path) -> bool {
    folder.join(FOLDER).join("host.js").is_file()
}
pub fn apply(folder: &Path, guid: &str) -> Result<Gaps, String> {
    let path = folder.join("manifest.json");
    let text = fs::read_to_string(&path).map_err(|_| "that add-on has no manifest".to_string())?;
    let mut firefox: Value = serde_json::from_str(&uncommented(&text))
        .map_err(|_| "that add-on's manifest cannot be read".to_string())?;
    named_plainly(&mut firefox);
    let Translated { manifest, mut layer, mut gaps, background } =
        translate(&firefox, &id_and_key(guid).1);
    layer["manifest"] = firefox;
    locales(folder)?;
    let layer_dir = folder.join(FOLDER);
    made(&layer_dir)?;
    let write = |name: &str, bytes: &[u8]| write_into_draft(&layer_dir.join(name), bytes);
    let mut background_page = None;
    match background {
        Some(Background::Page(page)) => {
            layer["scripts"] = json!(page_scripts(folder, &page));
            background_page = Some(folder.join(page));
        }
        Some(Background::Scripts(scripts, module)) => {
            let kind = if module { r#" type="module""# } else { "" };
            let tag = |one: &String| format!(r#"<script{kind} src="/{one}"></script>"#);
            let tags = scripts.iter().map(tag).collect::<Vec<_>>().concat();
            let page = format!("<!doctype html><html><head><meta charset=\"utf-8\">{BACKGROUND_SCRIPTS}</head><body>{tags}</body></html>\n");
            write("background.html", page.as_bytes())?;
        }
        Some(Background::Worker(worker, module)) => {
            let text = if module {
                format!("import '/orden/firefox.js'\nimport '/orden/browser-polyfill.js'\nimport '/{worker}'\n")
            } else {
                format!("importScripts('/orden/firefox.js', '/orden/browser-polyfill.js', '/{worker}')\n")
            };
            write("worker.js", text.as_bytes())?;
        }
        None => {}
    }
    let told = format!("globalThis.__ordenLayer = {layer};\n{FIREFOX_JS}");
    write("firefox.js", told.as_bytes())?;
    write("browser-polyfill.js", POLYFILL_JS.as_bytes())?;
    write("bridge.js", BRIDGE_JS.as_bytes())?;
    write("host.js", HOST_JS.as_bytes())?;
    write("icon.png", ICON_PNG)?;
    let own = files(folder);
    for page in own.iter().filter(|path| ends_in(path, &["html", "htm"])) {
        let Ok(html) = fs::read_to_string(page) else {
            continue;
        };
        let background = background_page.as_ref() == Some(page);
        let first = if background { BACKGROUND_SCRIPTS } else { PAGE_SCRIPTS };
        write_into_draft(page, headed(&html, first).as_bytes())?;
    }
    read_for_gaps(&own, &mut gaps);
    write_into_draft(&path, format!("{manifest:#}").as_bytes())?;
    write("gaps.json", json!(gaps).to_string().as_bytes())?;
    Ok(gaps)
}
fn uncommented(text: &str) -> String {
    text.trim_start_matches('\u{feff}')
        .lines()
        .filter(|line| !line.trim_start().starts_with("//"))
        .collect::<Vec<_>>()
        .join("\n")
}
pub fn message_name(name: &str) -> String {
    name.chars()
        .map(|one| if one.is_ascii_alphanumeric() || one == '_' || one == '@' { one } else { '_' })
        .collect()
}
fn named_plainly(value: &mut Value) {
    match value {
        Value::String(text) if text.contains("__MSG_") => {
            let mut out = String::new();
            let mut rest = text.as_str();
            while let Some((before, after)) = rest.split_once("__MSG_") {
                let end = after.find("__").unwrap_or_default();
                let (name, past) = after.split_at_checked(end).unwrap_or(("", after));
                out.extend([before, "__MSG_", &message_name(name)]);
                rest = past;
            }
            out.push_str(rest);
            *text = out;
        }
        Value::Array(all) => all.iter_mut().for_each(named_plainly),
        Value::Object(all) => all.values_mut().for_each(named_plainly),
        _ => {}
    }
}
fn locales(folder: &Path) -> Result<(), String> {
    let Ok(languages) = fs::read_dir(folder.join("_locales")) else {
        return Ok(());
    };
    for language in languages.flatten() {
        let path = language.path().join("messages.json");
        let Ok(text) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(Value::Object(messages)) = serde_json::from_str::<Value>(&uncommented(&text)) else {
            let _ = orden_base::carry::delete(language.path());
            continue;
        };
        let mut out = Map::new();
        for (name, mut entry) in messages {
            let Some(message) = entry["message"].as_str() else {
                continue;
            };
            let held = entry["placeholders"].as_object().cloned().unwrap_or_default();
            let places: Map<String, Value> =
                held.into_iter().map(|(place, content)| (message_name(&place), content)).collect();
            let message = reworded(message, &places);
            entry["message"] = json!(message);
            if !places.is_empty() {
                entry["placeholders"] = Value::Object(places);
            }
            out.entry(message_name(&name)).or_insert(entry);
        }
        write_into_draft(&path, Value::Object(out).to_string().as_bytes())?;
    }
    Ok(())
}
fn reworded(message: &str, places: &Map<String, Value>) -> String {
    let mut out = String::new();
    let mut rest = message;
    while let Some((before, after)) = rest.split_once('$') {
        out.push_str(before);
        let (said, past) = after.split_once('$').unwrap_or_default();
        let name = message_name(said);
        if let Some(place) = places.keys().find(|place| place.eq_ignore_ascii_case(&name)) {
            out.extend(["$", place.as_str(), "$"]);
            rest = past;
        } else if name == said && !name.bytes().all(|byte| byte.is_ascii_digit()) {
            rest = past;
        } else {
            out.push('$');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}
pub fn gaps_in(folder: &Path) -> Option<Gaps> {
    let said = super::manifest::json(&folder.join(FOLDER).join("gaps.json"))?;
    serde_json::from_value(said).ok().filter(|gaps: &Gaps| !gaps.is_empty())
}
fn headed(html: &str, first: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let after = |tag: &str| -> Option<usize> {
        let (at, _) = lower.match_indices(tag).find(|(at, _)| {
            let next = lower.as_bytes().get(at + tag.len());
            matches!(next, Some(b'>' | b' ' | b'\t' | b'\n' | b'\r' | b'/'))
        })?;
        Some(at + lower.get(at..)?.find('>')? + 1)
    };
    let at = after("<head").or_else(|| after("<html")).or_else(|| after("<!doctype")).unwrap_or(0);
    let (before, rest) = html.split_at_checked(at).unwrap_or(("", html));
    format!("{before}{first}{rest}")
}
fn page_scripts(folder: &Path, page: &str) -> Vec<String> {
    let html = fs::read_to_string(folder.join(page)).unwrap_or_default();
    let lower = html.to_ascii_lowercase();
    let base = Url::parse(&format!("https://page/{page}"));
    let script = |(at, _): (usize, &str)| {
        let end = at + lower.get(at..)?.find('>')?;
        let src = source_of(html.get(at..end)?).filter(|src| !src.contains(':'))?;
        let script = base.as_ref().ok()?.join(src).ok()?;
        let ours = script.host_str() == Some("page");
        ours.then(|| script.path().trim_start_matches('/').to_owned())
    };
    lower.match_indices("<script").filter_map(script).collect()
}
fn source_of(tag: &str) -> Option<&str> {
    let lower = tag.to_ascii_lowercase();
    let value = |(at, name): (usize, &str)| {
        let rest = tag.get(at + name.len()..)?.trim_start().strip_prefix('=')?.trim_start();
        match rest.chars().next()? {
            quote @ ('"' | '\'') => rest.split(quote).nth(1),
            _ => rest.split(char::is_whitespace).next(),
        }
    };
    let named = |(at, _): &(usize, &str)| {
        let before = at.checked_sub(1).and_then(|before| lower.as_bytes().get(before));
        before.is_some_and(u8::is_ascii_whitespace)
    };
    lower.match_indices("src").filter(named).find_map(value)
}
fn files(folder: &Path) -> Vec<PathBuf> {
    let layer = folder.join(FOLDER);
    let mut out = Vec::new();
    let mut waiting = vec![folder.to_path_buf()];
    while let Some(dir) = waiting.pop() {
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            match entry.file_type() {
                Ok(kind) if kind.is_file() => out.push(entry.path()),
                Ok(kind) if kind.is_dir() && entry.path() != layer => waiting.push(entry.path()),
                _ => {}
            }
        }
    }
    out.sort();
    out
}
const SAID_BY: [(&str, &str); 4] = [
    ("contextualIdentities", "containers"),
    ("cookieStoreId", "containers"),
    ("sidebarAction", "sidebar"),
    ("tabs.hide", "hiddenTabs"),
];
const APIS_BY: [(&str, &str); 10] = [
    ("filterResponseData", "webRequest.filterResponseData"),
    ("dns.resolve", "dns"),
    ("pkcs11", "pkcs11"),
    ("proxy.onRequest", "proxy.onRequest"),
    ("theme.update", "theme.update"),
    ("overrideContext", "menus.overrideContext"),
    ("browserSettings", "browserSettings"),
    ("captivePortal", "captivePortal"),
    ("toggleReaderMode", "tabs.toggleReaderMode"),
    ("geckoProfiler", "geckoProfiler"),
];
fn read_for_gaps(own: &[PathBuf], gaps: &mut Gaps) {
    let mut left = MOST_READ;
    for path in own.iter().filter(|path| ends_in(path, &["js", "mjs", "html", "htm"])) {
        let bytes = match at_most(path, left) {
            Ok(Some(bytes)) => bytes,
            Ok(None) => break,
            Err(_) => continue,
        };
        left -= bytes.len() as u64;
        let text = String::from_utf8_lossy(&bytes);
        let calls = |(word, _): &(&str, &str)| text.contains(*word);
        SAID_BY.into_iter().filter(calls).for_each(|(_, said)| gaps.say(said));
        APIS_BY.into_iter().filter(calls).for_each(|(_, api)| gaps.api(api));
    }
}
#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{chromium_version, headed, id_and_key, pattern, shortcut, translate};

    fn read(at: &std::path::Path, file: &str) -> String {
        std::fs::read_to_string(at.join(file)).expect("there")
    }
    fn read_json(at: &std::path::Path, file: &str) -> serde_json::Value {
        serde_json::from_str(&read(at, file)).expect("json")
    }
    #[test]
    fn a_manifest_v2_add_on_becomes_a_manifest_v3_extension() {
        let firefox = json!({
            "manifest_version": 2,
            "name": "__MSG_name__",
            "version": "8.4.0",
            "default_locale": "en",
            "browser_specific_settings": { "gecko": { "id": "@testpilot-containers" } },
            "icons": { "48": "img/icon.svg", "96": "img/icon-96.png" },
            "background": { "page": "/js/background/index.html" },
            "browser_action": {
                "browser_style": true,
                "default_icon": "img/icon.svg",
                "default_popup": "/popup.html",
                "default_area": "navbar",
                "theme_icons": [],
            },
            "page_action": { "default_popup": "pageActionPopup.html" },
            "options_ui": { "page": "options.html", "browser_style": true },
            "permissions": ["<all_urls>", "menus", "contextualIdentities", "storage", "webRequestBlocking", "webRequest", "moz-extension://*/*"],
            "optional_permissions": ["bookmarks", "*://*/*"],
            "web_accessible_resources": ["/img/icon.svg"],
            "content_scripts": [{ "matches": ["<all_urls>"], "js": ["/js/content.js"], "run_at": "document_start" }],
            "content_security_policy": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
            "commands": {
                "_execute_browser_action": { "suggested_key": { "default": "Ctrl+Period" } },
                "_execute_sidebar_action": { "suggested_key": { "default": "Alt+Shift+Y" } },
                "reload": { "suggested_key": { "default": "F1" } },
            },
        });
        let made = translate(&firefox, "KEY");
        let manifest = &made.manifest;
        assert_eq!(manifest["manifest_version"], 3);
        assert_eq!(manifest["key"], "KEY");
        assert_eq!(manifest["version"], "8.4.0");
        assert!(manifest.get("browser_specific_settings").is_none());
        assert!(manifest.get("browser_action").is_none());
        assert!(manifest.get("page_action").is_none());
        assert_eq!(manifest["icons"], json!({ "96": "img/icon-96.png" }));
        assert_eq!(manifest["action"], json!({ "default_popup": "popup.html" }));
        assert_eq!(manifest["options_ui"], json!({ "page": "options.html" }));
        assert_eq!(manifest["background"], json!({ "service_worker": "orden/host.js" }));
        assert_eq!(
            manifest["permissions"],
            json!(["contextMenus", "storage", "webRequest", "scripting", "offscreen"])
        );
        assert_eq!(manifest["host_permissions"], json!(["<all_urls>"]));
        assert_eq!(manifest["optional_permissions"], json!(["bookmarks"]));
        assert_eq!(manifest["optional_host_permissions"], json!(["*://*/*"]));
        assert_eq!(
            manifest["web_accessible_resources"],
            json!([{ "resources": ["img/icon.svg"], "matches": ["<all_urls>"] }])
        );
        assert_eq!(
            manifest["content_scripts"][0]["js"],
            json!(["orden/firefox.js", "orden/browser-polyfill.js", "js/content.js"])
        );
        assert_eq!(
            manifest["content_security_policy"]["extension_pages"],
            "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"
        );
        assert_eq!(
            manifest["commands"],
            json!({
                "_execute_action": { "suggested_key": { "default": "Ctrl+Period" } },
                "reload": { "description": "reload" },
            })
        );
        assert_eq!(made.layer["background"], "js/background/index.html");
        assert_eq!(made.gaps.said, ["containers", "blocking"]);
        assert_eq!(made.gaps.apis, ["pageAction"]);
    }
    #[test]
    fn the_preinstalled_blocker_runs_with_no_gaps_and_its_rules_on() {
        let firefox = json!({
            "manifest_version": 3,
            "name": "uBO Lite",
            "version": "2026.1116.1650",
            "action": { "default_area": "navbar", "default_popup": "popup.html" },
            "background": { "scripts": ["/js/background.js"], "type": "module" },
            "browser_specific_settings": { "gecko": { "id": "uBOLiteRedux@raymondhill.net" } },
            "declarative_net_request": {
                "rule_resources": [{ "id": "easylist", "enabled": true, "path": "/rulesets/main/easylist.json" }]
            },
            "host_permissions": ["<all_urls>"],
            "optional_permissions": ["userScripts"],
            "options_ui": { "open_in_tab": true, "page": "dashboard.html" },
            "permissions": ["activeTab", "alarms", "declarativeNetRequest", "scripting", "storage", "unlimitedStorage"],
        });
        let made = translate(&firefox, "KEY");
        assert!(made.gaps.is_empty(), "{:?}", made.gaps);
        assert_eq!(made.manifest["declarative_net_request"], firefox["declarative_net_request"]);
        assert!(made.manifest["permissions"]
            .as_array()
            .is_some_and(|all| all.iter().any(|one| one == "declarativeNetRequest")));
    }
    #[test]
    fn a_firefox_manifest_v3_background_is_a_page_orden_writes() {
        let firefox = json!({
            "manifest_version": 3,
            "name": "SponsorBlock",
            "version": "6.1.7",
            "background": { "scripts": ["./js/background.js"], "type": "module" },
            "page_action": { "default_icon": { "16": "a.png", "32": "a.svg" } },
            "host_permissions": ["https://sponsor.ajay.app/*"],
            "web_accessible_resources": [{ "resources": ["/a.png"], "matches": ["*://*.youtube.com/*"] }],
            "sidebar_action": { "default_panel": "/sidebar.html" },
        });
        let made = translate(&firefox, "KEY");
        assert_eq!(made.manifest["action"], json!({ "default_icon": { "16": "a.png" } }));
        assert_eq!(made.layer["pageAction"], "action");
        assert_eq!(made.layer["background"], "orden/background.html");
        assert_eq!(made.layer["scripts"], json!(["js/background.js"]));
        assert_eq!(made.layer["sidebar"], "sidebar.html");
        assert_eq!(made.manifest["host_permissions"], json!(["https://sponsor.ajay.app/*"]));
        assert_eq!(
            made.manifest["web_accessible_resources"],
            json!([{ "resources": ["a.png"], "matches": ["*://*.youtube.com/*"] }])
        );
        assert_eq!(made.gaps.said, ["sidebar"]);
    }
    #[test]
    fn a_version_with_letters_keeps_its_numbers_and_one_of_its_own() {
        assert_eq!(chromium_version("2026.10.2"), "2026.10.2");
        assert_eq!(chromium_version("1.02"), "1.2");
        let beta = chromium_version("1.0b2");
        assert!(beta.starts_with("1.0.0."), "{beta}");
        assert_ne!(beta, chromium_version("1.0b3"));
        assert_eq!(chromium_version("1.2.3.4.5").split('.').count(), 4);
        assert_eq!(chromium_version("99999").split('.').count(), 4);
        for version in ["1.0b2", "3.0pre", "", "x", "1.2.3.4.5", "99999"] {
            assert!(super::super::library::plain_version(&chromium_version(version)), "{version}");
        }
    }
    #[test]
    fn only_a_shortcut_chromium_takes_is_kept() {
        for (key, fine) in [
            ("Ctrl+Shift+Y", true),
            ("Alt+Shift+D", true),
            ("Ctrl+Period", true),
            ("MediaPlayPause", true),
            ("F1", false),
            ("Ctrl+F1", false),
            ("Ctrl+Alt+K", false),
            ("Shift+K", false),
            ("Command+K", false),
            ("Ctrl+Ctrl+K", false),
            ("Ctrl+MediaStop", false),
        ] {
            assert_eq!(shortcut(key, false), fine, "{key}");
        }
        assert!(shortcut("Command+Shift+K", true));
    }
    #[test]
    fn only_a_pattern_chromium_reads_is_kept() {
        for (said, fine) in [
            ("<all_urls>", true),
            ("*://*/*", true),
            ("https://*.youtube.com/*", true),
            ("file:///*", true),
            ("moz-extension://*/*", false),
            ("https://a*b.com/*", false),
            ("https://example.com", false),
            ("about:blank", false),
        ] {
            assert_eq!(pattern(said), fine, "{said}");
        }
    }
    #[test]
    fn the_layer_runs_before_anything_a_page_has() {
        let first = "<script src=\"/orden/firefox.js\"></script>";
        assert_eq!(
            headed("<!DOCTYPE html><html><HEAD><script src=a.js></script></head></html>", first),
            format!("<!DOCTYPE html><html><HEAD>{first}<script src=a.js></script></head></html>")
        );
        assert_eq!(
            headed("<header></header><html lang=en><body>", first),
            format!("<header></header><html lang=en>{first}<body>")
        );
        assert_eq!(headed("<p>hi</p>", first), format!("{first}<p>hi</p>"));
    }
    #[test]
    fn its_words_are_named_as_chromium_takes_them() {
        let folder = tempfile::tempdir().expect("a folder");
        let at = folder.path();
        std::fs::create_dir_all(at.join("_locales/et")).expect("a language");
        orden_base::paths::put(at.join("_locales/README.md"), "not a language").expect("a file");
        orden_base::paths::put(
            at.join("_locales/et/messages.json"),
            json!({
                "onboarding-1-header": { "message": "Tere $First-Name$", "placeholders": { "first-name": { "content": "$1" } } },
                "plain": { "message": "x $keyId$ costs $1 and $$5" },
                "empty": { "description": "no words" }
            })
            .to_string(),
        )
        .expect("words");
        orden_base::paths::put(
            at.join("manifest.json"),
            "// a comment Firefox allows\n{\"name\": \"__MSG_onboarding-1-header__\", \"version\": \"1\", \"default_locale\": \"et\"}",
        )
        .expect("a manifest");
        super::apply(at, "x@example.com").expect("applied");
        let words = read_json(at, "_locales/et/messages.json");
        assert_eq!(
            words["onboarding_1_header"],
            json!({ "message": "Tere $first_name$", "placeholders": { "first_name": { "content": "$1" } } })
        );
        assert_eq!(words["plain"]["message"], "x  costs $1 and $$5");
        assert!(words.get("empty").is_none());
        let manifest = read_json(at, "manifest.json");
        assert_eq!(manifest["name"], "__MSG_onboarding_1_header__");
    }
    #[test]
    fn a_file_a_page_may_load_is_matched_by_its_origin() {
        let firefox = json!({
            "manifest_version": 3, "name": "x", "version": "1",
            "web_accessible_resources": [{
                "resources": ["a.png"],
                "matches": ["*://*.youtube.com/watch*", "https://example.com/a/b", "<all_urls>"],
            }],
        });
        let made = translate(&firefox, "KEY");
        assert_eq!(
            made.manifest["web_accessible_resources"],
            json!([{
                "resources": ["a.png"],
                "matches": ["*://*.youtube.com/*", "https://example.com/*", "<all_urls>"],
            }])
        );
    }
    #[test]
    fn a_shortcut_has_words_chromium_takes() {
        let firefox = json!({
            "manifest_version": 2, "name": "x", "version": "1",
            "commands": { "open": { "description": "" }, "close": { "description": "Close" } },
        });
        let made = translate(&firefox, "KEY");
        assert_eq!(
            made.manifest["commands"],
            json!({ "open": { "description": "open" }, "close": { "description": "Close" } })
        );
    }
    #[test]
    fn a_notification_has_a_picture_that_is_there() {
        let folder = tempfile::tempdir().expect("a folder");
        let at = folder.path();
        orden_base::paths::put(
            at.join("manifest.json"),
            json!({
                "manifest_version": 2, "name": "x", "version": "1",
                "icons": { "48": "icon.svg" },
                "permissions": ["notifications"],
            })
            .to_string(),
        )
        .expect("a manifest");
        orden_base::paths::put(at.join("icon.svg"), "<svg/>").expect("a picture");
        super::apply(at, "x@example.com").expect("applied");
        let layer = read(at, "orden/firefox.js");
        assert!(!layer.contains(r#""icon":"#), "{layer}");
        assert!(at.join("orden/icon.png").is_file());
    }
    #[test]
    fn an_add_on_has_one_id_wherever_it_is_installed() {
        let (id, key) = id_and_key("@testpilot-containers");
        assert_eq!(id_and_key("@testpilot-containers"), (id.clone(), key));
        assert!(super::super::link::is_id(&id));
        assert_ne!(id, id_and_key("uBlock0@raymondhill.net").0);
    }
    #[test]
    fn a_folder_is_made_one_chromium_runs() {
        let folder = tempfile::tempdir().expect("a folder");
        let at = folder.path();
        std::fs::create_dir_all(at.join("bg")).expect("a folder");
        orden_base::paths::put(
            at.join("manifest.json"),
            json!({
                "manifest_version": 2, "name": "x", "version": "1.0",
                "background": { "page": "bg/index.html" },
                "browser_action": { "default_popup": "popup.html" },
                "permissions": ["tabHide"]
            })
            .to_string(),
        )
        .expect("a manifest");
        orden_base::paths::put(
            at.join("bg/index.html"),
            "<html><head><script src=\"../lib.js\"></script><script src='main.js'></script></head></html>",
        )
        .expect("a page");
        orden_base::paths::put(at.join("popup.html"), "<html><head></head><body>hi</body></html>")
            .expect("a popup");
        orden_base::paths::put(at.join("lib.js"), "browser.dns.resolve('x')").expect("a script");
        let gaps = super::apply(at, "x@example.com").expect("applied");
        assert_eq!(gaps.said, ["hiddenTabs"]);
        assert_eq!(gaps.apis, ["dns"]);
        assert_eq!(super::gaps_in(at), Some(gaps));
        let popup = read(at, "popup.html");
        assert!(popup.starts_with(&format!("<html><head>{}", super::PAGE_SCRIPTS)), "{popup}");
        let background = read(at, "bg/index.html");
        assert!(background.contains(super::BACKGROUND_SCRIPTS), "{background}");
        let layer = read(at, "orden/firefox.js");
        assert!(layer.starts_with("globalThis.__ordenLayer = "), "{layer}");
        assert!(layer.contains(r#""scripts":["lib.js","bg/main.js"]"#), "{layer}");
        assert!(at.join("orden/host.js").is_file());
        let manifest = read_json(at, "manifest.json");
        assert_eq!(manifest["manifest_version"], 3);
        assert_eq!(manifest["key"], id_and_key("x@example.com").1);
    }
}
