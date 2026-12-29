use orden_base::Held as _;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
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
static USING: orden_base::Slow<()> = orden_base::Slow::new(());
pub const VIEWS_ARE_ALLOY: bool = cfg!(target_os = "macos");
enum Shown {
    View(Webview),
    Window(ChromePage),
}
struct Page {
    label: String,
    origin: String,
    shown: Shown,
}
impl Drop for Page {
    fn drop(&mut self) {
        if let Shown::View(view) = &self.shown {
            closed(view);
        }
    }
}
pub fn closed(view: &Webview) {
    let _ = view.close();
    devtools::let_go_of(view.label());
}
fn borrowed(app: &AppHandle, name: &str, address: &str, data: &WebData) -> Option<Page> {
    let label = orden_web::web_tabs::own_page(name);
    let shown = if VIEWS_ARE_ALLOY {
        let beside = hidden(app, &label, "about:blank", data)?;
        let window = chrome_page(&beside, &label, address, PATIENCE);
        closed(&beside);
        Shown::Window(window?)
    } else {
        Shown::View(hidden(app, &label, address, data)?)
    };
    Some(Page { label, origin: origin_of(address), shown })
}
pub fn origin_of(address: &str) -> String {
    address.split('/').take(3).collect::<Vec<_>>().join("/")
}
const UNREACHED: &str = "the engine's extensions could not be reached";
fn is_gone(page: &Page, id: &str) -> Option<bool> {
    let asking = format!("chrome.management.get({}).then(() => false, () => true)", json!(id));
    asked(page, &asking)?.as_bool()
}
fn goes(page: &Page, id: &str) -> Option<bool> {
    looked(50, || Some(is_gone(page, id)).filter(|gone| *gone != Some(false)))
        .unwrap_or(Some(false))
}
fn looked<T>(times: u32, mut look: impl FnMut() -> Option<T>) -> Option<T> {
    (0..times).find_map(|_| {
        look().or_else(|| {
            std::thread::sleep(LOOK_EVERY);
            None
        })
    })
}
pub fn installed(app: &AppHandle) -> Vec<(Kept, PathBuf)> {
    let data = &WebData::GLOBAL;
    let all = controlled(app, data, |page| held_in(data, page));
    let (Some(all), Ok(root)) = (all, orden_web::engine::root(app)) else {
        static SAID: std::sync::Once = std::sync::Once::new();
        let said = "extensions: Chromium's extensions page cannot be opened here, so only Orden's own extensions are listed";
        SAID.call_once(|| orden_base::logs::say(app, "warn", said));
        return Vec::new();
    };
    entries(all, &root.join("Default").join("Extensions"))
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
struct Held {
    id: String,
    version: String,
    enabled: bool,
    edge: bool,
    path: Option<PathBuf>,
}
fn entries(all: Vec<Held>, profile: &Path) -> Vec<(Kept, PathBuf)> {
    let entry = |Held { id, version, enabled, edge, path }| {
        let folder = match path {
            Some(path) => Some(path).filter(|folder| folder.is_dir()),
            None => unpacked(&profile.join(&id), &version),
        }?;
        let store = if edge { Store::Edge } else { Store::Chrome };
        Some((Kept { id, store, version, enabled, pinned: true, addon: None }, folder))
    };
    all.into_iter().filter(|one| !super::own::is(&one.id)).filter_map(entry).collect()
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
        Some(false) => Err(UNCHANGED.to_owned()),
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
pub type Left = Vec<(Step, String)>;
const UNCHANGED: &str = "the engine did not change it";
fn refused(left: Vec<Step>, tried: &[(Step, Result<(), String>)]) -> Left {
    let with_why = |step| {
        let said = tried.iter().find(|(one, _)| *one == step);
        let said = said.and_then(|(_, done)| done.clone().err());
        (step, said.unwrap_or_else(|| UNCHANGED.to_owned()))
    };
    left.into_iter().map(with_why).collect()
}
fn steps(all: &[Held], wanted: &[Wanted], library: &Path, removes: bool) -> Vec<Step> {
    let mut steps = Vec::new();
    for one in wanted {
        let there = all.iter().find(|held| held.id == one.id);
        let elsewhere = |folder: &PathBuf| {
            there.is_none_or(|held| held.path.as_ref().is_some_and(|at| plain(at) != plain(folder)))
        };
        let load = one.folder.as_ref().filter(|folder| one.on && elsewhere(folder));
        steps.extend(load.cloned().map(Step::Load));
        if (load.is_some() || there.is_some()) && there.is_none_or(|held| held.enabled != one.on) {
            steps.push(Step::Turn(one.id.clone(), one.on));
        }
    }
    if removes {
        let inside = format!("{}\u{0}", plain(library));
        let ours = |held: &&Held| {
            held.path.as_ref().is_some_and(|at| plain(at).starts_with(&inside))
                && !wanted.iter().any(|one| one.id == held.id)
        };
        steps.extend(all.iter().filter(ours).map(|held| Step::Remove(held.id.clone())));
    }
    steps
}
pub fn aligned(
    app: &AppHandle,
    data: &WebData,
    library: &Path,
    removes: bool,
    wanted: &[Wanted],
) -> Result<Left, String> {
    let place = data.store().unwrap_or("the global web data");
    let say = |level: &str, said: String| {
        orden_base::logs::say(app, level, &format!("extensions: {place} {said}"));
    };
    let left = controlled(app, data, |page| {
        let developer = asked(page, DEVELOPER).is_some();
        let all = held_in(data, page)?;
        say("info", format!("holds {all:?}, developer mode kept on: {developer}"));
        let mut tried = Vec::new();
        for step in steps(&all, wanted, library, removes) {
            let result = match &step {
                Step::Load(folder) => handed(app, data, page, folder),
                Step::Turn(id, on) => set(page, id, *on),
                Step::Remove(id) => removed(app, data, page, id),
            };
            say(if result.is_ok() { "info" } else { "warn" }, format!("{step:?}: {result:?}"));
            tried.push((step, result));
        }
        let now =
            held_in(data, page).or_else(|| reached(app, data, |fresh| held_in(data, fresh)))?;
        Some(refused(steps(&now, wanted, library, removes), &tried))
    });
    say("info", left.as_ref().map_or("was not reached".into(), |left| format!("lacks {left:?}")));
    left.ok_or_else(|| UNREACHED.to_owned())
}
pub fn recorded(engine: &Path) -> Option<Vec<PathBuf>> {
    let profiles = std::fs::read_dir(engine).ok()?.flatten().map(|entry| entry.path());
    Some(recorded_in(profiles)?.into_iter().filter_map(|one| one.path).collect())
}
fn recorded_in(profiles: impl IntoIterator<Item = PathBuf>) -> Option<Vec<Held>> {
    let mut recorded = Vec::new();
    for file in profiles
        .into_iter()
        .flat_map(|profile| [profile.clone(), profile.join("Default")])
        .flat_map(|profile| ["Preferences", "Secure Preferences"].map(|name| profile.join(name)))
        .filter(|file| file.is_file())
    {
        let prefs: Value = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
        let all = prefs["extensions"]["settings"].as_object().into_iter().flatten();
        recorded.extend(all.map(|(id, one)| {
            let path = one["path"].as_str().filter(|_| one["location"] != FROM_THE_COMMAND_LINE);
            let (id, path) = (id.clone(), path.map(PathBuf::from));
            Held { id, enabled: turned_on(one), path, ..Held::default() }
        }));
    }
    Some(recorded)
}
pub fn already_there(profile: &Path, wanted: &[Wanted], library: &Path, removes: bool) -> bool {
    recorded_in([profile.to_owned()]).is_some_and(|mut held| {
        held.retain(|one| one.path.as_ref().is_some_and(|path| path.is_dir()));
        steps(&held, wanted, library, removes).is_empty()
    })
}
fn turned_on(one: &Value) -> bool {
    let reasons = &one["disable_reasons"];
    let none = reasons.is_null() || *reasons == 0 || reasons.as_array().is_some_and(Vec::is_empty);
    none && one["state"] != 0
}
const FROM_THE_COMMAND_LINE: u64 = 8;
pub fn remove(app: &AppHandle, data: &WebData, id: &str) -> Result<(), String> {
    if !super::link::is_id(id) {
        return Err("that is not an extension".to_string());
    }
    controlled(app, data, |page| {
        Some(if is_gone(page, id)? { Ok(()) } else { removed(app, data, page, id) })
    })
    .unwrap_or_else(|| Err(UNREACHED.to_owned()))
}
fn removed(app: &AppHandle, data: &WebData, page: &Page, id: &str) -> Result<(), String> {
    let _ = set(page, id, true);
    if let Some(own) =
        borrowed(app, LEAVING, &format!("chrome-extension://{id}/manifest.json"), data)
    {
        looked(50, || {
            let ready = asked(&own, "typeof chrome.management?.uninstallSelf === 'function'");
            (ready == Some(Value::Bool(true)))
                .then(|| asked(&own, "(chrome.management.uninstallSelf(), true)"))
        });
    }
    match goes(page, id).or_else(|| reached(app, data, |fresh| goes(fresh, id))) {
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
    with: impl FnOnce(&Page) -> Option<T>,
) -> Option<T> {
    let _using = USING.slowly();
    reached(app, data, with)
}
fn reached<T>(app: &AppHandle, data: &WebData, with: impl FnOnce(&Page) -> Option<T>) -> Option<T> {
    for looks in LOOKS_AT_EACH_PAGE {
        let page = borrowed(app, CONTROL, "chrome://extensions/", data)?;
        let there = looked(looks, || match told(&page, REFUSED_OR_AT, LOOK_PATIENCE)? {
            Value::Bool(true) => Some(false),
            at => (at == page.origin).then_some(true),
        });
        if let Some(there) = there {
            return there.then(|| with(&page)).flatten();
        }
    }
    None
}
const DEVELOPER: &str =
    "chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }).then(() => true)";
const LOAD: &str = "chrome.developerPrivate.loadUnpacked({ failQuietly: true, populateError: true }).then((failed) => (failed ? { refused: failed.error || 'it was refused' } : {}), (error) => ({ unavailable: String((error && error.message) || error) }))";
fn loaded(page: &Page, folder: &Path) -> Result<(), String> {
    if asked(page, DEVELOPER).is_none() {
        return Err("Extensions.loadUnpacked: developer mode could not be turned on".to_owned());
    }
    orden_web::engine::pick_folder(&page.label, Some(folder))?;
    let said = asked(page, LOAD);
    let _ = orden_web::engine::pick_folder(&page.label, None);
    said_by_load(said.as_ref())
}
static MET: Mutex<BTreeSet<(WebData, String)>> = Mutex::new(BTreeSet::new());
fn held_in(data: &WebData, page: &Page) -> Option<Vec<Held>> {
    let all: Vec<Held> = serde_json::from_value(asked(page, LIST)?).ok()?;
    MET.held().extend(all.iter().map(|one| (data.clone(), one.id.clone())));
    Some(all)
}
fn handed(app: &AppHandle, data: &WebData, page: &Page, folder: &Path) -> Result<(), String> {
    let id = super::manifest::id(folder).unwrap_or_default();
    if !MET.held().contains(&(data.clone(), id.clone())) {
        if let Some(version) = remembered(&orden_web::engine::profile(app, data)?, &id) {
            let aside = folder.with_file_name(".bare");
            let bare = aside.join(&version);
            let done =
                super::manifest::bare(folder, &bare, &version).and_then(|()| loaded(page, &bare));
            let _ = orden_base::carry::delete(aside);
            done?;
        }
    }
    loaded(page, folder)
}
fn remembered(profile: &Path, id: &str) -> Option<String> {
    let recorded = recorded_in([profile.to_owned()])?;
    let folder = recorded.into_iter().filter(|one| one.id == id).find_map(|one| one.path)?;
    let version = folder.file_name()?.to_string_lossy().to_string();
    super::library::plain_version(&version).then_some(version)
}
fn said_by_load(said: Option<&Value>) -> Result<(), String> {
    let why = said.map_or(Some("Chromium did not answer"), |said| {
        said["refused"].as_str().or(said["unavailable"].as_str())
    });
    why.map_or(Ok(()), |why| Err(format!("Extensions.loadUnpacked: {why}")))
}
pub fn hidden(app: &AppHandle, label: &str, address: &str, data: &WebData) -> Option<Webview> {
    let window = app.get_window("main")?;
    let address: tauri::Url = address.parse().ok()?;
    let only = address.clone();
    let builder = WebviewBuilder::new(label, WebviewUrl::External(address))
        .on_navigation(move |to| *to == only)
        .disable_drag_drop_handler();
    let builder = orden_web::engine::own_page_within(PATIENCE, builder, app, data).ok()?;
    let (made, waiting) = std::sync::mpsc::sync_channel(1);
    app.run_on_main_thread(move || {
        let built = orden_web::engine::add_child(
            &window,
            builder,
            LogicalPosition::new(-10_000.0, -10_000.0),
            LogicalSize::new(400.0, 300.0),
        );
        let _ = made.try_send(built.ok());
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
    match &page.shown {
        Shown::View(view) => evaluated(view, expression, patience),
        Shown::Window(ask) => ask(expression, patience),
    }
}
pub fn evaluated(view: &Webview, expression: &str, patience: Duration) -> Option<Value> {
    let asking = json!({ "expression": expression, "awaitPromise": true, "returnByValue": true });
    let said = devtools::call(view, None, "Runtime.evaluate", &asking, patience).ok()?;
    said["result"].get("value").filter(|_| said.get("exceptionDetails").is_none()).cloned()
}
#[cfg(test)]
mod tests {
    use super::*;

    fn folder(at: &Path) -> PathBuf {
        std::fs::create_dir_all(at).expect("a folder");
        at.to_path_buf()
    }
    fn listed(said: Value) -> Vec<Held> {
        serde_json::from_value(said).expect("Chromium's own list")
    }
    #[test]
    fn one_from_a_store_is_read_where_chromium_unpacked_it() {
        let profile = tempfile::tempdir().expect("a profile");
        let id = "eimadpbcbfnmbkopoojfekhnkhdbieeh";
        folder(&profile.path().join(id).join("4.9.0_0"));
        let newest = folder(&profile.path().join(id).join("4.9.0_1"));
        let all = listed(json!([
            { "id": id, "version": "4.9.0", "enabled": true, "edge": false, "path": null },
        ]));
        let found = entries(all, profile.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].1, newest);
        assert_eq!(found[0].0.store, Store::Chrome);
    }
    #[test]
    fn one_loaded_unpacked_is_read_where_it_was_loaded_from() {
        let profile = tempfile::tempdir().expect("a profile");
        let loaded = tempfile::tempdir().expect("a folder of its own");
        let id = "ddkjiahejlhfcafbddmgiahcphecmpfh";
        let all = listed(json!([{
            "id": id,
            "version": "2026.1",
            "enabled": false,
            "edge": true,
            "path": loaded.path().to_string_lossy(),
        }]));
        let found = entries(all, profile.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].1, loaded.path());
        assert!(!found[0].0.enabled);
        assert_eq!(found[0].0.store, Store::Edge);
    }
    #[test]
    #[cfg(not(target_os = "macos"))]
    fn the_one_orden_brings_is_never_listed() {
        let root = tempfile::tempdir().expect("a folder");
        super::super::own::written(root.path()).expect("written");
        let own = super::super::own::wanted(root.path()).expect("brought");
        let said =
            |id: &str| json!([{ "id": id, "version": "1.0", "enabled": true, "path": own.folder }]);
        assert_eq!(entries(listed(said(&"a".repeat(32))), root.path()).len(), 1);
        assert!(entries(listed(said(&own.id)), root.path()).is_empty());
    }
    #[test]
    fn one_whose_files_are_nowhere_is_left_out() {
        let profile = tempfile::tempdir().expect("a profile");
        let all = listed(json!([
            { "id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "version": "1", "enabled": true, "path": null },
            { "id": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "version": "1", "enabled": true, "path": r"C:\nowhere\at\all" },
        ]));
        assert!(entries(all, profile.path()).is_empty());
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
            let path = folder.map(Path::to_path_buf);
            Held { id: id(letter), enabled, path, ..Held::default() }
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
    fn an_extension_has_no_problem_only_where_chromium_s_own_list_has_it_as_wanted() {
        let home = tempfile::tempdir().expect("a home");
        let (older, newer) = (folder(&home.path().join("1.0")), folder(&home.path().join("1.1")));
        let id = "a".repeat(32);
        let holds = |at: &Path, on: bool| {
            listed(json!([{ "id": id, "enabled": on, "path": at.to_string_lossy() }]))
        };
        let problem = |now: &[Held], on: bool, said: Result<(), &str>| {
            let wanted = [Wanted { id: id.clone(), folder: Some(newer.clone()), on }];
            let tried = [Step::Load(newer.clone()), Step::Turn(id.clone(), on)]
                .map(|step| (step, said.map_err(str::to_owned)));
            let left = refused(steps(now, &wanted, home.path(), true), &tried);
            super::super::trouble(&left, &wanted[0])
        };
        let told = |why: &str| Some(why.to_owned());
        assert_eq!(problem(&holds(&newer, true), true, Err("no answer")), None);
        assert_eq!(problem(&holds(&newer, false), true, Ok(())), told(UNCHANGED));
        assert_eq!(problem(&holds(&newer, true), false, Err("no")), told("no"));
        for now in [holds(&older, true), Vec::new()] {
            assert_eq!(problem(&now, true, Err("no")), told("Chromium did not load it: no"));
        }
    }
    #[test]
    fn the_folders_every_web_data_still_loads_from_are_read_from_its_preferences() {
        let engine = tempfile::tempdir().expect("an engine folder");
        let write = |at: PathBuf, path: &str, location: u64| {
            std::fs::create_dir_all(at.parent().expect("a profile")).expect("a profile");
            let mut settings = serde_json::Map::new();
            settings.insert("a".repeat(32), json!({ "path": path, "location": location }));
            let prefs = json!({ "extensions": { "settings": settings } });
            orden_base::paths::put(at, prefs.to_string()).expect("preferences");
        };
        write(engine.path().join("Default").join("Preferences"), "/kept/a/1.0", 4);
        write(engine.path().join("store-note_x").join("Secure Preferences"), "/kept/a/0.9", 4);
        write(engine.path().join("app").join("Preferences"), "/kept/a/0.8", 8);
        orden_base::paths::put(engine.path().join("Local State"), "{}").expect("a file");
        let mut still = recorded(engine.path()).expect("every web data read");
        still.sort();
        assert_eq!(still, [PathBuf::from("/kept/a/0.9"), PathBuf::from("/kept/a/1.0")]);
        orden_base::paths::put(engine.path().join("app").join("Preferences"), "{\"extensions\": {")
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
        orden_base::paths::put(
            at.join("manifest.json"),
            r#"{"manifest_version": 3, "name": "x", "version": "1.0"}"#,
        )
        .expect("a manifest");
        let held = listed(json!([{ "id": id, "enabled": true, "path": at.to_string_lossy() }]));
        let entry = |version: &str| {
            format!(
                r#"[{{"id":"{id}","store":"chrome","version":"{version}","enabled":true,"pinned":true}}]"#
            )
        };
        let library = root.join("library.json");
        let wanted = || super::super::wanted(root);
        orden_base::paths::put(&library, entry("1.0")).expect("a library");
        assert_eq!(steps(&held, &wanted().expect("read"), root, true), []);
        let bare = folder(&root.join("b".repeat(32)).join("1.0"));
        let other = Held { id: "b".repeat(32), path: Some(bare), ..held[0].clone() };
        let both = [held[0].clone(), other];
        orden_base::paths::put(&library, entry("1.0-beta")).expect("an entry it cannot take");
        assert!(wanted().is_err());
        for damaged in [true, false] {
            if damaged {
                orden_base::paths::put(&library, "[{").expect("cut short");
            } else {
                orden_base::kept::delete_own_file(&library).expect("gone");
            }
            let wanted = wanted().expect("made again");
            assert!(super::super::library::made_again());
            assert_eq!(steps(&both, &wanted, root, false), []);
        }
        orden_base::paths::put(&library, "[]").expect("removed by the person");
        assert_eq!(steps(&held, &wanted().expect("read"), root, true), [Step::Remove(id)]);
    }
    #[test]
    fn whether_a_web_data_keeps_an_extension_on_is_read_from_its_preferences() {
        let profile = tempfile::tempdir().expect("a profile");
        let settings = json!({
            "a".repeat(32): { "path": "/kept/a/1.0", "location": 4, "disable_reasons": [] },
            "b".repeat(32): { "path": "/kept/b/1.0", "location": 4, "disable_reasons": [1] },
            "c".repeat(32): { "path": "/kept/c/1.0", "location": 8, "disable_reasons": 0 },
            "d".repeat(32): { "path": "/kept/d/1.0", "location": 4, "disable_reasons": 1 },
            "e".repeat(32): { "path": "/kept/e/1.0", "location": 4, "state": 0 },
            "f".repeat(32): { "path": "/kept/f/1.0", "location": 4, "state": 1 },
        });
        let prefs = json!({ "extensions": { "settings": settings } }).to_string();
        orden_base::paths::put(profile.path().join("Preferences"), prefs).expect("preferences");
        let mut on: Vec<String> = recorded_in([profile.path().to_owned()])
            .expect("read")
            .into_iter()
            .filter(|one| one.enabled)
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
            orden_base::paths::put(profile.join("Preferences"), prefs).expect("preferences");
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
        orden_base::paths::put(profile.join("Preferences"), "{").expect("cut short");
        assert!(!there(&[wants(true)]));
    }
    #[test]
    fn developer_mode_is_turned_on_before_a_web_data_is_compared_so_what_it_keeps_stays_on() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let body = code.split("pub fn aligned(").nth(1).unwrap_or_default();
        let body = body.split("\n}\n").next().unwrap_or_default();
        let developer = body.find("asked(page, DEVELOPER)").expect("developer mode asked");
        let listed = body.find("held_in(data, page)").expect("what the web data holds");
        assert!(developer < listed, "{body}");
    }
    #[test]
    fn a_load_picks_its_folder_for_its_own_page_and_forgets_it_after() {
        let source = include_str!("chromium.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        let loading = code.split("fn loaded(").nth(1).unwrap_or_default();
        let loading = loading.split("\n}\n").next().unwrap_or_default();
        let (asks, loads, forgets) = (
            loading.find("pick_folder(&page.label, Some(folder))").unwrap_or(usize::MAX),
            loading.find("asked(page, LOAD)").unwrap_or(usize::MAX),
            loading.find("pick_folder(&page.label, None)").unwrap_or(usize::MAX),
        );
        assert!(asks < loads && loads < forgets && forgets < usize::MAX, "{loading}");
        assert!(!code.contains("set_focus"));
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
        assert!(code.contains("own_page_within(PATIENCE, builder, app, data)"));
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
        assert!(borrowing.ends_with("Some(Page { label, origin: origin_of(address), shown })"));
        let dropped = code.split("\nimpl Drop for Page {").nth(1).unwrap_or_default();
        assert!(dropped.split("\n}\n").next().is_some_and(|one| one.contains("closed(view)")));
        assert!(!code.contains("get_webview("), "a page kept around to be found again");
    }
}
