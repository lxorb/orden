pub(crate) mod identity;
mod known;
mod walk;
mod watching;

pub(crate) use walk::ignored;
pub use walk::{mark_of, says_gone, space_files, Found, SpaceFiles};

use orden_base::lane::off_the_runtime;
use orden_base::trees::{trees_of, Trees};
use orden_base::Held as _;
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::aside::restored_in;
use crate::tree::MAX_ENTRIES;
use known::Seen;
use orden_base::paths::{a_space, cannot, folded, in_spaces, openable, same_path, spaces_dir};
use orden_base::pours;
use walk::Walked;
use watching::{armed, Heard, Root, Said, Watch, MOST_CHANGES};

#[derive(Default)]
pub struct Watching(Mutex<Option<Watch>>);
impl Watching {
    fn lock(&self) -> MutexGuard<'_, Option<Watch>> {
        self.0.held()
    }
}
#[derive(Default)]
pub struct Working(Mutex<HashMap<PathBuf, Watch>>);
impl Working {
    fn lock(&self) -> MutexGuard<'_, HashMap<PathBuf, Watch>> {
        self.0.held()
    }
}
pub(crate) const KEPT: &str = ".orden";
const WORKING: &str = ".work";
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Listed {
    path: String,
    dir: bool,
    size: u64,
    mtime: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    mark: Option<String>,
    id: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    unlisted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    drive: Option<String>,
}
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Change {
    Created(Listed),
    Modified(Listed),
    Removed {
        path: String,
        dir: bool,
        id: Option<String>,
    },
    Renamed {
        from: String,
        #[serde(flatten)]
        to: Listed,
    },
}
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct News {
    root: String,
    changes: Vec<Change>,
    scan: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    back: bool,
    gone: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    unwatched: Option<watching::Unwatched>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Listing {
    listed: Vec<Listed>,
    done: bool,
}
fn listed(root: &Path, one: Found) -> Listed {
    Listed {
        path: spelled(root, &one.rel),
        dir: one.dir,
        size: one.size,
        mtime: one.mtime,
        mark: one.mark,
        id: one.id,
        unlisted: one.unlisted,
        drive: one.drive,
    }
}
fn walked(root: &Path, one: Walked) -> Option<Listed> {
    match one {
        Walked::Entry(one) => Some(listed(root, one)),
        Walked::Unread(rel) => Some(Listed {
            path: spelled(root, &rel),
            dir: false,
            size: 0,
            mtime: 0,
            mark: None,
            id: None,
            unlisted: true,
            drive: None,
        }),
        Walked::Link(_) => None,
    }
}
fn spelled(root: &Path, rel: &Path) -> String {
    root.join(rel).to_string_lossy().into_owned()
}
fn change(root: &Path, seen: Seen) -> Change {
    match seen {
        Seen::Created(one) => Change::Created(listed(root, one)),
        Seen::Modified(one) => Change::Modified(listed(root, one)),
        Seen::Removed { rel, dir, id } => Change::Removed { path: spelled(root, &rel), dir, id },
        Seen::Renamed { from, to } => {
            Change::Renamed { from: spelled(root, &from), to: listed(root, to) }
        }
    }
}
fn news(roots: &[Root], heard: Heard) -> News {
    let root = &roots[heard.root].given;
    News {
        root: root.to_string_lossy().into_owned(),
        changes: heard.seen.into_iter().map(|one| change(root, one)).collect(),
        scan: matches!(heard.said, Said::Scan | Said::Back),
        back: heard.said == Said::Back,
        gone: heard.said == Said::Gone,
        unwatched: heard.unwatched,
    }
}
fn judged_root(app: &AppHandle, root: &str) -> Result<Root, String> {
    rooted(a_space(app, root)?, root)
}
fn working_copy(spaces: &Path, path: &str) -> Result<PathBuf, String> {
    let target = folded(Path::new(path));
    let home = spaces.join(KEPT).join(WORKING);
    let directly_inside = target.parent().is_some_and(|parent| same_path(&home, parent));
    let hidden =
        target.file_name().and_then(OsStr::to_str).is_none_or(|name| name.starts_with('.'));
    if !directly_inside || hidden {
        return Err(format!("{path} is not a space's working folder"));
    }
    Ok(target)
}
fn judged_working(app: &AppHandle, root: &str) -> Result<Root, String> {
    rooted(working_copy(&spaces_dir(app)?, root)?, root)
}
fn rooted(given: PathBuf, root: &str) -> Result<Root, String> {
    let real = std::fs::canonicalize(&given).map_err(|error| cannot("watch", &given, &error))?;
    if !walk::folder_there(&real) {
        return Err(format!("{root} is not a folder"));
    }
    Ok(Root { given, real })
}
#[tauri::command(async)]
pub fn space_watch(app: AppHandle, roots: Vec<String>, news: Channel<News>) -> Result<(), String> {
    let judged = roots
        .iter()
        .map(|root| a_space(&app, root).map(Root::waiting))
        .collect::<Result<Vec<_>, _>>()?;
    let watching = app.state::<Watching>();
    let mut running = watching.lock();
    if judged.is_empty() {
        *running = None;
        return Ok(());
    }
    let spelled = judged.clone();
    let made = armed(judged)?
        .replacing(&mut running)
        .start(Box::new(move |heard| news.send(self::news(&spelled, heard)).is_ok()))?;
    *running = Some(made);
    Ok(())
}
#[tauri::command(async)]
pub fn space_unwatch(app: AppHandle) {
    *app.state::<Watching>().lock() = None;
}
#[tauri::command]
pub async fn space_scan(
    app: AppHandle,
    root: String,
    listing: Channel<Listing>,
) -> Result<(), String> {
    let trees = trees_of(&app, &[&root]);
    put_back_and_scanned(move || judged_root(&app, &root), trees, listing).await
}
#[tauri::command(async)]
pub fn working_watch(app: AppHandle, root: String, news: Channel<News>) -> Result<(), String> {
    let judged = Root::waiting(working_copy(&spaces_dir(&app)?, &root)?);
    let key = judged.given.clone();
    let spelled = vec![judged.clone()];
    let ready = armed(vec![judged])?;
    let working = app.state::<Working>();
    let mut running = working.lock();
    ready.start_in(
        &mut running,
        key,
        Box::new(move |heard| news.send(self::news(&spelled, heard)).is_ok()),
    )
}
#[tauri::command(async)]
pub fn working_unwatch(app: AppHandle, root: String) -> Result<(), String> {
    let given = working_copy(&spaces_dir(&app)?, &root)?;
    let old = app.state::<Working>().lock().remove(&given);
    drop(old);
    Ok(())
}
#[tauri::command]
pub async fn working_scan(
    app: AppHandle,
    root: String,
    listing: Channel<Listing>,
) -> Result<(), String> {
    let trees = trees_of(&app, &[&root]);
    put_back_and_scanned(move || judged_working(&app, &root), trees, listing).await
}
async fn put_back_and_scanned(
    judged: impl FnOnce() -> Result<Root, String> + Send + 'static,
    trees: Trees,
    listing: Channel<Listing>,
) -> Result<(), String> {
    let root = off_the_runtime(judged).await?;
    let given = root.given.clone();
    let left = off_the_runtime(move || pours::left_in(&given)).await;
    if !left.is_empty() {
        let finished = move || {
            pours::finish(&left);
            Ok(())
        };
        trees.clone().held_off(finished).await?;
    }
    let _ = restored_in(root.real.clone(), trees).await;
    off_the_runtime(move || scanned(&root, &listing)).await
}
fn scanned(root: &Root, listing: &Channel<Listing>) -> Result<(), String> {
    let mut chunk = Vec::with_capacity(MOST_CHANGES);
    let mut left = MAX_ENTRIES;
    let mut sent = Ok(());
    walk::walk(&root.real, Path::new(""), &mut left, &mut |one| {
        chunk.extend(walked(&root.given, one));
        if chunk.len() == MOST_CHANGES && sent.is_ok() {
            let full = std::mem::replace(&mut chunk, Vec::with_capacity(MOST_CHANGES));
            sent = listing.send(Listing { listed: full, done: false });
        }
    })?;
    sent.map_err(|error| error.to_string())?;
    listing.send(Listing { listed: chunk, done: true }).map_err(|error| error.to_string())
}
#[tauri::command(async)]
pub fn root_there(app: AppHandle, path: String) -> Result<bool, String> {
    Ok(walk::folder_there(&openable(&app, &path)?))
}
#[tauri::command(async)]
pub fn root_identity(app: AppHandle, path: String) -> Result<Option<String>, String> {
    Ok(identity::root_identity(&openable(&app, &path)?))
}
#[tauri::command(async)]
pub fn file_identity(app: AppHandle, path: String) -> Result<Option<String>, String> {
    Ok(identity::identity(&in_spaces(&app, &path)?))
}
#[cfg(test)]
mod tests {
    use super::{change, working_copy, Change, Listed, KEPT, WORKING};
    use crate::space_watch::known::Seen;
    use crate::space_watch::walk::{Found, Walked};
    use serde_json::json;
    use std::path::{Path, PathBuf};

    #[test]
    fn only_a_spaces_working_folder_is_watched_as_one() {
        let spaces = Path::new("/spaces");
        let home = spaces.join(KEPT).join(WORKING);
        let notes = home.join("Notes");
        assert_eq!(
            working_copy(spaces, &notes.to_string_lossy()).expect("a working folder"),
            notes
        );
        for path in [
            spaces.join("Notes"),
            spaces.join(KEPT).join("Notes"),
            home.clone(),
            home.join(".hidden"),
            notes.join("Inner"),
            home.join("..").join("Notes"),
            PathBuf::from("/elsewhere/.orden/.work/Notes"),
        ] {
            assert!(working_copy(spaces, &path.to_string_lossy()).is_err(), "{}", path.display());
        }
    }
    #[test]
    fn an_entry_that_could_not_be_read_is_told_as_unlisted() {
        let root = Path::new("/spaces/Work");
        let told = super::walked(root, Walked::Unread("Shut".into())).expect("told");
        assert_eq!(
            serde_json::to_value(&told).expect("json"),
            json!({ "path": root.join("Shut").to_string_lossy(), "dir": false, "size": 0,
                    "mtime": 0, "id": null, "unlisted": true })
        );
        assert_eq!(super::walked(root, Walked::Link("Out".into())), None);
    }
    #[test]
    fn what_the_window_is_told() {
        let root = Path::new("/spaces/Work");
        let found = |rel: &str| Found {
            rel: PathBuf::from(rel),
            dir: false,
            size: 5,
            mtime: 1_700_000_000_000,
            mark: Some("5:1".into()),
            unlisted: false,
            drive: None,
            id: Some("2a:1f".into()),
        };
        let renamed =
            change(root, Seen::Renamed { from: PathBuf::from("Old.md"), to: found("New.md") });
        let spelled = |rel: &str| root.join(rel).to_string_lossy().into_owned();
        assert_eq!(
            serde_json::to_value(&renamed).expect("json"),
            json!({ "kind": "renamed", "from": spelled("Old.md"), "path": spelled("New.md"),
                    "dir": false, "size": 5, "mtime": 1_700_000_000_000_u64, "mark": "5:1",
                    "id": "2a:1f" })
        );
        let removed =
            change(root, Seen::Removed { rel: PathBuf::from("Gone"), dir: true, id: None });
        assert_eq!(
            serde_json::to_value(&removed).expect("json"),
            json!({ "kind": "removed", "path": spelled("Gone"), "dir": true, "id": null })
        );
        let created = Change::Created(Listed {
            path: "p".into(),
            dir: false,
            size: 0,
            mtime: 0,
            mark: None,
            id: None,
            unlisted: false,
            drive: None,
        });
        assert_eq!(serde_json::to_value(&created).expect("json")["kind"], "created");
    }
}
