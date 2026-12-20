use orden_base::Held as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager as _, Webview, WebviewBuilder, WebviewUrl,
};

use orden_web::engine::devtools;

use super::library::{key as plain, Kept};
use super::link::Store;

const CONTROL: &str = "web-extensions-control";
const LEAVING: &str = "web-extension-leaving";
const PATIENCE: Duration = Duration::from_secs(20);
static USING: Mutex<()> = Mutex::new(());
static REMOVING: Mutex<()> = Mutex::new(());
static UNREACHABLE: AtomicBool = AtomicBool::new(false);
static NUMBERED: AtomicU64 = AtomicU64::new(0);
static OPEN: Mutex<Vec<String>> = Mutex::new(Vec::new());
pub fn own_pages_open() -> Vec<String> {
    OPEN.held().clone()
}
struct Borrowed<T> {
    label: String,
    page: T,
    shut: fn(&T),
}
impl<T> Borrowed<T> {
    fn new(label: String, page: T, shut: fn(&T)) -> Self {
        OPEN.held().push(label.clone());
        Self { label, page, shut }
    }
}
impl<T> Drop for Borrowed<T> {
    fn drop(&mut self) {
        (self.shut)(&self.page);
        OPEN.held().retain(|one| *one != self.label);
    }
}
fn shut(page: &Webview) {
    devtools::let_go_of(page.label());
    let _ = page.close();
}
fn borrowed(
    app: &AppHandle,
    name: &str,
    address: &str,
    store: Option<&str>,
) -> Option<Borrowed<Webview>> {
    let label = format!("{name}-{}", NUMBERED.fetch_add(1, Ordering::SeqCst));
    hidden(app, &label, address, store).map(|page| Borrowed::new(label, page, shut))
}
fn profiles() -> Vec<Option<String>> {
    std::iter::once(None).chain(orden_web::engine::stores_open().into_iter().map(Some)).collect()
}
pub const UNREACHED: &str = "the engine's extensions could not be reached";
fn everywhere(
    stores: &[Option<String>],
    mut each: impl FnMut(Option<&str>) -> Option<Result<bool, String>>,
) -> Result<bool, String> {
    let mut held = false;
    for store in stores {
        match (store, each(store.as_deref())) {
            (_, Some(Err(why))) => return Err(why),
            (_, Some(Ok(had))) => held |= had,
            (None, None) => return Err(UNREACHED.to_owned()),
            (Some(_), None) => {}
        }
    }
    Ok(held)
}
fn holds(page: &Webview, id: &str) -> bool {
    let asking = format!("chrome.management.get({}).then(() => true, () => false)", json!(id));
    asked(page, &asking) == Some(Value::Bool(true))
}
pub fn installed(app: &AppHandle) -> Vec<(Kept, PathBuf)> {
    let Some(all) = controlled(app, None, |page| asked(page, LIST)) else {
        static SAID: std::sync::Once = std::sync::Once::new();
        SAID.call_once(|| {
            orden_base::logs::say(
                app,
                "warn",
                "extensions: Chromium's extensions page cannot be opened here, so only Orden's own extensions are listed and they are turned on and off through the browser pipe",
            );
        });
        return Vec::new();
    };
    let Ok(profile) =
        orden_web::engine::root(app).map(|root| root.join("Default").join("Extensions"))
    else {
        return Vec::new();
    };
    entries(all.as_array().map(Vec::as_slice).unwrap_or_default(), &profile)
}
fn entries(all: &[Value], profile: &Path) -> Vec<(Kept, PathBuf)> {
    all.iter()
        .filter_map(|one| {
            let id = one["id"].as_str()?.to_owned();
            let version = one["version"].as_str()?.to_owned();
            let folder = match one["path"].as_str().filter(|path| !path.is_empty()) {
                Some(path) => Some(PathBuf::from(path)).filter(|folder| folder.is_dir()),
                None => unpacked(&profile.join(&id), &version),
            }?;
            let kept = Kept {
                id,
                store: if one["edge"].as_bool() == Some(true) {
                    Store::Edge
                } else {
                    Store::Chrome
                },
                version,
                enabled: one["enabled"].as_bool().unwrap_or(true),
                pinned: true,
                addon: None,
            };
            Some((kept, folder))
        })
        .collect()
}
const LIST: &str = "Promise.all([chrome.management.getAll(), chrome.developerPrivate ? chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true }).catch(() => []) : []]).then(([all, info]) => all.filter(one => one.type === 'extension').map(one => ({ id: one.id, version: one.version, enabled: one.enabled, edge: (one.updateUrl || '').includes('edge.microsoft.com'), path: (info.find(said => said.id === one.id) || {}).path || null })))";
fn unpacked(home: &Path, version: &str) -> Option<PathBuf> {
    let prefix = format!("{version}_");
    std::fs::read_dir(home)
        .ok()?
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(&prefix))
        .map(|entry| entry.path())
        .max()
}
fn set(page: &Webview, id: &str, on: bool) -> Result<(), String> {
    asked(page, &format!("chrome.management.setEnabled({}, {on}).then(() => true)", json!(id)))
        .map(|_| ())
        .ok_or_else(|| "the engine did not change it".to_string())
}
pub struct Wanted {
    pub id: String,
    pub folder: Option<PathBuf>,
    pub on: bool,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Step {
    Load(PathBuf),
    Turn(String, bool),
    Remove(String),
}
pub type Done = Vec<(Step, Result<(), String>)>;
fn steps(all: &[Value], wanted: &[Wanted], library: &Path, removes: bool) -> Vec<Step> {
    let mut steps = Vec::new();
    for one in wanted {
        let there = all.iter().find(|held| held["id"].as_str() == Some(one.id.as_str()));
        let enabled = there.and_then(|held| held["enabled"].as_bool());
        let moved = |folder: &Path| {
            there
                .and_then(|held| held["path"].as_str())
                .is_some_and(|at| !same_folder(Path::new(at), folder))
        };
        match (&one.folder, there) {
            (Some(folder), None) if one.on => steps.push(Step::Load(folder.clone())),
            (Some(folder), Some(_)) if one.on && moved(folder) => {
                steps.push(Step::Load(folder.clone()));
                if enabled != Some(true) {
                    steps.push(Step::Turn(one.id.clone(), true));
                }
            }
            (_, Some(_)) if enabled != Some(one.on) => {
                steps.push(Step::Turn(one.id.clone(), one.on));
            }
            _ => {}
        }
    }
    if !removes {
        return steps;
    }
    let inside = format!("{}\u{0}", plain(library));
    for held in all {
        let (Some(id), Some(at)) = (held["id"].as_str(), held["path"].as_str()) else {
            continue;
        };
        if !wanted.iter().any(|one| one.id == id) && plain(Path::new(at)).starts_with(&inside) {
            steps.push(Step::Remove(id.to_owned()));
        }
    }
    steps
}
pub fn aligned(
    app: &AppHandle,
    store: Option<&str>,
    library: &Path,
    removes: bool,
    wanted: impl Fn() -> Result<Vec<Wanted>, String>,
) -> Option<Done> {
    let place = store.unwrap_or("the global web data");
    let reached = controlled(app, store, |page| {
        let developer = asked(page, DEVELOPER).is_some();
        let all = asked(page, LIST)?;
        let all = all.as_array().map(Vec::as_slice).unwrap_or_default();
        let mut done = Vec::new();
        let wanted = match wanted() {
            Ok(wanted) => wanted,
            Err(why) => return Some((format!("{all:?}, and nothing is changed: {why}"), done)),
        };
        for step in steps(all, &wanted, library, removes) {
            let result = match &step {
                Step::Load(folder) => loaded(page, folder).map(|_| ()).map_err(|why| match why {
                    Failed::Said(why) | Failed::CannotRun(why) => why,
                }),
                Step::Turn(id, on) => set(page, id, *on),
                Step::Remove(id) => removed(app, store, page, id),
            };
            done.push((step, result));
        }
        Some((format!("{all:?}, developer mode kept on: {developer}"), done))
    });
    match &reached {
        Some((held, done)) => {
            orden_base::logs::say(app, "info", &format!("extensions: {place} holds {held}"));
            for (step, result) in done {
                let level = if result.is_ok() { "info" } else { "warn" };
                let line = format!("extensions: {place}: {step:?}: {result:?}");
                orden_base::logs::say(app, level, &line);
            }
        }
        None => orden_base::logs::say(app, "info", &format!("extensions: {place} was not reached")),
    }
    reached.map(|(_, done)| done)
}
pub fn aligned_everywhere(
    app: &AppHandle,
    library: &Path,
    removes: bool,
    wanted: impl Fn() -> Result<Vec<Wanted>, String>,
) -> Option<Done> {
    let mut global = None;
    for store in profiles() {
        let done = aligned(app, store.as_deref(), library, removes, &wanted);
        if store.is_none() {
            global = done;
        }
    }
    global
}
pub struct Recorded {
    pub id: String,
    pub on: bool,
    held: Option<PathBuf>,
}
pub fn recorded(engine: &Path) -> Option<Vec<Recorded>> {
    let profiles = std::fs::read_dir(engine)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .flat_map(|profile| [profile.clone(), profile.join("Default")]);
    let mut recorded = Vec::new();
    for file in profiles
        .flat_map(|profile| ["Preferences", "Secure Preferences"].map(|name| profile.join(name)))
        .filter(|file| file.is_file())
    {
        let prefs: Value = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
        let Some(all) = prefs.pointer("/extensions/settings").and_then(Value::as_object) else {
            continue;
        };
        recorded.extend(all.iter().map(|(id, one)| {
            Recorded {
                id: id.clone(),
                on: turned_on(one, ALLOY_ONLY),
                held: one["path"]
                    .as_str()
                    .filter(|_| one["location"].as_u64() != Some(FROM_THE_COMMAND_LINE))
                    .map(PathBuf::from),
            }
        }));
    }
    Some(recorded)
}
fn turned_on(one: &Value, handed_at_start: bool) -> bool {
    let reasons = match &one["disable_reasons"] {
        Value::Null => true,
        Value::Number(reasons) => reasons.as_u64() == Some(0),
        Value::Array(reasons) => reasons.is_empty(),
        _ => false,
    };
    let loaded = handed_at_start || one["location"].as_u64() != Some(FROM_THE_COMMAND_LINE);
    loaded && reasons && one["state"].as_u64() != Some(0)
}
pub fn held(recorded: &[Recorded]) -> Vec<PathBuf> {
    recorded.iter().filter_map(|one| one.held.clone()).collect()
}
pub fn held_on_disk(engine: &Path) -> Option<Vec<PathBuf>> {
    recorded(engine).map(|all| held(&all))
}
const FROM_THE_COMMAND_LINE: u64 = 8;
pub fn remove(app: &AppHandle, id: &str) -> Result<(), String> {
    if id.len() != 32 || !id.bytes().all(|byte| (b'a'..=b'p').contains(&byte)) {
        return Err("that is not an extension".to_string());
    }
    let _removing = REMOVING.held();
    everywhere(&profiles(), |store| {
        controlled(app, store, |page| {
            Some(if holds(page, id) {
                removed(app, store, page, id).map(|()| true)
            } else {
                Ok(false)
            })
        })
    })
    .map(|_| ())
}
fn removed(app: &AppHandle, store: Option<&str>, page: &Webview, id: &str) -> Result<(), String> {
    let held = |expression: &str| asked(page, &expression.replace("ID", &json!(id).to_string()));
    let was_on = held("chrome.management.get(ID).then((one) => one.enabled)")
        .and_then(|on| on.as_bool())
        .ok_or("the engine does not have it")?;
    if !was_on {
        set(page, id, true)?;
    }
    if let Some(own) =
        borrowed(app, LEAVING, &format!("chrome-extension://{id}/manifest.json"), store)
    {
        for _ in 0..50 {
            let ready = asked(&own.page, "typeof chrome.management?.uninstallSelf === 'function'");
            if ready == Some(Value::Bool(true)) {
                let _ = asked(&own.page, "(chrome.management.uninstallSelf(), true)");
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    for _ in 0..50 {
        if held("chrome.management.get(ID).then(() => true, () => false)")
            == Some(Value::Bool(false))
        {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if !was_on {
        let _ = set(page, id, false);
    }
    Err("the engine did not remove it".to_string())
}
const READY: &str = "typeof chrome.management === 'object' || location.href";
const SETTLED: Duration = Duration::from_secs(10);
const LOOK_EVERY: Duration = Duration::from_millis(100);
#[derive(Debug, PartialEq, Eq)]
enum Ready {
    Yes,
    Blocked,
    Not,
}
fn ready(said: Option<&Value>, waited: Duration) -> Ready {
    match said {
        Some(Value::Bool(true)) => Ready::Yes,
        Some(Value::String(at)) if at.starts_with("chrome-error:") => Ready::Blocked,
        Some(Value::String(at)) if waited >= SETTLED && !at.starts_with("chrome://extensions") => {
            Ready::Blocked
        }
        _ => Ready::Not,
    }
}
pub const ALLOY_ONLY: bool = cfg!(target_os = "macos");
fn worth_trying(alloy_only: bool, unreachable: bool) -> bool {
    !alloy_only && !unreachable
}
fn controlled<T>(
    app: &AppHandle,
    store: Option<&str>,
    with: impl FnOnce(&Webview) -> Option<T>,
) -> Option<T> {
    if !worth_trying(ALLOY_ONLY, UNREACHABLE.load(Ordering::SeqCst)) {
        return None;
    }
    let _using = USING.held();
    let page = borrowed(app, CONTROL, "chrome://extensions/", store)?;
    let (mut waited, mut answered) = (Duration::ZERO, false);
    while waited < PATIENCE {
        let said = asked(&page.page, READY);
        answered |= said.is_some();
        match ready(said.as_ref(), waited) {
            Ready::Yes => return with(&page.page),
            Ready::Blocked => break,
            Ready::Not => {}
        }
        std::thread::sleep(LOOK_EVERY);
        waited += LOOK_EVERY;
    }
    if answered {
        UNREACHABLE.store(true, Ordering::SeqCst);
    }
    None
}
#[derive(Debug, PartialEq, Eq)]
enum Route {
    Load(PathBuf),
    Remove(String),
}
fn routed(method: &str, params: &Value) -> Option<Route> {
    match method {
        "Extensions.loadUnpacked" => Some(Route::Load(PathBuf::from(params["path"].as_str()?))),
        "Extensions.uninstall" => Some(Route::Remove(params["id"].as_str()?.to_owned())),
        _ => None,
    }
}
#[derive(Debug, PartialEq, Eq)]
enum Failed {
    Said(String),
    CannotRun(String),
}
pub fn in_global(
    app: &AppHandle,
    method: &str,
    params: Value,
    pipe: impl FnOnce(&str, Value) -> Result<Value, String>,
) -> Result<Value, String> {
    let Some(route) = routed(method, &params) else {
        return pipe(method, params);
    };
    let answered = controlled(app, None, |page| {
        Some(match &route {
            Route::Load(folder) => loaded(page, folder),
            Route::Remove(id) if holds(page, id) => {
                removed(app, None, page, id).map(|()| json!({})).map_err(Failed::Said)
            }
            Route::Remove(_) => {
                Err(Failed::Said("Uninstall failed. Reason: could not find extension.".to_owned()))
            }
        })
    });
    settled(
        answered,
        || pipe(method, params),
        |id| controlled(app, None, |page| Some(holds(page, id))),
    )
}
fn settled(
    answered: Option<Result<Value, Failed>>,
    pipe: impl FnOnce() -> Result<Value, String>,
    global_holds: impl FnOnce(&str) -> Option<bool>,
) -> Result<Value, String> {
    match answered {
        None => pipe(),
        Some(Ok(said)) => Ok(said),
        Some(Err(Failed::Said(why))) => Err(why),
        Some(Err(Failed::CannotRun(_))) => {
            let said = pipe()?;
            match said["id"].as_str() {
                Some(id) if global_holds(id) == Some(false) => Err(format!(
                    "Chromium loaded {id} through the browser pipe into other web data, not the global one"
                )),
                _ => Ok(said),
            }
        }
    }
}
const DEVELOPER: &str =
    "chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }).then(() => true)";
const LOAD: &str = "chrome.developerPrivate.loadUnpacked({ failQuietly: true, populateError: true }).then((failed) => (failed ? { refused: failed.error || 'it was refused' } : {}), (error) => ({ unavailable: String((error && error.message) || error) }))";
const FOUND: &str = "chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true }).then((all) => all.map((one) => ({ id: one.id, path: one.path || null })))";
fn loaded(page: &Webview, folder: &Path) -> Result<Value, Failed> {
    let cannot = |why: &str| Failed::CannotRun(format!("Extensions.loadUnpacked: {why}"));
    if asked(page, DEVELOPER).is_none() {
        return Err(cannot("developer mode could not be turned on"));
    }
    orden_web::engine::pick_folder(page.label(), Some(folder)).map_err(|why| cannot(&why))?;
    let said = asked(page, LOAD);
    let _ = orden_web::engine::pick_folder(page.label(), None);
    said_by_load(said.as_ref())?;
    asked(page, FOUND)
        .and_then(|all| which(&all, super::manifest::id(folder).as_deref(), folder))
        .map(|id| json!({ "id": id }))
        .ok_or_else(|| Failed::Said("Chromium did not say which extension it loaded".to_owned()))
}
fn said_by_load(said: Option<&Value>) -> Result<(), Failed> {
    let why = |field: &str| {
        said?
            .get(field)
            .map(|why| format!("Extensions.loadUnpacked: {}", why.as_str().unwrap_or_default()))
    };
    match (said, why("refused"), why("unavailable")) {
        (None, _, _) => {
            Err(Failed::CannotRun("Extensions.loadUnpacked: Chromium did not answer".to_owned()))
        }
        (_, Some(why), _) => Err(Failed::Said(why)),
        (_, _, Some(why)) => Err(Failed::CannotRun(why)),
        _ => Ok(()),
    }
}
fn which(all: &Value, expected: Option<&str>, folder: &Path) -> Option<String> {
    let all = all.as_array()?;
    let id = |one: &Value| one["id"].as_str().map(str::to_owned);
    match expected {
        Some(expected) => all.iter().filter_map(id).find(|one| one == expected),
        None => all
            .iter()
            .find(|one| {
                one["path"].as_str().is_some_and(|at| plain(Path::new(at)) == plain(folder))
            })
            .and_then(id),
    }
}
fn same_folder(one: &Path, other: &Path) -> bool {
    plain(one) == plain(other)
}
pub fn blocked() -> bool {
    !worth_trying(ALLOY_ONLY, UNREACHABLE.load(Ordering::SeqCst))
}
pub fn has(app: &AppHandle, id: &str) -> Option<bool> {
    everywhere(&profiles(), |store| controlled(app, store, |page| Some(Ok(holds(page, id))))).ok()
}
fn hidden(app: &AppHandle, label: &str, address: &str, store: Option<&str>) -> Option<Webview> {
    let window = app.get_window("main")?;
    let address: tauri::Url = address.parse().ok()?;
    let builder = WebviewBuilder::new(label, WebviewUrl::External(address))
        .focused(false)
        .disable_drag_drop_handler();
    let builder = orden_web::engine::web_store(builder, app, store).ok()?;
    let (made, waiting) = std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let built = orden_web::engine::add_child(
            &window,
            builder,
            LogicalPosition::new(-10_000.0, -10_000.0),
            LogicalSize::new(400.0, 300.0),
        );
        if let Ok(view) = &built {
            let _ = view.hide();
        }
        let _ = made.try_send(built.ok());
    })
    .ok()?;
    waiting.recv_timeout(PATIENCE).ok().flatten()
}
fn asked(page: &Webview, expression: &str) -> Option<Value> {
    let said = devtools::call(
        page,
        None,
        "Runtime.evaluate",
        &json!({ "expression": expression, "awaitPromise": true, "returnByValue": true }),
        PATIENCE,
    )
    .ok()?;
    if said.get("exceptionDetails").is_some() {
        return None;
    }
    said.get("result")?.get("value").cloned()
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn folder(at: &Path) -> PathBuf {
        std::fs::create_dir_all(at).expect("a folder");
        at.to_path_buf()
    }
    #[test]
    fn one_from_a_store_is_read_where_chromium_unpacked_it() {
        let profile = tempfile::tempdir().expect("a profile");
        let id = "eimadpbcbfnmbkopoojfekhnkhdbieeh";
        folder(&profile.path().join(id).join("4.9.0_0"));
        let newest = folder(&profile.path().join(id).join("4.9.0_1"));
        let all =
            [json!({ "id": id, "version": "4.9.0", "enabled": true, "edge": false, "path": null })];
        let found = entries(&all, profile.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].1, newest);
        assert_eq!(found[0].0.store, Store::Chrome);
    }
    #[test]
    fn one_loaded_unpacked_is_read_where_it_was_loaded_from() {
        let profile = tempfile::tempdir().expect("a profile");
        let loaded = tempfile::tempdir().expect("a folder of its own");
        let id = "ddkjiahejlhfcafbddmgiahcphecmpfh";
        let all = [json!({
            "id": id,
            "version": "2026.1",
            "enabled": false,
            "edge": true,
            "path": loaded.path().to_string_lossy(),
        })];
        let found = entries(&all, profile.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].1, loaded.path());
        assert!(!found[0].0.enabled);
        assert_eq!(found[0].0.store, Store::Edge);
    }
    #[test]
    fn one_whose_files_are_nowhere_is_left_out() {
        let profile = tempfile::tempdir().expect("a profile");
        let all = [
            json!({ "id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "version": "1", "enabled": true, "path": null }),
            json!({ "id": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "version": "1", "enabled": true, "path": r"C:\nowhere\at\all" }),
        ];
        assert!(entries(&all, profile.path()).is_empty());
    }
    #[test]
    fn a_page_orden_opens_for_itself_is_closed_once_used_however_the_use_ends() {
        struct Page(String);
        thread_local! {
            static CLOSED: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
        }
        fn closed(page: &Page) {
            CLOSED.with(|all| all.borrow_mut().push(page.0.clone()));
        }
        let used = |which: &str, fails: bool| -> Option<()> {
            let label = format!("web-extensions-control-{which}");
            let page = Borrowed::new(label, Page(which.to_owned()), closed);
            assert!(own_pages_open().contains(&page.label));
            if fails {
                return None;
            }
            Some(())
        };
        assert_eq!(used("t1", false), Some(()));
        assert_eq!(used("t2", true), None);
        assert!(std::panic::catch_unwind(|| {
            let _page =
                Borrowed::new("web-extension-leaving-t3".to_owned(), Page("t3".to_owned()), closed);
            panic!("a use that breaks")
        })
        .is_err());
        assert!(own_pages_open().iter().all(|one| !one.contains("-t")));
        assert_eq!(CLOSED.with(|all| all.borrow().clone()), ["t1", "t2", "t3"]);
    }
    #[test]
    fn a_change_reaches_every_web_data_that_holds_the_extension_and_fails_only_where_it_must() {
        let stores = [None, Some("note_a".to_owned()), Some("note_b".to_owned())];
        let mut seen = Vec::new();
        let held = everywhere(&stores, |store| {
            seen.push(store.map(str::to_owned));
            Some(Ok(store == Some("note_b")))
        });
        assert_eq!(held, Ok(true));
        assert_eq!(seen, stores.to_vec());
        assert_eq!(everywhere(&stores, |_| Some(Ok(false))), Ok(false));
        assert_eq!(everywhere(&stores, |store| store.map(|_| Ok(true))), Err(UNREACHED.to_owned()));
        assert_eq!(everywhere(&stores, |store| store.is_none().then_some(Ok(true))), Ok(true));
        let mut after = 0;
        let failed = everywhere(&stores, |store| {
            after += 1;
            Some(if store == Some("note_a") { Err("refused".to_owned()) } else { Ok(true) })
        });
        assert_eq!((failed, after), (Err("refused".to_owned()), 2));
    }
    #[test]
    fn a_web_data_that_holds_an_extension_where_orden_keeps_it_is_never_handed_it_again() {
        let home = tempfile::tempdir().expect("a home");
        let kept = folder(&home.path().join("a").join("1.0"));
        let newer = folder(&home.path().join("a").join("1.1"));
        let outside = tempfile::tempdir().expect("a folder Orden does not keep");
        let library = home.path();
        let id = |letter: &str| letter.repeat(32);
        let wanted = |letter: &str, folder: &Path, on: bool| Wanted {
            id: id(letter),
            folder: Some(folder.to_path_buf()),
            on,
        };
        let held = |letter: &str, folder: Option<&Path>, enabled: bool| {
            let path = folder.map(|at| at.to_string_lossy());
            json!({ "id": id(letter), "enabled": enabled, "path": path })
        };
        let spelled = format!("{}{}", kept.join(".").display(), std::path::MAIN_SEPARATOR);
        let all = [
            held("a", Some(&kept), true),
            held("b", None, true),
            held("c", Some(&kept), false),
            held("d", Some(&kept), true),
            held("f", Some(Path::new(&spelled)), true),
            held("g", Some(&kept), true),
            held("h", Some(&kept), false),
            held("i", Some(outside.path()), true),
        ];
        let calm = [
            wanted("a", &kept, true),
            wanted("b", &newer, true),
            wanted("c", &kept, false),
            wanted("d", &kept, true),
            wanted("e", &kept, false),
            wanted("f", &kept, true),
            wanted("g", &kept, true),
            wanted("h", &kept, false),
        ];
        assert_eq!(steps(&all, &calm, library, true), []);
        let changed = [
            wanted("a", &newer, true),
            wanted("c", &kept, true),
            wanted("d", &kept, false),
            wanted("e", &kept, true),
            wanted("g", &newer, false),
            wanted("h", &newer, true),
        ];
        assert_eq!(
            steps(&all, &changed, library, true),
            [
                Step::Load(newer.clone()),
                Step::Turn(id("c"), true),
                Step::Turn(id("d"), false),
                Step::Load(kept.clone()),
                Step::Turn(id("g"), false),
                Step::Load(newer.clone()),
                Step::Turn(id("h"), true),
                Step::Remove(id("f")),
            ]
        );
        let made_again = steps(&all, &changed, library, false);
        assert!(!made_again.contains(&Step::Remove(id("f"))), "{made_again:?}");
        let unknown = Wanted { id: id("c"), folder: None, on: true };
        let nowhere = Path::new("/nowhere");
        assert_eq!(steps(&all, &[unknown], nowhere, true), [Step::Turn(id("c"), true)]);
        assert_eq!(steps(&[], &[wanted("a", &kept, true)], library, true), [Step::Load(kept)]);
    }
    #[test]
    fn the_folders_every_web_data_still_loads_from_are_read_from_its_preferences() {
        let engine = tempfile::tempdir().expect("an engine folder");
        let write = |at: PathBuf, path: &str, location: u64| {
            std::fs::create_dir_all(at.parent().expect("a profile")).expect("a profile");
            let mut settings = serde_json::Map::new();
            settings.insert("a".repeat(32), json!({ "path": path, "location": location }));
            let prefs = json!({ "extensions": { "settings": settings } });
            std::fs::write(at, prefs.to_string()).expect("preferences");
        };
        write(engine.path().join("Default").join("Preferences"), "/kept/a/1.0", 4);
        write(engine.path().join("store-note_x").join("Secure Preferences"), "/kept/a/0.9", 4);
        write(engine.path().join("app").join("Preferences"), "/kept/a/0.8", 8);
        std::fs::write(engine.path().join("Local State"), "{}").expect("a file");
        let mut held = held_on_disk(engine.path()).expect("every web data read");
        held.sort();
        assert_eq!(held, [PathBuf::from("/kept/a/0.9"), PathBuf::from("/kept/a/1.0")]);
        std::fs::write(engine.path().join("app").join("Preferences"), "{\"extensions\": {")
            .expect("half written");
        assert_eq!(held_on_disk(engine.path()), None);
    }
    #[test]
    fn an_extension_is_taken_out_of_a_web_data_only_when_a_library_that_can_be_read_leaves_it_out()
    {
        let home = tempfile::tempdir().expect("a home");
        let root = home.path();
        let id = "a".repeat(32);
        let at = folder(&root.join(&id).join("1.0"));
        std::fs::write(
            at.join("manifest.json"),
            r#"{"manifest_version": 3, "name": "x", "version": "1.0"}"#,
        )
        .expect("a manifest");
        let held = [json!({ "id": id, "enabled": true, "path": at.to_string_lossy() })];
        let entry = |version: &str| {
            format!(
                r#"[{{"id":"{id}","store":"chrome","version":"{version}","enabled":true,"pinned":true}}]"#
            )
        };
        let library = root.join("library.json");
        let wanted = || super::super::wanted(root);
        std::fs::write(&library, entry("1.0")).expect("a library");
        assert_eq!(steps(&held, &wanted().expect("read"), root, true), []);
        let bare = folder(&root.join("b".repeat(32)).join("1.0"));
        let both = [
            held[0].clone(),
            json!({ "id": "b".repeat(32), "enabled": true, "path": bare.to_string_lossy() }),
        ];
        std::fs::write(&library, entry("1.0-beta")).expect("an entry it cannot take");
        assert!(wanted().is_err());
        let healed = super::super::library::healed(root, std::slice::from_ref(&id));
        assert!(super::super::made_again(&healed), "{healed:?}");
        assert_eq!(steps(&both, &wanted().expect("read"), root, false), []);
        std::fs::remove_file(&library).expect("gone");
        assert!(wanted().is_err());
        let healed = super::super::library::healed(root, std::slice::from_ref(&id));
        assert!(super::super::made_again(&healed), "{healed:?}");
        assert_eq!(steps(&both, &wanted().expect("read"), root, false), []);
        let healed = super::super::library::healed(root, std::slice::from_ref(&id));
        assert!(!super::super::made_again(&healed), "{healed:?}");
        std::fs::write(&library, "[]").expect("removed by the person");
        assert_eq!(steps(&held, &wanted().expect("read"), root, true), [Step::Remove(id)]);
    }
    #[test]
    fn whether_a_web_data_keeps_an_extension_on_is_read_from_its_preferences() {
        let engine = tempfile::tempdir().expect("an engine folder");
        let settings = json!({
            "a".repeat(32): { "path": "/kept/a/1.0", "location": 4, "disable_reasons": [] },
            "b".repeat(32): { "path": "/kept/b/1.0", "location": 4, "disable_reasons": [1] },
            "c".repeat(32): { "path": "/kept/c/1.0", "location": 8, "disable_reasons": 0 },
            "d".repeat(32): { "path": "/kept/d/1.0", "location": 4, "disable_reasons": 1 },
            "e".repeat(32): { "path": "/kept/e/1.0", "location": 4, "state": 0 },
            "f".repeat(32): { "path": "/kept/f/1.0", "location": 4, "state": 1 },
        });
        let profile = engine.path().join("Default");
        std::fs::create_dir_all(&profile).expect("a profile");
        let prefs = json!({ "extensions": { "settings": settings } }).to_string();
        std::fs::write(profile.join("Preferences"), prefs).expect("preferences");
        let mut on: Vec<String> = recorded(engine.path())
            .expect("read")
            .into_iter()
            .filter(|one| one.on)
            .map(|one| one.id)
            .collect();
        on.sort();
        let mut expected = vec!["a".repeat(32), "f".repeat(32)];
        if ALLOY_ONLY {
            expected.push("c".repeat(32));
            expected.sort();
        }
        assert_eq!(on, expected);
        let left = json!({ "location": 8, "disable_reasons": [] });
        assert!(!turned_on(&left, false));
        assert!(turned_on(&left, true));
    }
    #[test]
    fn developer_mode_is_turned_on_before_a_web_data_is_compared_so_what_it_keeps_stays_on() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("pub fn aligned(").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or_default();
        let developer = body.find("asked(page, DEVELOPER)").expect("developer mode asked");
        let listed = body.find("asked(page, LIST)").expect("what the web data holds");
        assert!(developer < listed, "{body}");
    }
    #[test]
    fn loading_and_removing_go_through_the_global_web_data_s_own_page_not_the_one_last_used() {
        let path = "/config/extensions/x/1.0";
        assert_eq!(
            routed("Extensions.loadUnpacked", &json!({ "path": path })),
            Some(Route::Load(PathBuf::from(path)))
        );
        assert_eq!(
            routed("Extensions.uninstall", &json!({ "id": "a".repeat(32) })),
            Some(Route::Remove("a".repeat(32)))
        );
        assert_eq!(routed("Extensions.loadUnpacked", &json!({})), None);
        assert_eq!(routed("Extensions.getExtensions", &json!({})), None);
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("pub fn in_global(").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or_default();
        assert!(body.contains("controlled(app, None,"), "{body}");
        let loading = code.split("fn loaded(").nth(1).unwrap_or_default();
        let loading = loading.split("\n}\n").next().unwrap_or_default();
        let (asks, loads, forgets) = (
            loading.find("pick_folder(page.label(), Some(folder))").unwrap_or(usize::MAX),
            loading.find("asked(page, LOAD)").unwrap_or(usize::MAX),
            loading.find("pick_folder(page.label(), None)").unwrap_or(usize::MAX),
        );
        assert!(asks < loads && loads < forgets && forgets < usize::MAX, "{loading}");
        assert!(!code.contains("set_focus"));
    }
    #[test]
    fn the_extension_loaded_is_known_by_its_own_id_or_by_its_folder_however_that_folder_is_reached()
    {
        let home = tempfile::tempdir().expect("a home");
        let real = folder(&home.path().join("real").join("x").join("1.0"));
        let linked = home.path().join("linked");
        #[cfg(unix)]
        std::os::unix::fs::symlink(home.path().join("real"), &linked).expect("a link");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(home.path().join("real"), &linked).expect("a link");
        let through_link = linked.join("x").join("1.0");
        let (own, other) = ("a".repeat(32), "b".repeat(32));
        let all = json!([
            { "id": other, "path": home.path().join("elsewhere").to_string_lossy() },
            { "id": own, "path": real.to_string_lossy() },
        ]);
        assert_eq!(which(&all, None, &through_link), Some(own.clone()));
        assert_eq!(which(&all, None, &real), Some(own.clone()));
        assert_eq!(which(&all, Some(&other), &through_link), Some(other.clone()));
        assert_eq!(which(&all, Some(&"c".repeat(32)), &real), None);
        assert_eq!(which(&all, None, &home.path().join("nowhere")), None);
        assert_eq!(which(&json!(null), None, &real), None);
    }
    #[test]
    fn what_the_global_page_cannot_do_goes_through_the_pipe_but_what_chromium_refuses_is_said() {
        let refused = Failed::Said("Extensions.loadUnpacked: Manifest file is missing".to_owned());
        let cannot = Failed::CannotRun("Extensions.loadUnpacked: developer mode".to_owned());
        let id = "a".repeat(32);
        let piped = || Ok(json!({ "id": "a".repeat(32) }));
        let unused = || -> Result<Value, String> { panic!("the pipe is not asked") };
        assert_eq!(
            settled(Some(Err(refused)), unused, |_| panic!("nothing is checked")),
            Err("Extensions.loadUnpacked: Manifest file is missing".to_owned())
        );
        assert_eq!(
            settled(Some(Ok(json!({ "id": id }))), unused, |_| None),
            Ok(json!({ "id": id }))
        );
        assert_eq!(settled(None, piped, |_| panic!("nothing is checked")), Ok(json!({ "id": id })));
        let mut checked = Vec::new();
        assert_eq!(
            settled(Some(Err(cannot)), piped, |one| {
                checked.push(one.to_owned());
                Some(true)
            }),
            Ok(json!({ "id": id }))
        );
        assert_eq!(checked, std::slice::from_ref(&id));
        let cannot = || Some(Err(Failed::CannotRun("no developer mode".to_owned())));
        let elsewhere = settled(cannot(), piped, |_| Some(false)).expect_err("not claimed");
        assert!(elsewhere.contains(&id) && elsewhere.contains("not the global"), "{elsewhere}");
        assert_eq!(settled(cannot(), piped, |_| None), Ok(json!({ "id": id })));
        assert_eq!(
            settled(cannot(), || Err("Extensions.loadUnpacked: not allowed".to_owned()), |_| None),
            Err("Extensions.loadUnpacked: not allowed".to_owned())
        );
    }
    #[test]
    fn a_load_chromium_tried_and_refused_is_final_and_one_the_page_could_not_start_is_not() {
        assert_eq!(said_by_load(Some(&json!({}))), Ok(()));
        assert_eq!(
            said_by_load(Some(&json!({ "refused": "Manifest file is missing or unreadable" }))),
            Err(Failed::Said(
                "Extensions.loadUnpacked: Manifest file is missing or unreadable".to_owned()
            ))
        );
        for unable in [
            Some(
                json!({ "unavailable": "Must be in developer mode to load unpacked extensions." }),
            ),
            Some(json!({ "unavailable": "File selection was canceled." })),
            None,
        ] {
            assert!(
                matches!(said_by_load(unable.as_ref()), Err(Failed::CannotRun(_))),
                "{unable:?}"
            );
        }
        assert!(LOAD.contains("refused:") && LOAD.contains("unavailable:"), "{LOAD}");
    }
    #[test]
    fn every_change_asks_each_web_data_through_a_page_opened_in_it() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let aligning = code.split("pub fn aligned_everywhere(").nth(1).unwrap_or_default();
        let aligning = aligning.split("\n}\n").next().unwrap_or_default();
        assert!(aligning.contains("for store in profiles()"), "{aligning}");
        let aligned = code.split("pub fn aligned(").nth(1).unwrap_or_default();
        let aligned = aligned.split("\n}\n").next().unwrap_or_default();
        assert!(aligned.contains("controlled(app, store,"), "{aligned}");
        for name in ["pub fn remove(", "pub fn has("] {
            let body = code
                .split(name)
                .nth(1)
                .unwrap_or_default()
                .split("\n}\n")
                .next()
                .unwrap_or_default();
            assert!(body.contains("everywhere(&profiles()"), "{name}");
            assert!(body.contains("controlled(app, store,"), "{name}");
        }
        assert!(code.contains("web_store(builder, app, store)"));
    }
    #[test]
    fn the_extensions_page_is_given_up_only_when_chromium_blocks_it_not_while_it_loads() {
        let at = |href: &str| Value::String(href.to_owned());
        let early = Duration::from_millis(300);
        assert_eq!(ready(Some(&Value::Bool(true)), early), Ready::Yes);
        assert_eq!(ready(Some(&at("chrome-error://chromewebdata/")), early), Ready::Blocked);
        assert_eq!(ready(Some(&at("about:blank")), early), Ready::Not);
        assert_eq!(ready(Some(&at("about:blank")), SETTLED), Ready::Blocked);
        assert_eq!(ready(Some(&at("chrome://extensions/")), SETTLED * 3), Ready::Not);
        assert_eq!(ready(Some(&Value::Bool(false)), SETTLED * 3), Ready::Not);
        assert_eq!(ready(None, SETTLED * 3), Ready::Not);
    }
    #[test]
    fn where_every_tab_is_alloy_the_extensions_page_is_never_tried_so_a_listing_does_not_wait() {
        assert!(worth_trying(false, false));
        assert!(!worth_trying(true, false));
        assert!(!worth_trying(false, true));
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("fn controlled<T>").nth(1).unwrap_or_default();
        let inside = body.split_once("{\n").map(|(_, rest)| rest).unwrap_or_default();
        let first = inside.lines().next().unwrap_or_default();
        assert!(first.contains("worth_trying(ALLOY_ONLY"), "{first}");
    }
    #[test]
    fn every_page_orden_opens_for_itself_is_borrowed_and_so_closed() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert_eq!(code.matches("hidden(app, ").count(), 1, "a page opened outside borrowed()");
        assert!(code.contains(
            "hidden(app, &label, address, store).map(|page| Borrowed::new(label, page, shut))"
        ));
        assert!(!code.contains("get_webview("), "a page kept around to be found again");
    }
}
