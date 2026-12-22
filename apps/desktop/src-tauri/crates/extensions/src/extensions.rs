use orden_base::Held as _;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use orden_web::engine::{Missed, PagesHeld, WebData};
use serde::Serialize;
use tauri::{AppHandle, Emitter as _, Manager as _};

mod amo;
mod crx;
mod fetch;
mod firefox;
pub mod library;
pub mod link;
mod manifest;
pub mod popup;
mod unzip;

mod chromium;
pub mod tabs;

pub use chromium::own_pages_open;
pub use firefox::Gaps;
use library::Kept;
use link::Store;
use manifest::About;

const CHANGED: &str = "orden://extensions";
static WRITING: Mutex<()> = Mutex::new(());
static LISTING: Mutex<()> = Mutex::new(());
static CHANGING: Mutex<()> = Mutex::new(());
static PROBLEMS: Mutex<BTreeMap<(String, WebData), String>> = Mutex::new(BTreeMap::new());
const PREINSTALLED: &str = "ublock-origin-lite";
const DECIDED: &str = ".preinstalled";
pub fn root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = orden_base::paths::config_dir(app)?.join("extensions");
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}
pub fn kept(app: &AppHandle) -> Result<Vec<Kept>, String> {
    root(app).and_then(|root| library::read(&root))
}
static MADE_AGAIN: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
fn made_again(healed: &Result<library::Healed, String>) -> bool {
    matches!(healed, Ok(library::Healed::Aside(_) | library::Healed::Missing))
}
fn removes() -> bool {
    MADE_AGAIN.get() != Some(&true)
}
fn tidied(app: &AppHandle) {
    static TIDIED: std::sync::Once = std::sync::Once::new();
    if let (Ok(root), Ok(engine)) = (root(app), orden_web::engine::root(app)) {
        TIDIED.call_once(|| {
            let recorded = chromium::recorded(&engine);
            let on: Vec<String> =
                recorded.iter().flatten().filter(|one| one.on).map(|one| one.id.clone()).collect();
            let healed = library::healed(&root, &on);
            let _ = MADE_AGAIN.set(made_again(&healed));
            match healed {
                Ok(library::Healed::Read) => {}
                Ok(library::Healed::Missing) => orden_base::logs::say(
                    app,
                    "warn",
                    "extensions: the library was missing while extensions are kept, so it was made again from the extensions on disk",
                ),
                Ok(library::Healed::Aside(aside)) => orden_base::logs::say(
                    app,
                    "warn",
                    &format!(
                        "extensions: the library could not be read, so it was kept as {} and made again from the extensions on disk",
                        aside.display()
                    ),
                ),
                Err(why) => orden_base::logs::say(
                    app,
                    "warn",
                    &format!("extensions: the library could not be read nor made again: {why}"),
                ),
            }
            let held = recorded.as_deref().map(chromium::held);
            let said = format!("extensions: web data load from {held:?}");
            orden_base::logs::say(app, "info", &said);
            library::tidy_keeping(&root, held.as_deref());
        });
    }
}
fn listed(app: &AppHandle) -> Vec<(Kept, PathBuf)> {
    let _listing = LISTING.held();
    tidied(app);
    orden_web::engine::opened(&WebData::GLOBAL);
    let installed = chromium::installed(app);
    let list = match root(app) {
        Ok(root) => merged(installed, &kept(app).unwrap_or_default(), &root),
        Err(_) => installed,
    };
    orden_web::extension_ids::replace(list.iter().map(|(one, _)| one.id.clone()));
    list
}
fn merged(installed: Vec<(Kept, PathBuf)>, pins: &[Kept], root: &Path) -> Vec<(Kept, PathBuf)> {
    let mut list: Vec<(Kept, PathBuf)> = installed
        .into_iter()
        .map(|(mut one, folder)| {
            one.pinned = pins.iter().find(|pin| pin.id == one.id).is_none_or(|pin| pin.pinned);
            (one, folder)
        })
        .collect();
    for one in pins.iter().filter(|one| library::ours(root, one)) {
        let folder = library::folder_of(root, &one.id, &one.version);
        match list.iter().position(|(there, _)| there.id == one.id) {
            Some(at) => list[at] = (one.clone(), folder),
            None => list.push((one.clone(), folder)),
        }
    }
    list
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    #[serde(flatten)]
    kept: Kept,
    #[serde(flatten)]
    about: About,
    picture: Option<String>,
    problem: Option<String>,
    gaps: Option<Gaps>,
    cannot_run: Option<String>,
}
pub fn shown(kept: Kept, folder: &Path) -> Shown {
    let about = manifest::read(folder).unwrap_or_default();
    let picture = about.icon.as_deref().and_then(|icon| picture(folder, icon));
    let problem = problem_of(&kept.id);
    let cannot_run = manifest::fault(folder);
    Shown { kept, about, picture, problem, gaps: firefox::gaps_in(folder), cannot_run }
}
const LARGEST: u64 = 512 * 1024;
fn picture(folder: &Path, path: &str) -> Option<String> {
    use base64::Engine as _;

    let kind = match path.rsplit('.').next()?.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        _ => return None,
    };
    let file = folder.join(path);
    if !std::fs::metadata(&file).is_ok_and(|one| one.is_file() && one.len() <= LARGEST) {
        return None;
    }
    let bytes = std::fs::read(&file).ok()?;
    u64::try_from(bytes.len()).is_ok_and(|size| size <= LARGEST).then(|| {
        format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
    })
}
fn wanted(root: &Path) -> Result<Vec<chromium::Wanted>, String> {
    let wanted = |one: Kept| {
        let folder =
            library::ours(root, &one).then(|| library::folder_of(root, &one.id, &one.version));
        let runs = folder.as_deref().is_none_or(|at| manifest::fault(at).is_none());
        chromium::Wanted { on: one.enabled && runs, id: one.id, folder }
    };
    Ok(library::read(root)?.into_iter().map(wanted).collect())
}
fn align(app: &AppHandle, data: &WebData) -> Result<(), String> {
    let root = root(app)?;
    aligned_with(&root, data, |wanted| chromium::aligned(app, data, &root, removes(), wanted))
}
fn aligned_with(
    root: &Path,
    data: &WebData,
    aligned: impl FnOnce(&[chromium::Wanted]) -> Result<chromium::Done, String>,
) -> Result<(), String> {
    let _changing = CHANGING.held();
    let wanted = wanted(root)?;
    let done = aligned(&wanted);
    for one in &wanted {
        let problem = match &done {
            Ok(done) => trouble(done, one),
            Err(why) => Some(why.clone()),
        };
        went(&one.id, data, problem);
    }
    done.map(|_| ())
}
fn everywhere(
    all: &[WebData],
    id: &str,
    each: impl Fn(&WebData) -> Result<(), String>,
) -> Result<(), String> {
    let done = all.iter().map(each).fold(Ok(()), Result::and);
    problem_of(id).map_or(done, Err)
}
fn align_everywhere(app: &AppHandle, id: &str) -> Result<(), String> {
    everywhere(&orden_web::engine::web_data_open(), id, |data| align(app, data))
}
fn aligned_at_opening(
    app: &AppHandle,
    data: &WebData,
    pages: Option<PagesHeld>,
) -> Result<(), Missed> {
    let began = std::time::Instant::now();
    tidied(app);
    let (Ok(root), Ok(profile)) = (root(app), orden_web::engine::profile(app, data)) else {
        return Err(Missed::Failed);
    };
    if app.get_window("main").is_none() {
        return Err(Missed::TooEarly);
    }
    let ready = wanted(&root)
        .is_ok_and(|wanted| chromium::already_there(&profile, &wanted, &root, removes()));
    let pages = pages.filter(|_| !ready);
    let before = PROBLEMS.held().clone();
    let settled = align(app, data).is_ok() || chromium::blocked();
    drop(pages);
    if before != *PROBLEMS.held() {
        changed(app);
    }
    let took = format!(
        "extensions: {} aligned at its opening: {settled} in {:?}, already there: {ready}",
        data.store().unwrap_or("the global web data"),
        began.elapsed()
    );
    orden_base::logs::say(app, "info", &took);
    settled.then_some(()).ok_or(Missed::Failed)
}
fn trouble(done: &chromium::Done, one: &chromium::Wanted) -> Option<String> {
    done.iter().find_map(|(step, result)| match (step, result) {
        (chromium::Step::Load(at), Err(why)) if Some(at) == one.folder.as_ref() => {
            Some(format!("Chromium did not load it: {why}"))
        }
        (chromium::Step::Turn(id, _), Err(why)) if *id == one.id => Some(why.clone()),
        _ => None,
    })
}
fn aligned_where_opened(app: &AppHandle) {
    let holding = app.clone();
    orden_web::engine::when_a_web_data_opens(move |data, pages| {
        aligned_at_opening(&holding, data, pages)
    });
}
pub fn preinstall(app: &AppHandle) {
    aligned_where_opened(app);
    let Ok(decided) = root(app).map(|root| root.join(DECIDED)) else {
        return;
    };
    if decided.exists() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let listed = {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || listed(&app).len()).await.unwrap_or(0)
        };
        if listed == 0 && from_amo(app, PREINSTALLED, true).await.is_err() {
            return;
        }
        let _ = std::fs::write(&decided, PREINSTALLED);
    });
}
fn went(id: &str, data: &WebData, problem: Option<String>) {
    let of = (id.to_owned(), data.clone());
    match problem {
        Some(why) => PROBLEMS.held().insert(of, why),
        None => PROBLEMS.held().remove(&of),
    };
}
fn problem_of(id: &str) -> Option<String> {
    PROBLEMS.held().iter().find(|((one, _), _)| one == id).map(|(_, why)| why.clone())
}
fn changed(app: &AppHandle) {
    let _ = app.emit(CHANGED, ());
}
#[tauri::command]
pub async fn extensions_list(app: AppHandle) -> Result<Vec<Shown>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        listed(&app).into_iter().map(|(one, folder)| shown(one, &folder)).collect()
    })
    .await
    .map_err(|error| error.to_string())
}
#[derive(Serialize)]
#[serde(untagged)]
pub enum Done {
    Installed(Box<Shown>),
    Asks { name: String, asks: Gaps },
}
#[tauri::command]
pub async fn extensions_install(
    app: AppHandle,
    link: String,
    anyway: Option<bool>,
) -> Result<Done, String> {
    let (store, id) = link::named(&link).ok_or("that is not a link to an extension")?;
    if store == Store::Firefox {
        return from_amo(app, &id, anyway == Some(true)).await;
    }
    from_store(app, store, id).await
}
async fn from_store(app: AppHandle, store: Store, id: String) -> Result<Done, String> {
    let bytes = fetch::crx(store, &id).await?;
    unpacked(app, store, id, bytes).await.map(|one| Done::Installed(Box::new(one)))
}
async fn unpacked(
    app: AppHandle,
    store: Store,
    id: String,
    bytes: Vec<u8>,
) -> Result<Shown, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?;
        let version = library::unpack(&root, store, &id, &bytes)?;
        listed_as(&app, &root, store, &id, version, None)
    })
    .await
    .map_err(|error| error.to_string())?
}
async fn from_amo(app: AppHandle, slug: &str, anyway: bool) -> Result<Done, String> {
    let listing = amo::listing(slug).await?;
    let bytes = amo::file(&listing).await?;
    let (id, _) = firefox::id_and_key(&listing.guid);
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?;
        let (version, gaps) = library::unpack_firefox(&root, &id, &bytes, &listing.guid)?;
        let folder = library::folder_of(&root, &id, &version);
        if !anyway && !gaps.is_empty() && !kept(&app)?.iter().any(|one| one.id == id) {
            let name = manifest::read(&folder).map(|about| about.name).unwrap_or_default();
            library::prune(&root, &id, "");
            return Ok(Done::Asks { name, asks: gaps });
        }
        listed_as(&app, &root, Store::Firefox, &id, version, Some(listing.slug))
            .map(|one| Done::Installed(Box::new(one)))
    })
    .await
    .map_err(|error| error.to_string())?
}
fn listed_as(
    app: &AppHandle,
    root: &Path,
    store: Store,
    id: &str,
    version: String,
    addon: Option<String>,
) -> Result<Shown, String> {
    let one = {
        let _writing = WRITING.held();
        let mut list = kept(app)?;
        let one = if let Some(there) = list.iter_mut().find(|one| one.id == id) {
            there.version.clone_from(&version);
            there.store = store;
            if addon.is_some() {
                there.addon.clone_from(&addon);
            }
            there.clone()
        } else {
            let fresh =
                Kept { id: id.to_owned(), store, version, enabled: true, pinned: true, addon };
            list.push(fresh.clone());
            fresh
        };
        library::write(root, &list)?;
        one
    };
    let folder = library::folder_of(root, &one.id, &one.version);
    let _ = align_everywhere(app, &one.id);
    let _ = listed(app);
    changed(app);
    Ok(shown(one, &folder))
}
#[tauri::command]
pub async fn extensions_set(
    app: AppHandle,
    id: String,
    enabled: Option<bool>,
    pinned: Option<bool>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?;
        {
            let _writing = WRITING.held();
            let mut list = kept(&app)?;
            if !list.iter().any(|one| one.id == id) {
                let (one, _) = listed(&app)
                    .into_iter()
                    .find(|(one, _)| one.id == id)
                    .ok_or("that extension is not installed")?;
                list.push(one);
            }
            let one = list
                .iter_mut()
                .find(|one| one.id == id)
                .ok_or("that extension is not installed")?;
            one.enabled = enabled.unwrap_or(one.enabled);
            one.pinned = pinned.unwrap_or(one.pinned);
            library::write(&root, &list)?;
        }
        let done = if enabled.is_some() { align_everywhere(&app, &id) } else { Ok(()) };
        changed(&app);
        done
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn extensions_remove(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?;
        {
            let _writing = WRITING.held();
            let list = kept(&app)?.into_iter().filter(|one| one.id != id).collect::<Vec<_>>();
            library::write(&root, &list)?;
        }
        let done = everywhere(&orden_web::engine::web_data_open(), &id, |data| {
            let _changing = CHANGING.held();
            let done = chromium::remove(&app, data, &id);
            went(&id, data, done.clone().err());
            done
        });
        library::forget(&root, &id);
        changed(&app);
        done
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn extensions_update(app: AppHandle) -> Result<usize, String> {
    let root = root(&app)?;
    let mut moved = 0;
    let mut failed = Vec::new();
    for one in kept(&app)?.into_iter().filter(|one| library::ours(&root, one)) {
        let done = match one.store {
            Store::Firefox => amo_update(&app, &one).await,
            Store::Chrome | Store::Edge => store_update(&app, &one).await,
        };
        match done {
            Ok(true) => moved += 1,
            Ok(false) => {}
            Err(why) => failed.push(format!("{}: {why}", one.id)),
        }
    }
    if failed.is_empty() {
        Ok(moved)
    } else {
        Err(failed.join("; "))
    }
}
async fn store_update(app: &AppHandle, one: &Kept) -> Result<bool, String> {
    let Some(file) = fetch::newer(one.store, &one.id, &one.version).await? else {
        return Ok(false);
    };
    let bytes = fetch::file(&file).await?;
    unpacked(app.clone(), one.store, one.id.clone(), bytes).await.map(|_| true)
}
async fn amo_update(app: &AppHandle, one: &Kept) -> Result<bool, String> {
    let slug = one.addon.clone().ok_or("that add-on has no address on AMO")?;
    let listing = amo::listing(&slug).await?;
    if firefox::chromium_version(&listing.version) == one.version
        || firefox::id_and_key(&listing.guid).0 != one.id
    {
        return Ok(false);
    }
    let root = root(app)?;
    let bytes = amo::file(&listing).await?;
    let (app, id) = (app.clone(), one.id.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let (version, _) = library::unpack_firefox(&root, &id, &bytes, &listing.guid)?;
        listed_as(&app, &root, Store::Firefox, &id, version, None).map(|_| true)
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn extensions_page(app: AppHandle, id: String, options: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || page_of(&app, &id, options))
        .await
        .map_err(|error| error.to_string())?
}
fn page_of(app: &AppHandle, id: &str, options: bool) -> Result<String, String> {
    let (one, folder) = listed(app)
        .into_iter()
        .find(|(one, _)| one.id == id)
        .ok_or("that extension is not installed")?;
    page_for(&one, &manifest::read(&folder)?, options)
}
fn page_for(one: &Kept, about: &About, options: bool) -> Result<String, String> {
    let name = if about.name.is_empty() { one.id.as_str() } else { about.name.as_str() };
    if !one.enabled {
        return Err(format!("{name} is turned off"));
    }
    let page = if options { &about.options } else { &about.popup };
    page.as_ref()
        .map(|page| format!("chrome-extension://{}/{page}", one.id))
        .ok_or_else(|| format!("{name} has no such page"))
}
#[tauri::command]
pub fn extensions_named(link: String) -> Option<(Store, String)> {
    link::named(&link).filter(|_| link.contains("://"))
}
#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::{Path, PathBuf};

    use serde_json::{json, Value};

    use super::{
        aligned_with, chromium, everywhere, library, merged, page_for, problem_of, shown, trouble,
        wanted, went, About, Kept, Store, WebData, LARGEST,
    };

    const RUNS: &str = r#"{"manifest_version": 3, "name": "Pass", "version": "1.2.3"}"#;
    fn kept() -> Kept {
        Kept {
            id: "abcdefghijklmnopabcdefghijklmnop".to_owned(),
            store: Store::Chrome,
            version: "1.0".to_owned(),
            enabled: true,
            pinned: true,
            addon: None,
        }
    }
    fn row(folder: &Path, manifest: &str) -> Value {
        fs::write(folder.join("manifest.json"), manifest).expect("a manifest");
        serde_json::to_value(shown(kept(), folder)).expect("a row")
    }
    #[test]
    fn any_manifest_at_all_makes_a_row() {
        let folder = tempfile::tempdir().expect("a folder");
        let locale = folder.path().join("_locales/zh_CN");
        fs::create_dir_all(&locale).expect("a locale");
        fs::write(locale.join("messages.json"), r#"{"extName": {"message": 5}}"#).expect("words");
        let deep = format!("{}{}", "[".repeat(100_000), "]".repeat(100_000));
        let large = json!({
            "name": "x".repeat(4 << 20),
            "permissions": vec!["storage"; 10_000]
        })
        .to_string();
        let manifests = [
            String::new(),
            "not a manifest".to_owned(),
            "[]".to_owned(),
            "null".to_owned(),
            "42".to_owned(),
            r#""text""#.to_owned(),
            "{}".to_owned(),
            "\u{feff}{\"name\": 5, \"version\": 2}".to_owned(),
            json!({
                "name": ["x"], "version": { "a": 1 }, "icons": "icon.png", "action": "yes",
                "options_ui": [], "options_page": 3, "permissions": "storage",
                "host_permissions": [1, null, {}], "content_scripts": { "matches": "x" },
                "default_locale": 7
            })
            .to_string(),
            json!({
                "icons": { "16": 5, "abc": "a.png", "4294967296": "b.png", "-1": "c.png" },
                "action": { "default_icon": 7, "default_popup": {} }
            })
            .to_string(),
            json!({
                "name": "__MSG_extName__", "short_name": "__MSG___", "default_locale": "zh_CN",
                "icons": { "128": "图标/ícone 🧩.png" },
                "action": { "default_popup": "ポップ.html#ä" }
            })
            .to_string(),
            json!({ "name": "名前 🧩\u{0}", "default_locale": "../../x" }).to_string(),
            format!(r#"{{"name": "deep", "icons": {deep}}}"#),
            large,
        ];
        for manifest in &manifests {
            let said = row(folder.path(), manifest);
            let start = manifest.chars().take(80).collect::<String>();
            assert_eq!(said["id"], kept().id, "{start}");
            assert_eq!(said["version"], "1.0", "{start}");
            assert!(said["name"].is_string(), "{start}");
            assert!(said["permissions"].is_array(), "{start}");
        }
        fs::remove_file(folder.path().join("manifest.json")).expect("gone");
        let said = serde_json::to_value(shown(kept(), folder.path())).expect("a row");
        assert_eq!(said["version"], "1.0");
        assert_eq!(said["picture"], Value::Null);
    }
    #[test]
    fn only_a_small_picture_is_carried() {
        let folder = tempfile::tempdir().expect("a folder");
        fs::write(folder.path().join("small.png"), b"\x89PNG").expect("a picture");
        fs::create_dir(folder.path().join("folder.png")).expect("a folder");
        fs::File::create(folder.path().join("large.png"))
            .and_then(|file| file.set_len(LARGEST + 1))
            .expect("a large picture");
        let picture = |path: &str| {
            row(folder.path(), &json!({ "icons": { "16": path } }).to_string())["picture"].clone()
        };
        assert!(picture("small.png")
            .as_str()
            .is_some_and(|said| said.starts_with("data:image/png;base64,")));
        for path in ["folder.png", "large.png", "nowhere.png", "small.txt"] {
            assert_eq!(picture(path), Value::Null, "{path}");
        }
    }
    #[test]
    fn one_kept_by_orden_is_listed_once_as_orden_keeps_it_and_a_bare_pin_is_not() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let pass = Kept { version: "1.2.3".to_owned(), ..kept() };
        let folder = root.join(&pass.id).join(&pass.version);
        fs::create_dir_all(&folder).expect("a folder");
        fs::write(folder.join("manifest.json"), RUNS).expect("a manifest");
        let other = Kept { id: "b".repeat(32), ..kept() };
        let unpinned = Kept { pinned: false, ..other.clone() };
        let profile = PathBuf::from("profile");
        let installed = vec![(kept(), profile.clone()), (other.clone(), profile)];
        let list = merged(installed, &[pass.clone(), unpinned], root);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0], (pass.clone(), folder.clone()));
        assert_eq!(list[1].0, Kept { pinned: false, ..other });
        let off = Kept { enabled: false, ..pass };
        assert_eq!(merged(Vec::new(), std::slice::from_ref(&off), root), [(off, folder)]);
        let pin = Kept { id: "c".repeat(32), ..kept() };
        assert!(merged(Vec::new(), &[pin], root).is_empty());
    }
    #[test]
    fn why_chromium_would_not_load_one_shows_on_its_row_until_it_goes() {
        let folder = tempfile::tempdir().expect("a folder");
        let id = "e".repeat(32);
        let one = Kept { id: id.clone(), ..kept() };
        let why = "Chromium did not load it: Extensions.loadUnpacked: Manifest file is missing";
        went(&id, &WebData::GLOBAL, Some(why.to_owned()));
        let said = serde_json::to_value(shown(one.clone(), folder.path())).expect("a row");
        assert_eq!(said["problem"], why);
        went(&id, &WebData::GLOBAL, None);
        let said = serde_json::to_value(shown(one, folder.path())).expect("a row");
        assert_eq!(said["problem"], Value::Null);
    }
    #[test]
    fn a_change_is_asked_of_every_web_data_and_a_failure_in_any_of_them_is_told() {
        let named = |name| WebData::named(Some(name)).expect("a name");
        let all = [WebData::GLOBAL, named("note_a"), named("note_b")];
        let id = "f".repeat(32);
        for failing in &all {
            let seen = std::cell::RefCell::new(Vec::new());
            let done = everywhere(&all, &id, |data| {
                seen.borrow_mut().push(data.clone());
                went(&id, data, (data == failing).then(|| "refused".to_owned()));
                Ok(())
            });
            assert_eq!(done, Err("refused".to_owned()), "{failing:?}");
            assert_eq!(seen.into_inner(), all);
            went(&id, failing, None);
            let unread = everywhere(&all, &id, |data| {
                if data == failing {
                    return Err("unread".to_owned());
                }
                Ok(())
            });
            assert_eq!(unread, Err("unread".to_owned()), "{failing:?}");
        }
        assert_eq!(everywhere(&all, &id, |_| Ok(())), Ok(()));
    }
    #[test]
    fn what_chromium_did_not_do_for_an_extension_is_told_of_that_extension() {
        let root = Path::new("/library");
        let one = kept();
        let folder = library::folder_of(root, &one.id, &one.version);
        let one = chromium::Wanted { id: one.id, folder: Some(folder.clone()), on: true };
        let refused = || Err("refused".to_owned());
        let turned = vec![(chromium::Step::Turn(one.id.clone(), false), refused())];
        assert_eq!(trouble(&turned, &one), Some("refused".to_owned()));
        let loaded = vec![(chromium::Step::Load(folder), refused())];
        let why = "Chromium did not load it: refused".to_owned();
        assert_eq!(trouble(&loaded, &one), Some(why));
        let other = vec![(chromium::Step::Turn("b".repeat(32), false), refused())];
        assert_eq!(trouble(&other, &one), None);
    }
    #[test]
    fn a_change_is_done_only_with_the_library_that_was_read_for_it_and_a_failure_is_passed_on() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let id = "g".repeat(32);
        let library = root.join("library.json");
        let list = json!([Kept { id: id.clone(), enabled: false, ..kept() }]).to_string();
        fs::write(&library, "[{\"id\": ").expect("half written");
        let unread = aligned_with(root, &WebData::GLOBAL, |_| {
            fs::write(&library, &list).expect("made whole too late");
            Ok(Vec::new())
        });
        assert!(unread.is_err() && fs::read_to_string(&library).expect("a library") != list);
        fs::write(&library, &list).expect("a library");
        let unreached = aligned_with(root, &WebData::GLOBAL, |wanted| {
            assert!(wanted.iter().all(|one| one.id == id && !one.on) && wanted.len() == 1);
            fs::write(&library, "[]").expect("another list");
            Err("unreached".to_owned())
        });
        assert_eq!(unreached, Err("unreached".to_owned()));
        assert_eq!(problem_of(&id), Some("unreached".to_owned()));
        fs::write(&library, &list).expect("a library");
        assert_eq!(aligned_with(root, &WebData::GLOBAL, |_| Ok(Vec::new())), Ok(()));
        assert_eq!(problem_of(&id), None);
    }
    #[test]
    fn a_page_is_given_only_for_an_extension_that_is_on() {
        let about = About {
            name: "Proton Pass".to_owned(),
            popup: Some("popup.html".to_owned()),
            options: Some("settings.html#general".to_owned()),
            ..About::default()
        };
        let on = kept();
        assert_eq!(
            page_for(&on, &about, false),
            Ok(format!("chrome-extension://{}/popup.html", on.id))
        );
        assert_eq!(
            page_for(&on, &about, true),
            Ok(format!("chrome-extension://{}/settings.html#general", on.id))
        );
        let off = Kept { enabled: false, ..kept() };
        assert_eq!(page_for(&off, &about, true), Err("Proton Pass is turned off".to_owned()));
        let bare = About::default();
        assert_eq!(page_for(&on, &bare, false), Err(format!("{} has no such page", on.id)));
    }
    #[test]
    fn an_old_format_one_left_on_disk_is_listed_as_unable_to_run_and_never_handed_over() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let old = Kept { id: "k".repeat(32), version: "2026.1115.76.4".to_owned(), ..kept() };
        let folder = root.join(&old.id).join(&old.version);
        fs::create_dir_all(&folder).expect("a folder");
        fs::write(
            folder.join("manifest.json"),
            r#"{"manifest_version": 2, "name": "uBlock Origin"}"#,
        )
        .expect("a manifest");
        assert_eq!(merged(Vec::new(), std::slice::from_ref(&old), root).len(), 1);
        fs::write(root.join("library.json"), json!([old]).to_string()).expect("a library");
        assert!(wanted(root).expect("read").iter().all(|one| !one.on));
        let said = serde_json::to_value(shown(old, &folder)).expect("a row");
        assert_eq!(said["cannotRun"], "It uses an old format this browser no longer runs");
        assert_eq!(said["problem"], Value::Null);
    }
    #[test]
    fn a_broken_library_is_made_again_before_any_folder_is_tidied_or_web_data_aligned() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body_of = |name: &str| {
            let body = code.split(name).nth(1).unwrap_or_default();
            body.split("\n}\n").next().unwrap_or_default().to_owned()
        };
        let body = body_of("\nfn tidied(");
        let read = body.find("chromium::recorded(&engine)").expect("what web data keep");
        let healed = body.find("library::healed(&root, &on)").expect("a broken library made again");
        let tidied = body.find("library::tidy_keeping(").expect("folders tidied");
        assert!(read < healed && healed < tidied, "{body}");
        let body = body_of("\nfn aligned_at_opening(");
        let tidied = body.find("tidied(app)").expect("the library made again and tidied");
        let ready = body.find("chromium::already_there(").expect("what the web data keeps");
        let aligned = body.find("align(app, data)").expect("web data aligned");
        let let_go = body.find("drop(pages)").expect("its pages let go");
        assert!(tidied < ready && ready < aligned && aligned < let_go, "{body}");
    }
    #[test]
    fn a_removed_extension_s_folder_goes_even_where_chromium_did_not_remove_it() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let removing = code.split("pub async fn extensions_remove(").nth(1).unwrap_or_default();
        let removing = removing.split("\n}\n").next().unwrap_or_default();
        let asked = removing.find("let done = everywhere(").expect("every web data asked");
        let forgot = removing.find("library::forget(&root, &id)").expect("the folder gone");
        assert!(asked < forgot && !removing[asked..forgot].contains('?'), "{removing}");
    }
    #[test]
    fn a_web_data_is_aligned_with_a_change_only_once_orden_has_kept_it() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body_of = |name: &str| {
            let body = code.split(name).nth(1).unwrap_or_default();
            body.split("\n}\n").next().unwrap_or_default().to_owned()
        };
        for (name, change) in [
            ("pub async fn extensions_set(", "align_everywhere(&app, &id)"),
            ("fn listed_as(", "align_everywhere(app, &one.id)"),
            ("pub async fn extensions_remove(", "chromium::remove(&app, data, &id)"),
        ] {
            let body = body_of(name);
            let kept = body.find("library::write(").expect("the change kept");
            let after = body.find(change).expect("the web data changed");
            assert!(kept < after, "{name}: {body}");
        }
        assert!(!code.contains("chromium::enable("));
        assert!(!body_of("pub async fn extensions_remove(").contains("listed("));
        for changes in ["fn aligned_with(", "pub async fn extensions_remove("] {
            let body = body_of(changes);
            let alone = body.find("let _changing = CHANGING.held();").expect("one at a time");
            let asked = body.find("aligned(&wanted)").or(body.find("chromium::remove("));
            let read = body.find("wanted(root)?");
            assert!(asked.is_some_and(|asked| alone < asked), "{body}");
            assert!(read.is_none_or(|read| alone < read), "{body}");
        }
        assert_eq!(code.matches("everywhere(&orden_web::engine::web_data_open(), ").count(), 2);
    }
    #[test]
    fn a_library_that_cannot_be_read_is_taken_for_an_empty_one_only_where_nothing_is_changed() {
        let calls = ["kept(", "library::read(", "wanted(", " read(root)"];
        let swallows = [".unwrap_or_default()", ".unwrap_or(", ".ok()"];
        let mut swallowed = Vec::new();
        for source in [include_str!("extensions.rs"), include_str!("extensions/library.rs")] {
            let source = source.replace('\r', "");
            let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
            for call in calls {
                for (at, _) in code.match_indices(call) {
                    let open = at + call.find('(').unwrap_or_default();
                    let mut depth = 0;
                    let close = code[open..]
                        .char_indices()
                        .find(|&(_, one)| {
                            depth += match one {
                                '(' => 1,
                                ')' => -1,
                                _ => 0,
                            };
                            depth == 0
                        })
                        .map_or(open, |(by, _)| open + by + 1);
                    let after = code[close..].trim_start();
                    if swallows.iter().any(|one| after.starts_with(one)) {
                        let name = code[..at].rsplit("fn ").next().unwrap_or_default();
                        let name = name.split(['(', '<']).next().unwrap_or_default();
                        swallowed.push(name.to_owned());
                    }
                }
            }
        }
        swallowed.sort();
        swallowed.dedup();
        assert_eq!(swallowed, ["listed"]);
    }
    #[test]
    fn a_library_that_cannot_be_read_asks_no_web_data_for_anything() {
        let root = tempfile::tempdir().expect("a folder");
        assert_eq!(wanted(root.path()).map(|all| all.len()), Ok(0));
        fs::write(root.path().join("library.json"), "[{\"id\": ").expect("half written");
        assert!(wanted(root.path()).is_err());
    }
}
