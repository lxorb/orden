use orden_base::Held as _;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, PoisonError, RwLock};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter as _};

mod amo;
mod crx;
mod fetch;
mod firefox;
pub mod library;
pub mod link;
mod live;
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
static PROBLEMS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());
static PENDING: LazyLock<RwLock<HashSet<String>>> = LazyLock::new(RwLock::default);
const PATIENCE: std::time::Duration = std::time::Duration::from_secs(20);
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
fn listed(app: &AppHandle) -> Vec<(Kept, PathBuf)> {
    let _listing = LISTING.held();
    let list: Vec<(Kept, PathBuf)> = {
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
        aligned_at_start(app);
        let installed = chromium::installed(app);
        match root(app) {
            Ok(root) => {
                let (list, pending) =
                    merged(installed, &kept(app).unwrap_or_default(), &root, library::running);
                *PENDING.write().unwrap_or_else(PoisonError::into_inner) = pending;
                list
            }
            Err(_) => installed,
        }
    };
    orden_web::extension_ids::replace(list.iter().map(|(one, _)| one.id.clone()));
    list
}
fn merged(
    installed: Vec<(Kept, PathBuf)>,
    pins: &[Kept],
    root: &Path,
    running: impl Fn(&Path) -> bool,
) -> (Vec<(Kept, PathBuf)>, HashSet<String>) {
    let mut list: Vec<(Kept, PathBuf)> = installed
        .into_iter()
        .map(|(mut one, folder)| {
            one.pinned = pins.iter().find(|pin| pin.id == one.id).is_none_or(|pin| pin.pinned);
            (one, folder)
        })
        .collect();
    let mut pending = HashSet::new();
    for one in pins.iter().filter(|one| library::ours(root, one)) {
        let folder = library::folder_of(root, &one.id, &one.version);
        let loaded = list.iter().position(|(there, _)| there.id == one.id);
        if one.enabled != running(&folder) && manifest::fault(&folder).is_none() {
            pending.insert(one.id.clone());
        }
        match loaded {
            Some(at) => list[at] = (one.clone(), folder),
            None => list.push((one.clone(), folder)),
        }
    }
    (list, pending)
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
    pending: bool,
    cannot_run: Option<String>,
}
pub fn shown(kept: Kept, folder: &Path) -> Shown {
    let about = manifest::read(folder).unwrap_or_default();
    let picture = about.icon.as_deref().and_then(|icon| picture(folder, icon));
    let problem = PROBLEMS.held().iter().find(|(id, _)| *id == kept.id).map(|(_, why)| why.clone());
    let pending = PENDING.read().unwrap_or_else(PoisonError::into_inner).contains(&kept.id);
    let cannot_run = manifest::fault(folder);
    Shown { kept, about, picture, problem, gaps: firefox::gaps_in(folder), pending, cannot_run }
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
pub const HANDED_AT_START: bool = chromium::ALLOY_ONLY;
fn with_folders(root: &Path) -> Result<Vec<(Kept, Option<PathBuf>)>, String> {
    let ours = |one: Kept| {
        let folder =
            library::ours(root, &one).then(|| library::folder_of(root, &one.id, &one.version));
        (one, folder)
    };
    Ok(library::read(root)?.into_iter().map(ours).collect())
}
fn wanted(root: &Path) -> Result<Vec<chromium::Wanted>, String> {
    let wanted = |(one, folder): (Kept, Option<PathBuf>)| {
        let runs = folder.as_deref().is_none_or(|at| manifest::fault(at).is_none());
        chromium::Wanted { on: one.enabled && runs, id: one.id, folder }
    };
    Ok(with_folders(root)?.into_iter().map(wanted).collect())
}
fn align(app: &AppHandle, store: Option<&str>) -> Option<chromium::Done> {
    let root = root(app).ok()?;
    chromium::aligned(app, store, &root, removes(), || wanted(&root))
}
fn align_everywhere(app: &AppHandle, root: &Path) -> Option<chromium::Done> {
    chromium::aligned_everywhere(app, root, removes(), || wanted(root))
}
fn aligned_at_start(app: &AppHandle) {
    use std::sync::atomic::{AtomicU8, Ordering};
    static STATE: AtomicU8 = AtomicU8::new(0);
    const IDLE: u8 = 0;
    const ALIGNING: u8 = 1;
    const DONE: u8 = 2;
    if HANDED_AT_START
        || STATE.compare_exchange(IDLE, ALIGNING, Ordering::SeqCst, Ordering::SeqCst).is_err()
    {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let began = std::time::Instant::now();
        let reached = align(&app, None).is_some();
        if !reached && chromium::blocked() {
            piped(&app);
        }
        let settled = reached || chromium::blocked();
        STATE.store(if settled { DONE } else { IDLE }, Ordering::SeqCst);
        let took = format!("extensions: aligned at start: {settled} in {:?}", began.elapsed());
        orden_base::logs::say(&app, "info", &took);
    });
}
fn piped(app: &AppHandle) {
    let Ok(root) = root(app) else {
        return;
    };
    for (one, folder) in with_folders(&root).unwrap_or_default() {
        if let Some(folder) = folder {
            land(&mut global(app), &one, &folder);
        }
    }
}
fn loaded_into(done: &[(chromium::Step, Result<(), String>)], folder: &Path) -> Option<String> {
    done.iter().find_map(|(step, result)| match (step, result) {
        (chromium::Step::Load(at), Err(why)) if at == folder => {
            Some(format!("Chromium did not load it: {why}"))
        }
        _ => None,
    })
}
fn aligned_where_opened(app: &AppHandle) {
    let holding = app.clone();
    orden_web::engine::when_a_store_opens(move |store| {
        let (app, store) = (holding.clone(), store.to_owned());
        std::thread::spawn(move || align(&app, Some(&store)));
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
fn browser(method: &str, params: Value) -> Result<Value, String> {
    orden_web::engine::extensions_cdp(method, &params, PATIENCE)
}
fn global(app: &AppHandle) -> impl FnMut(&str, Value) -> Result<Value, String> + '_ {
    move |method, params| chromium::in_global(app, method, params, browser)
}
fn land(cdp: &mut impl FnMut(&str, Value) -> Result<Value, String>, one: &Kept, folder: &Path) {
    let problem =
        if manifest::fault(folder).is_some() { None } else { live::landed(cdp, one, folder) };
    if one.enabled && problem.is_none() {
        library::ran(folder);
    }
    went(&one.id, problem);
}
fn may_wait(on: bool, running: bool, blocked: bool) -> bool {
    on || !running || blocked
}
fn turned(
    cdp: &mut impl FnMut(&str, Value) -> Result<Value, String>,
    one: Kept,
    folder: &Path,
    on: bool,
) {
    if on && !library::running(folder) {
        land(cdp, &Kept { enabled: true, ..one }, folder);
    } else {
        went(&one.id, None);
    }
}
fn went(id: &str, problem: Option<String>) {
    let mut problems = PROBLEMS.held();
    problems.retain(|(one, _)| one != id);
    if let Some(why) = problem {
        problems.push((id.to_owned(), why));
    }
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
    match align_everywhere(app, root) {
        Some(done) => {
            let problem = loaded_into(&done, &folder);
            if one.enabled && problem.is_none() {
                library::ran(&folder);
            }
            went(&one.id, problem);
        }
        None => land(&mut global(app), &one, &folder),
    }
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
            if let Some(one) = list.iter_mut().find(|one| one.id == id) {
                if let Some(on) = enabled {
                    one.enabled = on;
                }
                if let Some(on) = pinned {
                    one.pinned = on;
                }
            }
            library::write(&root, &list)?;
        }
        if let Some(on) = enabled {
            let ours =
                kept(&app)?.into_iter().find(|one| one.id == id && library::ours(&root, one));
            let reached = align_everywhere(&app, &root).is_some();
            match (reached, ours) {
                (true, Some(one)) => {
                    let folder = library::folder_of(&root, &one.id, &one.version);
                    if on {
                        library::ran(&folder);
                    } else {
                        library::stopped(&folder);
                    }
                }
                (false, Some(one)) => {
                    let folder = library::folder_of(&root, &one.id, &one.version);
                    if !may_wait(on, library::running(&folder), chromium::blocked()) {
                        return Err(chromium::UNREACHED.to_owned());
                    }
                    turned(&mut global(&app), one, &folder, on);
                }
                (false, None) => return Err(chromium::UNREACHED.to_owned()),
                (true, None) => {}
            }
        }
        changed(&app);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}
#[tauri::command]
pub async fn extensions_remove(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = root(&app)?;
        let ours = kept(&app)?.into_iter().find(|one| one.id == id && library::ours(&root, one));
        {
            let _writing = WRITING.held();
            let list = kept(&app)?.into_iter().filter(|one| one.id != id).collect::<Vec<_>>();
            library::write(&root, &list)?;
        }
        match &ours {
            Some(one) => {
                let running = library::running(&library::folder_of(&root, &one.id, &one.version));
                taken_out(
                    &mut global(&app),
                    &id,
                    || chromium::remove(&app, &id),
                    || chromium::has(&app, &id),
                    running,
                )?;
            }
            None => chromium::remove(&app, &id)?,
        }
        went(&id, None);
        if let Some(one) = &ours {
            library::stopped(&library::folder_of(&root, &one.id, &one.version));
            let held =
                orden_web::engine::root(&app).ok().and_then(|at| chromium::held_on_disk(&at));
            library::forget(&root, &id, held.as_deref());
        }
        let _ = listed(&app);
        changed(&app);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}
fn taken_out(
    cdp: &mut impl FnMut(&str, Value) -> Result<Value, String>,
    id: &str,
    fallback: impl FnOnce() -> Result<(), String>,
    still_there: impl FnOnce() -> Option<bool>,
    running: bool,
) -> Result<(), String> {
    let unloaded = live::unload(cdp, id);
    match (unloaded, fallback()) {
        (_, Ok(())) => Ok(()),
        (Ok(()), Err(why)) => match still_there() {
            Some(true) => Err(why),
            _ => Ok(()),
        },
        (Err(why), Err(_)) => match still_there() {
            Some(false) => Ok(()),
            None if !running => Ok(()),
            _ => Err(why),
        },
    }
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
pub fn extensions_restart(app: AppHandle) {
    app.restart()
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
    let pending = PENDING.read().unwrap_or_else(PoisonError::into_inner).contains(id);
    page_for(&one, &manifest::read(&folder)?, pending, options)
}
fn page_for(one: &Kept, about: &About, pending: bool, options: bool) -> Result<String, String> {
    let name = if about.name.is_empty() { one.id.as_str() } else { about.name.as_str() };
    if !one.enabled {
        return Err(format!("{name} is turned off"));
    }
    if pending {
        return Err(format!("{name} is not running yet: restart Orden to finish installing it"));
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
        land, library, may_wait, merged, page_for, shown, taken_out, turned, wanted, went, About,
        Kept, Store, LARGEST,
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
    fn one_kept_by_orden_is_listed_once_and_pending_only_until_this_run_loads_it() {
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
        let nothing = |_: &Path| false;
        let this_run = |at: &Path| at == folder;
        let (list, pending) = merged(installed, &[pass.clone(), unpinned], root, nothing);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0], (pass.clone(), folder.clone()));
        assert_eq!(list[1].0, Kept { pinned: false, ..other });
        assert!(pending.contains(&pass.id) && pending.len() == 1);
        let (list, pending) = merged(Vec::new(), std::slice::from_ref(&pass), root, this_run);
        assert_eq!(list, vec![(pass.clone(), folder.clone())]);
        assert!(pending.is_empty());
        let (_, pending) = merged(Vec::new(), std::slice::from_ref(&pass), root, nothing);
        assert!(pending.contains(&pass.id));
        let off = Kept { enabled: false, ..pass.clone() };
        let (list, pending) = merged(Vec::new(), std::slice::from_ref(&off), root, nothing);
        assert_eq!(list.len(), 1);
        assert!(pending.is_empty());
        let (_, pending) = merged(Vec::new(), std::slice::from_ref(&off), root, this_run);
        assert!(pending.contains(&off.id));
        let newer = Kept { version: "1.3.0".to_owned(), ..pass };
        let newer_folder = root.join(&newer.id).join(&newer.version);
        fs::create_dir_all(&newer_folder).expect("a folder");
        fs::write(newer_folder.join("manifest.json"), RUNS).expect("a manifest");
        let (_, pending) = merged(Vec::new(), std::slice::from_ref(&newer), root, this_run);
        assert!(pending.contains(&newer.id));
        let pin = Kept { id: "c".repeat(32), ..kept() };
        let (list, pending) = merged(Vec::new(), &[pin], root, nothing);
        assert!(list.is_empty() && pending.is_empty());
    }
    #[test]
    fn why_chromium_would_not_load_one_shows_on_its_row_until_it_goes() {
        let folder = tempfile::tempdir().expect("a folder");
        let id = "e".repeat(32);
        let one = Kept { id: id.clone(), ..kept() };
        let why = "Chromium did not load it: Extensions.loadUnpacked: Manifest file is missing";
        went(&id, Some(why.to_owned()));
        let said = serde_json::to_value(shown(one.clone(), folder.path())).expect("a row");
        assert_eq!(said["problem"], why);
        went(&id, None);
        let said = serde_json::to_value(shown(one, folder.path())).expect("a row");
        assert_eq!(said["problem"], Value::Null);
    }
    #[test]
    fn with_no_extensions_page_one_loaded_at_once_runs_and_one_refused_waits_saying_why() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let made = |id: &str| {
            let one = Kept { id: id.to_owned(), version: "2.0".to_owned(), ..kept() };
            let folder = root.join(id).join("2.0");
            fs::create_dir_all(&folder).expect("a folder");
            fs::write(folder.join("manifest.json"), RUNS).expect("a manifest");
            (one, folder)
        };
        let (fine, fine_folder) = made(&"h".repeat(32));
        let mut loads = |_: &str, _: Value| Ok(json!({ "id": "h".repeat(32) }));
        land(&mut loads, &fine, &fine_folder);
        let (refused, refused_folder) = made(&"i".repeat(32));
        let mut declining =
            |_: &str, _: Value| Err("Extensions.loadUnpacked: not allowed".to_owned());
        land(&mut declining, &refused, &refused_folder);
        let (_, pending) =
            merged(Vec::new(), &[fine.clone(), refused.clone()], root, library::running);
        assert!(!pending.contains(&fine.id));
        assert!(pending.contains(&refused.id));
        let said = |one: &Kept, folder: &Path| {
            serde_json::to_value(shown(one.clone(), folder)).expect("a row")["problem"].clone()
        };
        assert_eq!(said(&fine, &fine_folder), Value::Null);
        assert_eq!(
            said(&refused, &refused_folder),
            "Chromium did not load it: Extensions.loadUnpacked: not allowed"
        );
    }
    #[test]
    fn with_no_extensions_page_one_turned_off_keeps_its_settings_and_runs_until_the_next_start() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let one = Kept { id: "j".repeat(32), version: "3.0".to_owned(), ..kept() };
        let folder = root.join(&one.id).join("3.0");
        fs::create_dir_all(&folder).expect("a folder");
        fs::write(folder.join("manifest.json"), RUNS).expect("a manifest");
        let asked = std::cell::RefCell::new(Vec::new());
        let mut cdp = |method: &str, _: Value| {
            asked.borrow_mut().push(method.to_owned());
            Ok(json!({ "id": "j".repeat(32) }))
        };
        library::ran(&folder);
        let off = Kept { enabled: false, ..one.clone() };
        turned(&mut cdp, off.clone(), &folder, false);
        let (_, pending) = merged(Vec::new(), std::slice::from_ref(&off), root, library::running);
        assert!(pending.contains(&off.id));
        turned(&mut cdp, off, &folder, true);
        let (_, pending) = merged(Vec::new(), std::slice::from_ref(&one), root, library::running);
        assert!(pending.is_empty());
        assert!(asked.borrow().is_empty(), "{asked:?}");
        library::stopped(&folder);
        turned(&mut cdp, one.clone(), &folder, true);
        assert_eq!(*asked.borrow(), ["Extensions.loadUnpacked"]);
        assert!(library::running(&folder));
    }
    #[test]
    fn a_page_is_given_only_for_an_extension_that_runs() {
        let about = About {
            name: "Proton Pass".to_owned(),
            popup: Some("popup.html".to_owned()),
            options: Some("settings.html#general".to_owned()),
            ..About::default()
        };
        let on = kept();
        assert_eq!(
            page_for(&on, &about, false, false),
            Ok(format!("chrome-extension://{}/popup.html", on.id))
        );
        assert_eq!(
            page_for(&on, &about, false, true),
            Ok(format!("chrome-extension://{}/settings.html#general", on.id))
        );
        assert_eq!(
            page_for(&on, &about, true, false),
            Err("Proton Pass is not running yet: restart Orden to finish installing it".to_owned())
        );
        let off = Kept { enabled: false, ..kept() };
        for pending in [false, true] {
            assert_eq!(
                page_for(&off, &about, pending, true),
                Err("Proton Pass is turned off".to_owned())
            );
        }
        let bare = About::default();
        assert_eq!(page_for(&on, &bare, false, false), Err(format!("{} has no such page", on.id)));
    }
    #[test]
    fn an_old_format_one_left_on_disk_cannot_run_is_never_handed_over_and_never_waits() {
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
        let (list, pending) =
            merged(Vec::new(), std::slice::from_ref(&old), root, |_: &Path| false);
        assert_eq!(list.len(), 1);
        assert!(pending.is_empty());
        let mut asked = Vec::new();
        let mut cdp = |method: &str, _: Value| {
            asked.push(method.to_owned());
            Ok(json!({}))
        };
        land(&mut cdp, &old, &folder);
        assert!(asked.is_empty(), "{asked:?}");
        let said = serde_json::to_value(shown(old, &folder)).expect("a row");
        assert_eq!(said["cannotRun"], "It uses an old format this browser no longer runs");
        assert_eq!(said["problem"], Value::Null);
        assert_eq!(said["pending"], false);
    }
    #[test]
    fn a_removal_holds_only_once_chromium_has_let_go_of_it_and_says_why_when_not() {
        let id = "n".repeat(32);
        let gone = || Ok(json!({}));
        let kept_it = || Err::<Value, String>("Uninstall failed".to_owned());
        let mut fallback_asked = false;
        assert_eq!(
            taken_out(
                &mut |_: &str, _: Value| gone(),
                &id,
                || {
                    fallback_asked = true;
                    Ok(())
                },
                || Some(true),
                true
            ),
            Ok(())
        );
        assert!(fallback_asked, "the pipe reaches one web data, so every other one is asked too");
        let elsewhere = |there: Option<bool>| {
            taken_out(
                &mut |_: &str, _: Value| gone(),
                &id,
                || Err("the engine did not remove it".to_owned()),
                || there,
                true,
            )
        };
        assert_eq!(elsewhere(Some(true)), Err("the engine did not remove it".to_owned()));
        assert_eq!(elsewhere(Some(false)), Ok(()));
        assert_eq!(elsewhere(None), Ok(()));
        let refused = |fallback: Result<(), String>, there: Option<bool>, running: bool| {
            taken_out(&mut |_: &str, _: Value| kept_it(), &id, || fallback, || there, running)
        };
        assert_eq!(refused(Ok(()), Some(true), true), Ok(()));
        let no = || Err("the engine did not remove it".to_owned());
        assert_eq!(refused(no(), Some(false), true), Ok(()));
        assert_eq!(refused(no(), None, false), Ok(()));
        let why = Err("Chromium did not remove it: Uninstall failed".to_owned());
        assert_eq!(refused(no(), Some(true), true), why);
        assert_eq!(refused(no(), None, true), why);
    }
    #[test]
    fn a_running_extension_turned_off_stops_at_once_unless_chromium_cannot_be_asked() {
        assert!(!may_wait(false, true, false));
        assert!(may_wait(false, true, true));
        assert!(may_wait(false, false, false));
        assert!(may_wait(true, true, false));
        assert!(may_wait(true, false, false));
    }
    #[test]
    fn a_listing_begun_before_a_load_never_leaves_its_pending_over_the_one_after() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("\nfn listed(").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or_default();
        let held = body.find("LISTING.held()").expect("one listing at a time");
        let read = body.find("chromium::installed(app)").expect("what Chromium has");
        let written = body.find("*PENDING.write()").expect("what waits for a restart");
        assert!(held < read && read < written, "{body}");
    }
    #[test]
    fn a_broken_library_is_made_again_before_any_folder_is_tidied_or_web_data_aligned() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("\nfn listed(").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or_default();
        let read = body.find("chromium::recorded(&engine)").expect("what web data keep");
        let healed = body.find("library::healed(&root, &on)").expect("a broken library made again");
        assert!(read < healed, "{body}");
        let tidied = body.find("library::tidy_keeping(").expect("folders tidied");
        let aligned = body.find("aligned_at_start(app)").expect("web data aligned");
        assert!(healed < tidied && tidied < aligned, "{body}");
    }
    #[test]
    fn a_removed_extension_s_folder_stays_while_a_web_data_not_open_still_loads_from_it() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let removing = code.split("pub async fn extensions_remove(").nth(1).unwrap_or_default();
        let removing = removing.split("\n}\n").next().unwrap_or_default();
        let held = removing.find("chromium::held_on_disk(").expect("what web data load from");
        let forgot = removing.find("library::forget(&root, &id, held.as_deref())").expect("kept");
        assert!(held < forgot, "{removing}");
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
            ("pub async fn extensions_set(", "align_everywhere(&app, &root)"),
            ("fn listed_as(", "align_everywhere(app, root)"),
            ("pub async fn extensions_remove(", "taken_out("),
        ] {
            let body = body_of(name);
            let kept = body.find("library::write(").expect("the change kept");
            let after = body.find(change).expect("the web data changed");
            assert!(kept < after, "{name}: {body}");
        }
        assert!(!code.contains("chromium::enable("));
        assert!(code.contains("chromium::aligned(app, store, &root, removes(), || wanted(&root))"));
        assert!(
            code.contains("chromium::aligned_everywhere(app, root, removes(), || wanted(root))")
        );
    }
    #[test]
    fn a_library_that_cannot_be_read_is_taken_for_an_empty_one_only_where_nothing_is_changed() {
        let calls = ["kept(", "with_folders(", "library::read(", "wanted(", " read(root)"];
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
        assert_eq!(swallowed, ["listed", "loaded_folders", "piped"]);
    }
    #[test]
    fn a_library_that_cannot_be_read_asks_no_web_data_for_anything() {
        let root = tempfile::tempdir().expect("a folder");
        assert_eq!(wanted(root.path()).map(|all| all.len()), Ok(0));
        fs::write(root.path().join("library.json"), "[{\"id\": ").expect("half written");
        assert!(wanted(root.path()).is_err());
    }
    #[test]
    fn every_load_and_removal_goes_through_the_global_web_data_first() {
        let source = include_str!("extensions.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert_eq!(code.matches("&mut browser").count(), 0);
        assert_eq!(code.matches("fn browser(").count(), 1);
        assert_eq!(
            code.matches("&mut global(&app)").count() + code.matches("&mut global(app)").count(),
            4
        );
        let global = code.split("fn global(").nth(1).unwrap_or_default();
        let global = global.split("\n}\n").next().unwrap_or_default();
        assert!(global.contains("chromium::in_global(app, method, params, browser)"), "{global}");
    }
}
