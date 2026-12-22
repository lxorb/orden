use orden_base::Held as _;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager as _, Webview, WebviewBuilder, WebviewUrl,
};

use orden_web::engine::{chrome_page, devtools, ChromePage, WebData};

use super::library::{key as plain, Kept};
use super::link::Store;

const CONTROL: &str = "extensions-control";
const LEAVING: &str = "extension-leaving";
const PATIENCE: Duration = Duration::from_secs(20);
static USING: Mutex<()> = Mutex::new(());
static UNREACHABLE: AtomicBool = AtomicBool::new(false);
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
const VIEWS_ARE_ALLOY: bool = cfg!(target_os = "macos");
enum Shown {
    View(Webview),
    Window(ChromePage),
}
struct Page {
    shown: Shown,
    origin: String,
}
fn shut(page: &Page) {
    if let Shown::View(view) = &page.shown {
        closed(view);
    }
}
fn closed(view: &Webview) {
    devtools::let_go_of(view.label());
    let _ = view.close();
}
fn borrowed(app: &AppHandle, name: &str, address: &str, data: &WebData) -> Option<Borrowed<Page>> {
    let label = orden_web::web_tabs::own_page(name);
    let shown = if VIEWS_ARE_ALLOY {
        let beside = hidden(app, &label, "about:blank", data)?;
        let window = chrome_page(&beside, &label, address, PATIENCE);
        closed(&beside);
        Shown::Window(window?)
    } else {
        Shown::View(hidden(app, &label, address, data)?)
    };
    let page = Page { shown, origin: origin_of(address) };
    Some(Borrowed::new(label, page, shut))
}
fn origin_of(address: &str) -> String {
    address.split('/').take(3).collect::<Vec<_>>().join("/")
}
const UNREACHED: &str = "the engine's extensions could not be reached";
fn is_gone(page: &Page, id: &str) -> Option<bool> {
    let asking = format!("chrome.management.get({}).then(() => false, () => true)", json!(id));
    asked(page, &asking)?.as_bool()
}
fn goes(page: &Page, id: &str) -> Option<bool> {
    for _ in 0..50 {
        if is_gone(page, id)? {
            return Some(true);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Some(false)
}
pub fn installed(app: &AppHandle) -> Vec<(Kept, PathBuf)> {
    let Some(all) = controlled(app, &WebData::GLOBAL, |page| asked(&page.page, LIST)) else {
        static SAID: std::sync::Once = std::sync::Once::new();
        SAID.call_once(|| {
            orden_base::logs::say(
                app,
                "warn",
                "extensions: Chromium's extensions page cannot be opened here, so only Orden's own extensions are listed",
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
fn set(page: &Page, id: &str, on: bool) -> Result<(), String> {
    let id = json!(id);
    let asking = format!("chrome.management.setEnabled({id}, {on}).then(() => true, () => false)");
    match asked(page, &asking).and_then(|done| done.as_bool()) {
        Some(true) => Ok(()),
        Some(false) => Err("the engine did not change it".to_owned()),
        None => Err(UNREACHED.to_owned()),
    }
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
        let elsewhere = |folder: &Path| {
            there.is_none_or(|held| {
                held["path"].as_str().is_some_and(|at| !same_folder(Path::new(at), folder))
            })
        };
        match (&one.folder, there) {
            (Some(folder), _) if one.on && elsewhere(folder) => {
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
    data: &WebData,
    library: &Path,
    removes: bool,
    wanted: &[Wanted],
) -> Result<Done, String> {
    let place = data.store().unwrap_or("the global web data");
    let reached = controlled(app, data, |control| {
        let page = &control.page;
        let developer = asked(page, DEVELOPER).is_some();
        let all = asked(page, LIST)?;
        let all = all.as_array().map(Vec::as_slice).unwrap_or_default();
        all.iter().filter_map(|one| one["id"].as_str()).for_each(|id| met(data, id));
        let mut done = Vec::new();
        for step in steps(all, wanted, library, removes) {
            let result = match &step {
                Step::Load(folder) => handed(app, data, control, folder),
                Step::Turn(id, on) => set(page, id, *on),
                Step::Remove(id) => removed(app, data, page, id),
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
    reached.map(|(_, done)| done).ok_or_else(|| UNREACHED.to_owned())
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
    recorded_in(profiles)
}
fn recorded_in(profiles: impl IntoIterator<Item = PathBuf>) -> Option<Vec<Recorded>> {
    let mut recorded = Vec::new();
    for file in profiles
        .into_iter()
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
                on: turned_on(one),
                held: one["path"]
                    .as_str()
                    .filter(|_| one["location"].as_u64() != Some(FROM_THE_COMMAND_LINE))
                    .map(PathBuf::from),
            }
        }));
    }
    Some(recorded)
}
pub fn already_there(profile: &Path, wanted: &[Wanted], library: &Path, removes: bool) -> bool {
    recorded_in([profile.to_owned(), profile.join("Default")]).is_some_and(|recorded| {
        let held: Vec<Value> = recorded
            .iter()
            .filter_map(|one| {
                let path = one.held.as_ref().filter(|path| path.is_dir())?;
                Some(json!({ "id": one.id, "enabled": one.on, "path": path.to_string_lossy() }))
            })
            .collect();
        steps(&held, wanted, library, removes).is_empty()
    })
}
fn turned_on(one: &Value) -> bool {
    let reasons = match &one["disable_reasons"] {
        Value::Null => true,
        Value::Number(reasons) => reasons.as_u64() == Some(0),
        Value::Array(reasons) => reasons.is_empty(),
        _ => false,
    };
    reasons && one["state"].as_u64() != Some(0)
}
pub fn held(recorded: &[Recorded]) -> Vec<PathBuf> {
    recorded.iter().filter_map(|one| one.held.clone()).collect()
}
const FROM_THE_COMMAND_LINE: u64 = 8;
pub fn remove(app: &AppHandle, data: &WebData, id: &str) -> Result<(), String> {
    if id.len() != 32 || !id.bytes().all(|byte| (b'a'..=b'p').contains(&byte)) {
        return Err("that is not an extension".to_string());
    }
    controlled(app, data, |control| {
        let page = &control.page;
        Some(if is_gone(page, id)? { Ok(()) } else { removed(app, data, page, id) })
    })
    .unwrap_or_else(|| Err(UNREACHED.to_owned()))
}
fn removed(app: &AppHandle, data: &WebData, page: &Page, id: &str) -> Result<(), String> {
    let _ = set(page, id, true);
    if let Some(own) =
        borrowed(app, LEAVING, &format!("chrome-extension://{id}/manifest.json"), data)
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
    match goes(page, id).or_else(|| reached(app, data, |fresh| goes(&fresh.page, id))) {
        Some(true) => Ok(()),
        Some(false) => {
            let _ = set(page, id, false);
            Err("the engine did not remove it".to_owned())
        }
        None => Err(UNREACHED.to_owned()),
    }
}
const REFUSED_OR_AT: &str = "location.protocol === 'chrome-error:' || location.origin";
const LOOK_EVERY: Duration = Duration::from_millis(100);
const LOOK_PATIENCE: Duration = Duration::from_secs(2);
const LOOKS_AT_EACH_PAGE: [u32; 5] = [15, 15, 30, 50, 90];
fn controlled<T>(
    app: &AppHandle,
    data: &WebData,
    with: impl FnOnce(&Borrowed<Page>) -> Option<T>,
) -> Option<T> {
    if blocked() {
        return None;
    }
    let _using = USING.held();
    reached(app, data, with)
}
fn reached<T>(
    app: &AppHandle,
    data: &WebData,
    with: impl FnOnce(&Borrowed<Page>) -> Option<T>,
) -> Option<T> {
    for looks in LOOKS_AT_EACH_PAGE {
        let page = borrowed(app, CONTROL, "chrome://extensions/", data)?;
        for _ in 0..looks {
            match told(&page.page, REFUSED_OR_AT, LOOK_PATIENCE) {
                Some(Value::Bool(true)) => {
                    UNREACHABLE.store(true, Ordering::SeqCst);
                    return None;
                }
                Some(Value::String(at)) if at == page.page.origin => return with(&page),
                _ => std::thread::sleep(LOOK_EVERY),
            }
        }
    }
    None
}
const DEVELOPER: &str =
    "chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }).then(() => true)";
const LOAD: &str = "chrome.developerPrivate.loadUnpacked({ failQuietly: true, populateError: true }).then((failed) => (failed ? { refused: failed.error || 'it was refused' } : {}), (error) => ({ unavailable: String((error && error.message) || error) }))";
const FOUND: &str = "chrome.developerPrivate.getExtensionsInfo({ includeDisabled: true, includeTerminated: true }).then((all) => all.map((one) => ({ id: one.id, path: one.path || null })))";
fn loaded(Borrowed { label, page, .. }: &Borrowed<Page>, folder: &Path) -> Result<(), String> {
    if asked(page, DEVELOPER).is_none() {
        return Err("Extensions.loadUnpacked: developer mode could not be turned on".to_owned());
    }
    orden_web::engine::pick_folder(label, Some(folder))?;
    let said = asked(page, LOAD);
    let _ = orden_web::engine::pick_folder(label, None);
    said_by_load(said.as_ref())?;
    asked(page, FOUND)
        .and_then(|all| which(&all, super::manifest::id(folder).as_deref(), folder))
        .map(|_| ())
        .ok_or_else(|| "Chromium did not say which extension it loaded".to_owned())
}
static MET: Mutex<BTreeSet<(WebData, String)>> = Mutex::new(BTreeSet::new());
fn met(data: &WebData, id: &str) {
    MET.held().insert((data.clone(), id.to_owned()));
}
fn handed(
    app: &AppHandle,
    data: &WebData,
    control: &Borrowed<Page>,
    folder: &Path,
) -> Result<(), String> {
    let id = super::manifest::id(folder).unwrap_or_default();
    if !MET.held().contains(&(data.clone(), id.clone())) {
        if let Some(version) = remembered(&orden_web::engine::profile(app, data)?, &id) {
            let aside = folder.with_file_name(".bare");
            let bare = aside.join(&version);
            let done = super::manifest::bare(folder, &bare, &version)
                .and_then(|()| loaded(control, &bare));
            let _ = std::fs::remove_dir_all(aside);
            done?;
        }
    }
    loaded(control, folder)?;
    met(data, &id);
    Ok(())
}
fn remembered(profile: &Path, id: &str) -> Option<String> {
    let recorded = recorded_in([profile.to_owned(), profile.join("Default")])?;
    let folder = recorded.into_iter().filter(|one| one.id == id).find_map(|one| one.held)?;
    let version = folder.file_name()?.to_string_lossy().to_string();
    super::library::plain_version(&version).then_some(version)
}
fn said_by_load(said: Option<&Value>) -> Result<(), String> {
    let why = match said {
        None => "Chromium did not answer",
        Some(said) => match said["refused"].as_str().or(said["unavailable"].as_str()) {
            None => return Ok(()),
            Some(why) => why,
        },
    };
    Err(format!("Extensions.loadUnpacked: {why}"))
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
    UNREACHABLE.load(Ordering::SeqCst)
}
fn hidden(app: &AppHandle, label: &str, address: &str, data: &WebData) -> Option<Webview> {
    let window = app.get_window("main")?;
    let address: tauri::Url = address.parse().ok()?;
    let only = address.clone();
    let builder = WebviewBuilder::new(label, WebviewUrl::External(address))
        .focused(false)
        .on_navigation(move |to| *to == only)
        .disable_drag_drop_handler();
    let builder = orden_web::engine::own_page_in(builder, app, data).ok()?;
    let (made, waiting) = std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        orden_web::engine::once_built(move || {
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
        });
    })
    .ok()?;
    waiting.recv_timeout(PATIENCE).ok().flatten()
}
fn asked(page: &Page, expression: &str) -> Option<Value> {
    told(page, &only_at(&page.origin, expression), PATIENCE)
}
fn only_at(origin: &str, expression: &str) -> String {
    let origin = json!(origin);
    format!("(() => {{ if (location.origin !== {origin}) throw new Error('elsewhere'); return ({expression}) }})()")
}
fn told(page: &Page, expression: &str, patience: Duration) -> Option<Value> {
    let view = match &page.shown {
        Shown::View(view) => view,
        Shown::Window(ask) => return ask(expression, patience),
    };
    let said = devtools::call(
        view,
        None,
        "Runtime.evaluate",
        &json!({ "expression": expression, "awaitPromise": true, "returnByValue": true }),
        patience,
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
            let label = format!("{CONTROL}-{which}");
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
            let _page = Borrowed::new(format!("{LEAVING}-t3"), Page("t3".to_owned()), closed);
            panic!("a use that breaks")
        })
        .is_err());
        assert!(own_pages_open().iter().all(|one| !one.contains("-t")));
        assert_eq!(CLOSED.with(|all| all.borrow().clone()), ["t1", "t2", "t3"]);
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
                Step::Turn(id("e"), true),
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
        let mut still = held(&recorded(engine.path()).expect("every web data read"));
        still.sort();
        assert_eq!(still, [PathBuf::from("/kept/a/0.9"), PathBuf::from("/kept/a/1.0")]);
        std::fs::write(engine.path().join("app").join("Preferences"), "{\"extensions\": {")
            .expect("half written");
        assert!(recorded(engine.path()).is_none());
    }
    #[test]
    fn an_extension_is_taken_out_of_a_web_data_only_when_a_library_that_can_be_read_leaves_it_out()
    {
        let root = tempfile::tempdir().expect("a home");
        let root = root.path();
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
        for damaged in [true, false] {
            if damaged {
                std::fs::write(&library, "[{").expect("cut short");
            } else {
                std::fs::remove_file(&library).expect("gone");
            }
            let wanted = wanted().expect("made again");
            assert!(super::super::library::made_again());
            assert_eq!(steps(&both, &wanted, root, false), []);
        }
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
        assert_eq!(on, ["a", "c", "f"].map(|one| one.repeat(32)));
    }
    #[test]
    fn a_page_waits_only_where_the_web_data_does_not_already_keep_what_is_wanted() {
        let home = tempfile::tempdir().expect("a home");
        let library = folder(&home.path().join("extensions"));
        let profile = folder(&home.path().join("profile"));
        let (one, other) = ("a".repeat(32), "b".repeat(32));
        let at = |id: &str, version: &str| folder(&library.join(id).join(version));
        let wants = |on: bool| Wanted { id: one.clone(), folder: Some(at(&one, "1.0")), on };
        let there = |wanted: &[Wanted]| already_there(&profile, wanted, &library, true);
        assert!(there(&[]));
        assert!(!there(&[wants(true)]));
        assert!(there(&[wants(false)]));
        let keeps = |settings: Value| {
            let prefs = json!({ "extensions": { "settings": settings } }).to_string();
            std::fs::write(profile.join("Preferences"), prefs).expect("preferences");
        };
        let kept = |version: &str, location: u64, reasons: Value| {
            json!({
                "path": at(&one, version).to_string_lossy(),
                "location": location,
                "disable_reasons": reasons,
            })
        };
        keeps(json!({ one.clone(): kept("1.0", 4, json!([])) }));
        assert!(there(&[wants(true)]));
        assert!(!there(&[wants(false)]));
        assert!(!there(&[]));
        for other_way in [
            kept("0.9", 4, json!([])),
            kept("1.0", 4, json!([1])),
            kept("1.0", FROM_THE_COMMAND_LINE, json!([])),
        ] {
            keeps(json!({ one.clone(): other_way }));
            assert!(!there(&[wants(true)]));
        }
        assert_eq!(remembered(&profile, &one), None);
        keeps(json!({ one.clone(): kept("0.9", 4, json!([1])) }));
        assert_eq!(remembered(&profile, &one), Some("0.9".to_owned()));
        assert_eq!(remembered(&profile, &other), None);
        keeps(json!({ other: { "path": "/somewhere/else", "location": 4 } }));
        assert!(there(&[]));
        std::fs::write(profile.join("Preferences"), "{").expect("cut short");
        assert!(!there(&[wants(true)]));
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
    fn a_load_picks_its_folder_for_its_own_page_and_forgets_it_after() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let loading = code.split("fn loaded(").nth(1).unwrap_or_default();
        let loading = loading.split("\n}\n").next().unwrap_or_default();
        let (asks, loads, forgets) = (
            loading.find("pick_folder(label, Some(folder))").unwrap_or(usize::MAX),
            loading.find("asked(page, LOAD)").unwrap_or(usize::MAX),
            loading.find("pick_folder(label, None)").unwrap_or(usize::MAX),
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
    fn a_load_that_did_not_happen_says_why_in_chromium_s_words() {
        assert_eq!(said_by_load(Some(&json!({}))), Ok(()));
        let why = |said: Option<Value>| said_by_load(said.as_ref()).expect_err("not loaded");
        for field in ["refused", "unavailable"] {
            assert!(LOAD.contains(&format!("{field}:")), "{LOAD}");
            assert_eq!(why(Some(json!({ field: "no" }))), "Extensions.loadUnpacked: no");
        }
        assert_eq!(why(None), "Extensions.loadUnpacked: Chromium did not answer");
    }
    #[test]
    fn every_change_asks_each_web_data_through_a_page_opened_in_it() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        for (name, asks) in [
            ("pub fn aligned(", "controlled(app, data,"),
            ("pub fn remove(", "controlled(app, data,"),
        ] {
            let body = code.split(name).nth(1).unwrap_or_default();
            let body = body.split("\n}\n").next().unwrap_or_default();
            assert!(body.contains(asks), "{name}: {body}");
        }
        assert!(code.contains("own_page_in(builder, app, data)"));
    }
    #[test]
    fn a_page_that_is_not_where_orden_opened_it_answers_nothing_and_blocks_nothing() {
        assert_eq!(origin_of("chrome://extensions/"), "chrome://extensions");
        let own = format!("chrome-extension://{}", "a".repeat(32));
        assert_eq!(origin_of(&format!("{own}/manifest.json")), own);
        let asks = only_at("chrome://extensions", LIST);
        let elsewhere = "if (location.origin !== \"chrome://extensions\") throw";
        assert!(asks.find(elsewhere) < asks.find(LIST), "{asks}");
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert_eq!(code.matches("told(").count(), 3);
        assert_eq!(code.matches("UNREACHABLE.store(true").count(), 1);
        assert!(REFUSED_OR_AT.starts_with("location.protocol === 'chrome-error:' ||"));
        assert!(code.contains(".on_navigation(move |to| *to == only)"));
    }
    #[test]
    fn every_page_orden_opens_for_itself_is_borrowed_and_so_closed() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let borrowing = code.split("\nfn borrowed(").nth(1).unwrap_or_default();
        let borrowing = borrowing.split("\n}\n").next().unwrap_or_default();
        for opens in ["hidden(app, ", "chrome_page(&"] {
            let all = code.matches(opens).count();
            assert!(all > 0 && borrowing.matches(opens).count() == all, "{opens} elsewhere");
        }
        assert!(borrowing.contains("closed(&beside)"), "{borrowing}");
        assert!(borrowing.ends_with("Some(Borrowed::new(label, page, shut))"), "{borrowing}");
        assert!(!code.contains("get_webview("), "a page kept around to be found again");
    }
}
