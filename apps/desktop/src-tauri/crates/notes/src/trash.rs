use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf, MAIN_SEPARATOR_STR};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::async_runtime::spawn;
use tauri::AppHandle;

use orden_base::carry::{copy_kept, delete, left_over, remove_empty, rename_new};
use orden_base::clock;
use orden_base::gone::{is_gone, says_gone};
use orden_base::kept::Kept;
use orden_base::lane::off_the_runtime;
use orden_base::paths::{
    below, below_spaces, cannot, first_spot, fits, folded, free_spot, in_spaces, is_reserved, made,
    move_with, not_thrown_away, own_path, parts_between, slashed, spaces_dir, stays_in_space,
    unless_missing, write_atomically, TRASH,
};
use orden_base::trees::{trees_of, Trees};

use crate::notes::{
    answered, held, put_back, stays_gone, taken_as_read, Identity, Look, Took, Was, Wrote,
};

const MANIFEST: &str = "manifest.json";
const GOING: &str = "orden.gone";
const WORKING: &str = ".orden/.work/";
const NO_SLOT: &str = "that is not something in the trash";
const KINDS: [&str; 3] = ["note", "folder", "space"];
static COUNTER: AtomicU64 = AtomicU64::new(0);
static ENTRIES: Kept<Vec<TrashEntry>> = Kept::new(MANIFEST, |_, _| Vec::new());
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashEntry {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub from: String,
    pub trashed_at: u64,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub apart: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub arrived: bool,
}
#[tauri::command]
pub async fn trash_item(
    app: AppHandle,
    path: String,
    kind: String,
    alone: Option<bool>,
    arrived: Option<bool>,
    was: Option<Was>,
    held: Option<Listing>,
) -> Result<Took<TrashEntry>, String> {
    if !KINDS.contains(&kind.as_str()) {
        return Err(format!("{kind} is not something Orden can delete"));
    }
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Took<TrashEntry>, String> {
            let place = if kind == "space" { in_spaces } else { below_spaces };
            let (base, source) = (spaces_dir(&app)?, place(&app, &path)?);
            let (alone, arrived) = (alone == Some(true), arrived == Some(true));
            Ok(trashed(&base, &source, kind, alone, arrived, was.as_ref(), held.as_ref()))
        })
        .await
}
pub(crate) fn trashed(
    base: &Path,
    source: &Path,
    kind: String,
    alone: bool,
    arrived: bool,
    was: Option<&Was>,
    listing: Option<&Listing>,
) -> Took<TrashEntry> {
    let said = binned(base, source, kind, alone, arrived, was, held)
        .and_then(|said| unless_held(base, said, listing));
    answered(source, was, said.map(|wrote| wrote.map(|entry| (Look::Gone, entry))))
}
pub fn binned(
    base: &Path,
    source: &Path,
    kind: String,
    alone: bool,
    arrived: bool,
    was: Option<&Was>,
    identity: Identity,
) -> Result<Wrote<TrashEntry>, String> {
    let (from, name) = manifest_place(base, source)?;
    let aside = match was {
        None => None,
        Some(was) => match taken_as_read(source, was, identity)? {
            None => return Ok(Wrote::Changed),
            aside => aside,
        },
    };
    let out = aside.as_deref().unwrap_or(source);
    if !out.exists() {
        return Err("nothing is there".into());
    }
    let from = match from.strip_prefix(WORKING) {
        Some(space) if kind == "space" => space.to_owned(),
        _ => from,
    };
    let entry = entry_for(from, name, kind, alone, arrived);
    let done = trash_in(base).and_then(|dir| {
        listed(&dir, entry, |held| {
            move_with(&parts_between(source, held, alone), out, held, "delete")
        })
    });
    done.map(Wrote::Landed).map_err(|error| match &aside {
        Some(aside) => put_back(aside, source, &error),
        None => error,
    })
}
pub type Listing = BTreeMap<String, u64>;
pub(crate) fn unless_held(
    base: &Path,
    said: Wrote<TrashEntry>,
    held: Option<&Listing>,
) -> Result<Wrote<Option<TrashEntry>>, String> {
    let entry = match said {
        Wrote::Landed(entry) => entry,
        Wrote::Changed => return Ok(Wrote::Changed),
    };
    let dir = trash_in(base)?;
    let slot = dir.join(&entry.id);
    let alone = fs::read_dir(&slot).is_ok_and(|all| all.count() == 1);
    if !held.is_some_and(|held| alone && lists_all(&slot.join(&entry.name), "", held)) {
        return Ok(Wrote::Landed(Some(entry)));
    }
    let Ok(Some(going)) = gone_from(base, &slot) else {
        return Ok(Wrote::Landed(Some(entry)));
    };
    drop(spawn(off_the_runtime(move || delete(going))));
    let _ = forgotten(&dir, &[entry.id]);
    Ok(Wrote::Landed(None))
}
fn lists_all(folder: &Path, above: &str, listing: &Listing) -> bool {
    let listed = |one: fs::DirEntry| {
        let name = format!("{above}{}", one.file_name().to_string_lossy());
        one.metadata().is_ok_and(|meta| {
            if !meta.is_dir() {
                return listing.get(&name) == Some(&clock::of(meta.modified().ok()));
            }
            let inside = format!("{name}/");
            listing.contains_key(&inside) && lists_all(&one.path(), &inside, listing)
        })
    };
    fs::read_dir(folder).is_ok_and(|mut all| all.all(|one| one.is_ok_and(listed)))
}
fn entry_for(from: String, name: String, kind: String, alone: bool, arrived: bool) -> TrashEntry {
    TrashEntry { id: new_id(), kind, name, from, trashed_at: clock::now(), apart: alone, arrived }
}
fn listed(
    dir: &Path,
    entry: TrashEntry,
    put: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<TrashEntry, String> {
    ENTRIES.update(dir, |entries| {
        entries.push(entry.clone());
        Ok(())
    })?;
    let slot = dir.join(&entry.id);
    if let Err(error) = made(&slot).and_then(|()| put(&slot.join(&entry.name))) {
        if unless_missing(&slot, remove_empty(&slot)).is_ok() {
            let _ = forgotten(dir, &[entry.id]);
        }
        return Err(error);
    }
    Ok(entry)
}
pub(crate) fn set_aside(base: &Path, source: &Path) -> Result<(), String> {
    binned(base, source, "note".into(), true, false, None, held).map(drop)
}
#[tauri::command]
pub async fn trash_words(
    app: AppHandle,
    path: String,
    content: String,
) -> Result<TrashEntry, String> {
    trees_of(&app, &[&path])
        .held_off(move || words_kept(&spaces_dir(&app)?, &in_spaces(&app, &path)?, &content))
        .await
}
pub(crate) fn words_kept(base: &Path, source: &Path, content: &str) -> Result<TrashEntry, String> {
    let (from, name) = manifest_place(base, source)?;
    if !is_name(&name) {
        return Err(format!("{name} is not a name Orden can keep"));
    }
    let entry = entry_for(from, name, "note".into(), false, false);
    listed(&trash_in(base)?, entry, |held| write_atomically(held, content.as_bytes()))
}
fn manifest_place(base: &Path, source: &Path) -> Result<(String, String), String> {
    let relative = below(base, source)
        .ok_or_else(|| format!("{} is not in the notes folder", source.display()))?;
    if relative.as_os_str().is_empty() {
        return Err("that cannot be deleted".into());
    }
    let from = slashed(relative);
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .ok_or("that has no name")?;
    Ok((from, name))
}
#[tauri::command]
pub async fn trash_follows(app: AppHandle, from: String, to: String) -> Result<(), String> {
    trees_of(&app, &[&from, &to])
        .held_off(move || -> Result<(), String> {
            folder_moved(&spaces_dir(&app)?, Path::new(&from), Path::new(&to));
            Ok(())
        })
        .await
}
pub(crate) fn folder_moved(base: &Path, from: &Path, to: &Path) {
    let (Some(from), Some(now)) = (below(base, from), below(base, to)) else {
        return;
    };
    if !to.is_dir() {
        return;
    }
    if let Err(error) = follows(&base.join(TRASH), &slashed(from), &slashed(now)) {
        eprintln!("orden: the trash did not follow a folder to its new place: {error}");
    }
}
fn follows(dir: &Path, from: &str, to: &str) -> Result<(), String> {
    let inside = format!("{from}/");
    if !ENTRIES.read(dir)?.iter().any(|entry| entry.from.starts_with(&inside)) {
        return Ok(());
    }
    ENTRIES.update(dir, |entries| {
        let gone = entries
            .iter()
            .filter(|entry| entry.kind != "note" && in_slot(dir, entry))
            .filter(|entry| below(Path::new(&entry.from), Path::new(from)).is_some())
            .map(|entry| entry.trashed_at)
            .max();
        for entry in entries.iter_mut().filter(|entry| gone.is_none_or(|at| entry.trashed_at > at))
        {
            if let Some(rest) = entry.from.strip_prefix(&inside) {
                entry.from = format!("{to}/{rest}");
            }
        }
        Ok(())
    })
}
#[tauri::command(async)]
pub fn list_trash(app: AppHandle) -> Result<Vec<TrashEntry>, String> {
    shown(&trash_dir(&app)?)
}
fn shown(dir: &Path) -> Result<Vec<TrashEntry>, String> {
    let mut entries = ENTRIES.read(dir)?;
    entries.retain(|entry| in_slot(dir, entry));
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.trashed_at));
    Ok(entries)
}
fn in_slot(dir: &Path, entry: &TrashEntry) -> bool {
    !is_gone(&dir.join(&entry.id).join(&entry.name))
}
#[tauri::command]
pub async fn copy_trash(app: AppHandle, id: String, to: String) -> Result<(), String> {
    trees_of(&app, &[&to])
        .held_off(move || copied_out(&spaces_dir(&app)?, &id, &own_path(&app, &to)?))
        .await
}
fn copied_out(base: &Path, id: &str, target: &Path) -> Result<(), String> {
    if !is_slot(id) {
        return Err(NO_SLOT.into());
    }
    target.parent().map_or(Ok(()), made)?;
    copy_kept(&base.join(TRASH).join(id), target)
}
#[tauri::command]
pub async fn restore_trash(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let base = spaces_dir(&app)?;
    restored_held(base, id, move |at| trees_of(&app, at)).await
}
async fn restored_held(
    base: PathBuf,
    id: String,
    trees: impl Fn(&[&Path]) -> Trees + Send + Sync + 'static,
) -> Result<Option<String>, String> {
    let step = Arc::new(move |held: Option<&Trees>| restored(&base, &id, held, &trees));
    let look = Arc::clone(&step);
    let mut found = off_the_runtime(move || look(None)).await?;
    for _ in 0..3 {
        let Err(now) = found else { break };
        let (step, held) = (Arc::clone(&step), now.clone());
        found = now.held_off(move || step(Some(&held))).await?;
    }
    found.map_err(|_| "the trash changed while it was being restored, so try again".into())
}
fn restored(
    base: &Path,
    id: &str,
    held: Option<&Trees>,
    trees: &impl Fn(&[&Path]) -> Trees,
) -> Result<Result<Option<String>, Trees>, String> {
    let dir = base.join(TRASH);
    let entries = ENTRIES.read(&dir)?;
    let Some(entry) = entries.iter().find(|entry| entry.id == id) else { return Ok(Ok(None)) };
    let home = home_of(base, entry);
    let Some(held) = held else {
        return Ok(Err(trees(&[&home])));
    };
    let target = restore_target(base, entry)?;
    let now = trees(&[&home, &target]);
    if *held != now {
        return Ok(Err(now));
    }
    let back = taken_back(base, &dir, entry, &target)?;
    Ok(Ok(back.then(|| target.to_string_lossy().into_owned())))
}
fn taken_back(base: &Path, dir: &Path, entry: &TrashEntry, target: &Path) -> Result<bool, String> {
    if !is_slot(&entry.id) {
        return Err(NO_SLOT.into());
    }
    let slot = dir.join(&entry.id);
    let held = slot.join(&entry.name);
    stays_in_space(base, target)?;
    if is_gone(&held) {
        return forgotten(dir, std::slice::from_ref(&entry.id)).map(|()| false);
    }
    if let Some(parent) = target.parent() {
        made(parent)?;
    }
    move_with(&parts_between(&held, target, false), &held, target, "restore")?;
    let _ = remove_empty(&slot);
    forgotten(dir, std::slice::from_ref(&entry.id)).map(|()| true)
}
fn forgotten(dir: &Path, ids: &[String]) -> Result<(), String> {
    ENTRIES.update(dir, |entries| {
        entries.retain(|entry| !ids.contains(&entry.id));
        Ok(())
    })
}
#[tauri::command]
pub async fn purge_trash(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
    let base = spaces_dir(&app)?;
    purged(base, move |at| trees_of(&app, at), move |entry| ids.contains(&entry.id)).await
}
#[tauri::command]
pub async fn purge_trash_older_than(app: AppHandle, age: u64) -> Result<(), String> {
    let base = spaces_dir(&app)?;
    let cutoff = clock::now().saturating_sub(age);
    purged(base, move |at| trees_of(&app, at), move |entry| entry.trashed_at < cutoff).await
}
async fn purged(
    base: PathBuf,
    trees: impl Fn(&[&Path]) -> Trees + Send + Sync + 'static,
    which: impl Fn(&TrashEntry) -> bool + Send + Sync + 'static,
) -> Result<(), String> {
    let dir = base.join(TRASH);
    let left = dir.clone();
    off_the_runtime(move || sweep(&left)).await;
    let homes = Arc::new(move || homes_of(&base, &trees, &which));
    let look = Arc::clone(&homes);
    let found = off_the_runtime(move || look()).await?;
    let gates: BTreeSet<Trees> = found.into_iter().map(|(home, _)| home).collect();
    let going: Vec<_> = gates
        .into_iter()
        .map(|gate| spawn(let_go(dir.clone(), gate, Arc::clone(&homes))))
        .collect();
    let mut all = Ok(());
    for one in going {
        all = all.and(one.await.unwrap_or_else(|error| Err(error.to_string())));
    }
    all
}
async fn let_go(
    dir: PathBuf,
    gate: Trees,
    homes: Arc<impl Fn() -> Result<Vec<(Trees, String)>, String> + Send + Sync + 'static>,
) -> Result<(), String> {
    let (held, slots) = (gate.clone(), dir.clone());
    let ids = gate
        .held_off(move || {
            let mut ids = homes()?;
            ids.retain(|(home, _)| *home == held);
            let ids: Vec<String> = ids.into_iter().map(|(_, id)| id).collect();
            forgotten(&dir, &ids).map(|()| ids)
        })
        .await?;
    off_the_runtime(move || ids.iter().for_each(|id| purge(&slots, id))).await;
    Ok(())
}
fn homes_of(
    base: &Path,
    trees: &impl Fn(&[&Path]) -> Trees,
    which: &impl Fn(&TrashEntry) -> bool,
) -> Result<Vec<(Trees, String)>, String> {
    let entries = ENTRIES.read(&base.join(TRASH))?;
    let found = entries.into_iter().filter(which);
    Ok(found.map(|entry| (trees(&[&home_of(base, &entry)]), entry.id)).collect())
}
fn trash_dir(app: &AppHandle) -> Result<PathBuf, String> {
    trash_in(&spaces_dir(app)?)
}
fn trash_in(base: &Path) -> Result<PathBuf, String> {
    let dir = base.join(TRASH);
    made(&dir)?;
    Ok(dir)
}
fn new_id() -> String {
    format!("{}-{}", clock::now(), COUNTER.fetch_add(1, Ordering::Relaxed))
}
pub(crate) fn is_slot(id: &str) -> bool {
    id.split_once('-').is_some_and(|(moment, counter)| {
        [moment, counter].iter().all(|part| {
            (1..=20).contains(&part.len()) && part.bytes().all(|byte| byte.is_ascii_digit())
        })
    })
}
pub(crate) async fn folder_deleted(
    trees: Trees,
    base: PathBuf,
    target: impl FnOnce() -> Result<PathBuf, String> + Send + 'static,
) -> Result<(), String> {
    if let Some(going) = trees.held_off(move || gone_from(&base, &target()?)).await? {
        drop(spawn(off_the_runtime(move || delete(going))));
    }
    Ok(())
}
pub(crate) fn gone_from(base: &Path, folder: &Path) -> Result<Option<PathBuf>, String> {
    match fs::symlink_metadata(folder) {
        Err(error) if says_gone(folder, &error) => {
            return stays_gone(folder, Err(error))
                .map(|()| None)
                .map_err(|error| cannot("delete", folder, &error));
        }
        Ok(meta) if meta.is_file() => {
            return Err(format!("{} is not a folder", folder.display()));
        }
        _ => {}
    }
    let name = format!("{}.{GOING}", new_id());
    let going = trash_in(base)?.join(&name);
    match rename_new(folder, &going) {
        Err(error) if error.kind() == ErrorKind::CrossesDevices => {
            let beside = folder.with_file_name(format!(".{name}"));
            rename_new(folder, &beside).map(|()| Some(beside))
        }
        done => done.map(|()| Some(going)),
    }
    .map_err(|error| cannot("delete", folder, &error))
}
fn sweep(dir: &Path) {
    for left in fs::read_dir(dir).into_iter().flatten().flatten() {
        left_over(&left.path());
    }
}
fn purge(dir: &Path, id: &str) {
    if is_slot(id) {
        let _ = delete(dir.join(id));
    }
}
fn home_of(base: &Path, entry: &TrashEntry) -> PathBuf {
    base.join(entry.from.replace('/', MAIN_SEPARATOR_STR))
}
fn restore_target(base: &Path, entry: &TrashEntry) -> Result<PathBuf, String> {
    if !names_one_entry(&entry.name) {
        return Err("that is not a name Orden stored".into());
    }
    let wanted = folded(&home_of(base, entry));
    if !not_thrown_away(base, &wanted) || wanted == folded(base) {
        return Err("that did not come from the notes folder".into());
    }
    if entry.kind != "note" {
        return Ok(free_spot(&wanted, false));
    }
    let held = base.join(TRASH).join(&entry.id).join(&entry.name);
    let look = |one: &Path| fits(&held, one, entry.apart && one == wanted);
    let spot = first_spot(&wanted, true, |one| look(one).unwrap_or(true));
    look(&spot).map_err(|error| cannot("restore", &spot, &error))?;
    Ok(spot)
}
fn names_one_entry(name: &str) -> bool {
    if name.contains('\0') || (cfg!(windows) && name.contains(':')) {
        return false;
    }
    let mut parts = Path::new(name).components();
    matches!(parts.next(), Some(Component::Normal(one)) if one.to_str() == Some(name))
        && parts.next().is_none()
}
fn is_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains(['/', '\\', ':', '\0'])
        && !name.ends_with('.')
        && !name.ends_with(' ')
        && !name.starts_with(' ')
        && !is_reserved(name)
}
#[cfg(test)]
pub(crate) mod tests {
    use super::{
        follows, is_name, is_slot, listed, manifest_place, purge, purged, restore_target,
        restored_held, shown, TrashEntry, ENTRIES, MANIFEST,
    };
    use orden_base::carry::STOP_AFTER;
    use orden_base::lane::off_the_runtime;
    use orden_base::trees::trees_in;
    use orden_base::Held as _;
    use std::path::Path;
    use tauri::async_runtime::{block_on, spawn};

    fn read_manifest(dir: &Path) -> Vec<TrashEntry> {
        ENTRIES.read(dir).expect("the manifest")
    }
    fn write_manifest(dir: &Path, entries: &[TrashEntry]) -> Result<(), String> {
        ENTRIES.update(dir, |kept| {
            *kept = entries.to_vec();
            Ok(())
        })
    }
    fn entry(id: &str, name: &str, from: &str) -> TrashEntry {
        TrashEntry {
            id: id.into(),
            kind: "note".into(),
            name: name.into(),
            from: from.into(),
            trashed_at: 1_700_000_000_000,
            apart: false,
            arrived: false,
        }
    }
    #[test]
    fn the_trash_knows_which_notes_sync_put_there_and_which_the_reader_did() {
        let dir = tempfile::tempdir().expect("a folder");
        let trash = dir.path().join(".trash");
        std::fs::create_dir_all(&trash).expect("the trash");
        for (name, arrived) in [("Gone elsewhere.md", true), ("Mine.md", false)] {
            orden_base::paths::put(dir.path().join(name), "words").expect("a note");
            let id = thrown(dir.path(), name, arrived, arrived);
            let kept = read_manifest(&trash).into_iter().find(|one| one.id == id);
            assert_eq!(kept.map(|one| one.arrived), Some(arrived));
        }
    }
    #[test]
    fn an_entry_written_before_the_trash_knew_who_put_it_there_is_the_reader_s() {
        let dir = tempfile::tempdir().expect("a folder");
        orden_base::paths::put(
            dir.path().join(MANIFEST),
            r#"[{"id":"1-0","kind":"note","name":"a.md","from":"Notes/a.md","trashedAt":1}]"#,
        )
        .expect("an old manifest");
        let entries = read_manifest(dir.path());
        assert_eq!(entries.len(), 1);
        assert!(!entries[0].arrived);
    }
    #[test]
    fn what_was_deleted_before_its_folder_or_one_above_stays_with_that_folder() {
        for (folder, to) in [("Work", "Job"), ("Work/In", "Work/Out")] {
            let dir = tempfile::tempdir().expect("a folder");
            let at = |one: TrashEntry, when: u64, kind: &str| TrashEntry {
                trashed_at: when,
                kind: kind.into(),
                ..one
            };
            let [old, new] = ["old.md", "new.md"].map(|name| format!("{folder}/{name}"));
            write_manifest(
                dir.path(),
                &[
                    at(entry("a", "old.md", &old), 1, "note"),
                    at(entry("b", "Work", "Work"), 2, "folder"),
                    at(entry("c", "new.md", &new), 3, "note"),
                    at(entry("d", "Work", "Work"), 4, "space"),
                ],
            )
            .expect("written");
            std::fs::create_dir_all(dir.path().join("b/Work")).expect("a folder in its slot");
            follows(dir.path(), folder, to).expect("followed");
            let from: Vec<String> =
                read_manifest(dir.path()).into_iter().map(|one| one.from).collect();
            assert_eq!(from, [old, "Work".into(), format!("{to}/new.md"), "Work".into()]);
        }
    }
    #[test]
    fn only_a_folder_the_trash_named_itself_is_one() {
        assert!(is_slot("1700000000000-0"));
        assert!(is_slot("1-42"));
        assert!(!is_slot(".."));
        assert!(!is_slot("../.."));
        assert!(!is_slot("1700000000000"));
        assert!(!is_slot("a-0"));
        assert!(!is_slot("1--0"));
        assert!(!is_slot(""));
        assert!(!is_slot("-0"));
        assert!(!is_slot("1-"));
    }
    #[test]
    fn purging_cannot_reach_outside_the_trash() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let trash = dir.path().join("Orden").join(".trash");
        let elsewhere = dir.path().join("Orden").join("Notes");
        std::fs::create_dir_all(&trash).expect("the trash");
        std::fs::create_dir_all(&elsewhere).expect("a space beside it");
        orden_base::paths::put(elsewhere.join("Idea.md"), "mine").expect("a note in it");
        for id in ["../Notes", "..", r"..\Notes"] {
            purge(&trash, id);
        }
        assert!(elsewhere.join("Idea.md").exists(), "the note is still there");
        assert!(elsewhere.exists(), "and so is the space");
    }
    #[test]
    fn a_stored_name_is_a_name_and_not_a_path() {
        assert!(is_name("Idea.md"));
        assert!(is_name("Notizen über Bücher.md"));
        assert!(!is_name(""));
        assert!(!is_name("."));
        assert!(!is_name(".."));
        assert!(!is_name("Work/Idea.md"));
        assert!(!is_name(r"..\Idea.md"));
        assert!(!is_name("/Idea.md"));
        assert!(!is_name("C:"));
        assert!(!is_name(r"C:\Notes\Idea.md"));
        assert!(!is_name("Idea.md:stream"));
        assert!(!is_name("Idea.md "));
        assert!(!is_name("Idea.md."));
        assert!(!is_name(" Idea.md"));
        assert!(!is_name("NUL"));
        assert!(!is_name("nul.md"));
        assert!(!is_name("COM1.md"));
        assert!(is_name("Console.md"));
        assert!(is_name("nullable.md"));
        assert!(!is_name("Idea\0.md"));
    }
    #[test]
    fn a_hidden_note_is_still_a_name() {
        assert!(is_name(".secret.md"));
        assert!(is_name(".gitignore"));
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        assert_eq!(
            restore_target(base, &entry("1-0", ".secret.md", "Work/.secret.md")),
            Ok(base.join("Work").join(".secret.md"))
        );
    }
    #[test]
    fn restoring_lands_back_inside_the_notes_folder() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path().join("Orden");
        assert_eq!(
            restore_target(&base, &entry("1-0", "Idea.md", "Work/Idea.md")),
            Ok(base.join("Work").join("Idea.md"))
        );
        assert!(restore_target(&base, &entry("1-0", "Idea.md", "../Idea.md")).is_err());
        assert!(restore_target(&base, &entry("1-0", "Idea.md", "../../../../etc/passwd")).is_err());
        assert!(restore_target(&base, &entry("1-0", "Idea.md", ".trash/1-0/Idea.md")).is_err());
        assert!(restore_target(&base, &entry("1-0", "Idea.md", "")).is_err());
        assert!(restore_target(&base, &entry("1-0", "../../Idea.md", "Idea.md")).is_err());
    }
    #[test]
    fn a_restore_takes_back_any_name_the_trash_took() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        let mut names = vec![" Lead.md"];
        if cfg!(unix) {
            names.extend([
                "aux.md",
                "con.md",
                "Q3:Q4 plan.md",
                r"back\slash.md",
                "Trail.",
                "Trail ",
            ]);
        }
        for name in names {
            assert_eq!(
                restore_target(base, &entry("1-0", name, name)),
                Ok(base.join(name)),
                "{name}"
            );
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_name_with_a_backslash_comes_back_under_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        let source = base.join(r"Q\4").join(r"back\slash.md");
        let (from, name) = manifest_place(base, &source).expect("placed");
        assert_eq!(from, r"Q\4/back\slash.md");
        assert_eq!(name, r"back\slash.md");
        assert_eq!(
            restore_target(base, &entry("1-0", &name, &from)),
            Ok(base.join(r"Q\4").join(r"back\slash.md"))
        );
    }
    #[test]
    fn a_place_is_written_with_slashes_and_numbered_when_taken() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        let (from, name) =
            manifest_place(base, &base.join("Work").join("Idea.md")).expect("placed");
        assert_eq!((from.as_str(), name.as_str()), ("Work/Idea.md", "Idea.md"));
        assert!(manifest_place(base, base).is_err());
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        orden_base::paths::put(base.join("Idea.md"), "the one that stayed").expect("a note");
        let target = restore_target(base, &entry("1-0", "Idea.md", "Idea.md")).expect("a place");
        assert_eq!(target, base.join("Idea 2.md"));
        assert!(Path::new(&target).parent().is_some());
    }
    #[test]
    fn a_folder_of_a_page_notes_name_restores_beside_a_pdf_of_its_papers_name() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        orden_base::paths::put(base.join("Report.pages.pdf"), b"%PDF mine").expect("a PDF");
        let mut folder = entry("1-0", "Report.pages", "Report.pages");
        folder.kind = "folder".into();
        assert_eq!(restore_target(base, &folder), Ok(base.join("Report.pages")));
    }
    #[test]
    fn a_page_note_restores_beside_a_pdf_of_its_papers_name() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        orden_base::paths::put(base.join("Report.pages.pdf"), b"%PDF mine")
            .expect("somebody's PDF");
        let target =
            restore_target(base, &entry("1-0", "Report.pages", "Report.pages")).expect("a place");
        assert_eq!(target, base.join("Report 2.pages"));
    }
    #[test]
    fn a_pdf_restores_beside_a_page_note_of_its_name() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        orden_base::paths::put(base.join("Report.pages"), "{}").expect("a notebook");
        let target = restore_target(base, &entry("1-0", "Report.pages.pdf", "Report.pages.pdf"))
            .expect("a place");
        assert_eq!(target, base.join("Report.pages 2.pdf"));
    }
    #[test]
    fn a_file_whose_delete_was_cut_short_is_in_its_place_or_in_the_list() {
        for moved in [false, true] {
            let dir = a_space();
            let (trash, file) = (dir.path().join(".trash"), dir.path().join("X.pdf"));
            let cut = std::panic::catch_unwind(|| {
                listed(&trash, entry("1-0", "X.pdf", "X.pdf"), |held| {
                    if moved {
                        orden_base::carry::rename_new(&file, held).expect("moved");
                    } else {
                        orden_base::paths::put(held.with_file_name(".half"), "%P").expect("half");
                    }
                    panic!("the power went");
                })
            });
            assert!(cut.is_err());
            assert_eq!((shown(&trash).expect("a list").len() == 1, file.exists()), (moved, !moved));
        }
    }
    #[test]
    fn a_file_of_several_parts_is_whole_in_its_place_or_in_the_list_wherever_a_stop_falls() {
        let marks = "X.pdf.highlights.json";
        let paper = ["L.pages", "L.pages.pdf", "L.pages.pdf.highlights.json"];
        for (name, parts) in [("X.pdf", &["X.pdf", marks][..]), ("L.pages", &paper[..])] {
            for step in 0..40 {
                let (back, after) = (step % 2 == 1, step / 2);
                let dir = a_space();
                let (base, slots) = (dir.path(), dir.path().join(".trash"));
                let whole = |at: &Path| parts.iter().all(|one| at.join(one).is_file());
                let id = back.then(|| trash(base, name, false));
                STOP_AFTER.set(after);
                let ended = std::panic::catch_unwind(|| match &id {
                    None => drop(trash(base, name, false)),
                    Some(id) => {
                        let entry = &read_manifest(&slots)[0];
                        assert_eq!(&entry.id, id);
                        let target = restore_target(base, entry).expect("a place");
                        super::taken_back(base, &slots, entry, &target).expect("restored");
                    }
                });
                STOP_AFTER.set(usize::MAX);
                let said = format!("{name}, back: {back}, stopped after {after}");
                assert!(
                    if after < 3 { ended.is_err() } else { after < 19 || ended.is_ok() },
                    "{said}"
                );
                let listed = shown(&slots).expect("a list").pop();
                assert_ne!(listed.is_some(), base.join(name).exists(), "{said}");
                assert!(listed.is_some() || whole(base), "{said}: not whole in its place");
                let id = listed.map_or_else(|| trash(base, name, false), |one| one.id);
                assert!(whole(&slots.join(&id)), "{said}: not whole in the trash");
                assert_eq!(Path::new(&restore(base, &id)), base.join(name), "{said}");
                assert!(whole(base), "{said}: not whole once restored");
            }
        }
    }
    #[test]
    fn a_restore_never_takes_another_files_highlights_nor_writes_over_them() {
        for (name, marks, other) in [
            ("X.pdf", "X.pdf.highlights.json", "X 2.pdf"),
            ("L.pages", "L.pages.pdf.highlights.json", "L 2.pages"),
        ] {
            let dir = a_space();
            let id = trash(dir.path(), name, false);
            orden_base::paths::put(dir.path().join(marks), "other").expect("others");
            assert_eq!(Path::new(&restore(dir.path(), &id)), dir.path().join(other));
            let left = std::fs::read_to_string(dir.path().join(marks));
            assert_eq!(left.expect("still there"), "other");
            let own = dir.path().join(marks.replacen(name, other, 1));
            assert_eq!(std::fs::read_to_string(own).expect("its own"), "{}");
        }
    }
    #[test]
    fn what_nobody_could_look_at_is_neither_left_behind_nor_landed_on() {
        let dir = a_space();
        let (base, away) = (dir.path(), dir.path().join("away"));
        let drive = base.join("drive");
        std::fs::create_dir(&drive).expect("a drive");
        orden_base::paths::link_to(&drive, &base.join("Work"));
        let work = entry("1-0", "X.pdf", "Work/X.pdf");
        assert_eq!(restore_target(base, &work), Ok(base.join("Work/X.pdf")));
        #[cfg(unix)]
        {
            let marks = base.join("X.pdf.highlights.json");
            orden_base::carry::replace(&marks, &drive.join("marks")).expect("moved");
            orden_base::paths::link_to(&drive.join("marks"), &marks);
        }
        orden_base::carry::replace(&drive, &away).expect("the drive went");
        assert!(restore_target(base, &work).is_err());
        let long = format!("{}.pdf", "x".repeat(300));
        assert!(restore_target(base, &entry("1-0", &long, &long)).is_err());
        #[cfg(unix)]
        {
            let kind = "note".to_owned();
            let file = base.join("X.pdf");
            assert!(
                super::binned(base, &file, kind, false, false, None, crate::notes::held).is_err()
            );
            assert!(file.is_file() && shown(&base.join(".trash")).expect("a list").is_empty());
        }
    }
    #[test]
    fn a_folder_goes_for_good_only_as_it_was_listed() {
        for meanwhile in [None, Some("In/new.md"), Some("In/a.md"), Some("More")] {
            let dir = tempfile::tempdir().expect("a temp folder");
            let (base, note) = (dir.path(), dir.path().join("Trip/In/a.md"));
            std::fs::create_dir_all(base.join("Trip/In")).expect("a folder");
            orden_base::paths::put(&note, "words").expect("a note");
            let at = crate::notes::stamp_of(&note).expect("a look").expect("a stamp").modified;
            let held = [("In/".to_owned(), 0), ("In/a.md".to_owned(), at)].into();
            match meanwhile {
                Some("More") => std::fs::create_dir(base.join("Trip/More")).expect("a folder"),
                Some(name) => {
                    let theirs = base.join("Trip").join(name);
                    let since = |stamp: crate::notes::Stamp| stamp.modified > at;
                    while !crate::notes::stamp_of(&theirs).expect("a look").is_some_and(since) {
                        orden_base::paths::put(&theirs, "theirs").expect("theirs");
                    }
                }
                None => {}
            }
            let source = base.join("Trip");
            let kind = "folder".to_owned();
            let said = super::binned(base, &source, kind, false, false, None, crate::notes::held)
                .and_then(|said| super::unless_held(base, said, Some(&held)));
            let Ok(crate::notes::Wrote::Landed(entry)) = said else { panic!("not deleted") };
            assert_eq!(entry.is_some(), meanwhile.is_some(), "{meanwhile:?}");
            assert_eq!(
                shown(&base.join(".trash")).expect("a list").len(),
                usize::from(entry.is_some())
            );
            assert!(!source.exists());
        }
    }
    #[test]
    fn a_working_folder_comes_back_as_a_space() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (base, working) = (dir.path(), dir.path().join(".orden/.work/Plans-1a2b3c4d"));
        std::fs::create_dir_all(&working).expect("a folder");
        orden_base::paths::put(working.join("New.md"), "new").expect("a note");
        let kind = "space".to_owned();
        let said = super::binned(base, &working, kind, false, false, None, crate::notes::held);
        let Ok(crate::notes::Wrote::Landed(entry)) = said else { panic!("not deleted") };
        let target = super::restore_target(base, &entry).expect("a place");
        super::taken_back(base, &base.join(".trash"), &entry, &target).expect("restored");
        let words = std::fs::read_to_string(base.join("Plans-1a2b3c4d/New.md"));
        assert_eq!((words.ok().as_deref(), working.exists()), (Some("new"), false));
    }
    #[test]
    fn a_manifest_survives_the_round_trip() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let written = vec![
            entry("1-0", "Idea.md", "Work/Idea.md"),
            entry("1-1", "Notizen über Bücher.md", "Privat/Notizen über Bücher.md"),
        ];
        write_manifest(dir.path(), &written).expect("the manifest");
        let read = read_manifest(dir.path());
        assert_eq!(read.len(), 2);
        assert_eq!(read[1].name, "Notizen über Bücher.md");
        assert_eq!(read[1].from, "Privat/Notizen über Bücher.md");
        assert_eq!(read[0].trashed_at, 1_700_000_000_000);
    }
    #[test]
    fn a_manifest_unwritten_is_empty_and_one_unreadable_is_kept() {
        let dir = tempfile::tempdir().expect("a temp folder");
        assert!(read_manifest(dir.path()).is_empty());
        let dir = tempfile::tempdir().expect("a temp folder");
        for broken in ["{ not json", "[{ cut short"] {
            orden_base::paths::put(dir.path().join(MANIFEST), broken).expect("a broken manifest");
            assert!(read_manifest(dir.path()).is_empty());
        }
        let copy = |name: &str| std::fs::read_to_string(dir.path().join(name)).expect("a copy");
        assert_eq!(copy("manifest.unread.json"), "{ not json");
        assert_eq!(copy("manifest.unread 2.json"), "[{ cut short");
        let dir = tempfile::tempdir().expect("a temp folder");
        write_manifest(dir.path(), &[entry("1-0", "Idea.md", "Idea.md")]).expect("the manifest");
        let text = std::fs::read_to_string(dir.path().join(MANIFEST)).expect("the file");
        assert!(text.contains("\"trashedAt\""));
        assert!(!text.contains("trashed_at"));
    }
    #[test]
    fn a_manifest_that_cannot_be_read_is_not_written_over_and_the_note_goes_back() {
        for unreadable in [None, Some(r#"{"entries": []}"#)] {
            let dir = a_space();
            let manifest = dir.path().join(".trash").join(MANIFEST);
            match unreadable {
                Some(text) => orden_base::paths::put(&manifest, text).expect("another form"),
                None => std::fs::create_dir(&manifest).expect("a folder in its place"),
            }
            let out = super::binned(
                dir.path(),
                &dir.path().join("X.pdf"),
                "note".into(),
                false,
                false,
                None,
                crate::notes::held,
            );
            assert!(out.is_err());
            assert!(dir.path().join("X.pdf").exists());
            assert!(dir.path().join("X.pdf.highlights.json").exists());
            assert_eq!(std::fs::read_to_string(&manifest).ok().as_deref(), unreadable);
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_restore_never_lands_through_a_link_out_of_its_space() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path().join("Orden");
        let elsewhere = dir.path().join("Private");
        std::fs::create_dir_all(base.join("Work/Drop")).expect("a space");
        std::fs::create_dir_all(base.join(".trash")).expect("the trash");
        std::fs::create_dir_all(&elsewhere).expect("a folder outside");
        orden_base::paths::put(base.join("Work/Drop/x.md"), "planted").expect("a note");
        let id = thrown(&base, "Work/Drop/x.md", true, false);
        orden_base::carry::remove_empty(base.join("Work/Drop")).expect("its folder gone");
        std::os::unix::fs::symlink(&elsewhere, base.join("Work/Drop")).expect("a link out");
        assert!(restored_now(&base, &id).is_err());
        assert!(!elsewhere.join("x.md").exists());
    }
    #[test]
    fn a_restore_whose_space_is_renamed_meanwhile_lands_under_the_new_space_s_lock() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        std::fs::create_dir_all(base.join("Alpha")).expect("a space");
        std::fs::create_dir(base.join(".trash")).expect("the trash");
        orden_base::paths::put(base.join("Alpha").join("note.md"), "words").expect("a note");
        let trash = base.join(".trash");
        let id = thrown(base, "Alpha/note.md", false, false);
        let (alpha, beta) = (base.join("Alpha"), base.join("Beta"));
        let looks = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let (spaces, renamed, looked) = (base.to_path_buf(), beta.clone(), looks.clone());
        let trees = move |at: &[&Path]| {
            let trees = trees_in(Some(&spaces), at);
            let mut looked = looked.held();
            if looked.is_empty() {
                orden_base::carry::replace(&alpha, &renamed).expect("renamed");
                follows(&trash, "Alpha", "Beta").expect("the trash follows");
            }
            looked.push(trees.clone());
            trees
        };
        let back = block_on(restored_held(base.to_path_buf(), id, trees));
        let note = beta.join("note.md");
        assert_eq!(back, Ok(Some(note.to_string_lossy().into_owned())));
        assert_eq!(std::fs::read_to_string(&note).expect("back"), "words");
        let [alpha, beta] = ["Alpha", "Beta"].map(|name| trees_in(Some(base), &[base.join(name)]));
        assert_eq!(*looks.held(), [alpha, beta.clone(), beta]);
    }
    #[test]
    fn a_deleted_folder_goes_whole_or_not_at_all_and_what_a_stop_left_of_it_goes_at_the_next_purge()
    {
        let dir = a_space();
        let (base, folder) = (dir.path(), dir.path().join("Trip"));
        std::fs::create_dir(&folder).expect("a folder");
        orden_base::paths::put(folder.join("a.md"), "words").expect("a note");
        let trash = base.join(".trash");
        orden_base::carry::replace(&trash, &base.join("Away")).expect("no trash");
        orden_base::paths::put(&trash, "").expect("a trash that cannot hold");
        assert!(super::gone_from(base, &folder).is_err());
        assert!(folder.join("a.md").exists());
        orden_base::kept::delete_own_file(&trash).expect("the trash back");
        let going = super::gone_from(base, &folder).expect("deleted").expect("in the trash");
        assert!(!folder.exists() && going.join("a.md").exists());
        std::fs::create_dir(trash.join("1-0")).expect("a slot a stop left unlisted");
        let spaces = base.to_path_buf();
        let trees = move |at: &[&Path]| trees_in(Some(&spaces), at);
        assert_eq!(block_on(purged(base.to_path_buf(), trees, |_| false)), Ok(()));
        assert!(!going.exists() && trash.join("1-0").exists());
    }
    #[test]
    fn a_purge_waits_for_its_own_space_and_for_no_other() {
        let dir = a_space();
        let base = dir.path().to_path_buf();
        let trash = base.join(".trash");
        let [held, free] = ["Alpha", "Beta"].map(|space| {
            std::fs::create_dir(base.join(space)).expect("a space");
            let note = format!("{space}/note.md");
            orden_base::paths::put(base.join(&note), "words").expect("a note");
            trash.join(thrown(&base, &note, false, false))
        });
        block_on(async {
            let alpha = trees_in(Some(&base), &[base.join("Alpha")]).taken().await.expect("held");
            let spaces = base.clone();
            let trees = move |at: &[&Path]| trees_in(Some(&spaces), at);
            let purging = spawn(purged(base.clone(), trees, |_| true));
            while free.exists() {
                off_the_runtime(std::thread::yield_now).await;
            }
            assert!(held.exists(), "purged under another's hold of its space");
            drop(alpha);
            assert_eq!(purging.await.expect("purged"), Ok(()));
        });
        assert!(!held.exists() && read_manifest(&trash).is_empty());
    }
    pub(crate) fn restored_now(base: &Path, id: &str) -> Result<Option<String>, String> {
        let spaces = base.to_path_buf();
        let trees = move |at: &[&Path]| trees_in(Some(&spaces), at);
        block_on(restored_held(base.to_path_buf(), id.into(), trees))
    }
    fn a_space() -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("a temp folder");
        for (name, words) in [
            ("X.pdf", "%PDF"),
            ("X.pdf.highlights.json", "{}"),
            ("L.pages", "{}"),
            ("L.pages.pdf", "%PDF"),
            ("L.pages.pdf.highlights.json", "{}"),
        ] {
            orden_base::paths::put(dir.path().join(name), words).expect("a file");
        }
        std::fs::create_dir(dir.path().join(".trash")).expect("the trash");
        dir
    }
    fn trash(dir: &Path, name: &str, alone: bool) -> String {
        thrown(dir, name, alone, false)
    }
    fn thrown(base: &Path, name: &str, alone: bool, arrived: bool) -> String {
        let source = base.join(name);
        let kind = "note".to_owned();
        match super::binned(base, &source, kind, alone, arrived, None, crate::notes::held) {
            Ok(crate::notes::Wrote::Landed(entry)) => entry.id,
            _ => panic!("{name} was not deleted"),
        }
    }
    fn restore(dir: &Path, id: &str) -> String {
        restored_now(dir, id).expect("an answer").expect("restored")
    }
    #[test]
    fn deleting_alone_or_by_hand_takes_only_what_it_should() {
        let dir = a_space();
        trash(dir.path(), "X.pdf", true);
        assert!(!dir.path().join("X.pdf").exists());
        assert!(dir.path().join("X.pdf.highlights.json").exists());
        let dir = a_space();
        trash(dir.path(), "L.pages", true);
        assert!(!dir.path().join("L.pages").exists());
        assert!(!dir.path().join("L.pages.pdf").exists());
        assert!(dir.path().join("L.pages.pdf.highlights.json").exists());
    }
    #[test]
    fn a_file_deleted_by_hand_takes_what_it_holds() {
        let dir = a_space();
        trash(dir.path(), "X.pdf", false);
        trash(dir.path(), "L.pages", false);
        for name in ["X.pdf.highlights.json", "L.pages.pdf", "L.pages.pdf.highlights.json"] {
            assert!(!dir.path().join(name).exists(), "{name}");
        }
    }
    #[test]
    fn a_page_note_restored_after_its_papers_highlights_keeps_them() {
        let dir = a_space();
        let note = trash(dir.path(), "L.pages", true);
        let highlights = trash(dir.path(), "L.pages.pdf.highlights.json", true);
        restore(dir.path(), &highlights);
        restore(dir.path(), &note);
        for name in ["L.pages", "L.pages.pdf", "L.pages.pdf.highlights.json"] {
            assert!(dir.path().join(name).exists(), "{name}");
        }
    }
    #[test]
    fn what_is_copied_out_of_the_trash_stays_in_it_until_it_is_purged() {
        let dir = a_space();
        let id = trash(dir.path(), "X.pdf", false);
        let to = dir.path().join(".orden/.work.gone").join(&id);
        super::copied_out(dir.path(), &id, &to).expect("copied");
        for name in ["X.pdf", "X.pdf.highlights.json"] {
            assert!(to.join(name).exists(), "{name}");
        }
        assert!(super::copied_out(dir.path(), &id, &to).is_err(), "over a copy");
        for not_one in ["../Work", "1-9", ""] {
            assert!(super::copied_out(dir.path(), not_one, &to.with_extension("2")).is_err());
        }
        assert_eq!(Path::new(&restore(dir.path(), &id)), dir.path().join("X.pdf"));
        assert_eq!(restored_now(dir.path(), &id), Ok(None));
    }
    #[test]
    fn a_pdf_restored_after_its_highlights_rejoins_them() {
        let dir = a_space();
        let pdf = trash(dir.path(), "X.pdf", true);
        let highlights = trash(dir.path(), "X.pdf.highlights.json", true);
        restore(dir.path(), &highlights);
        let back = restore(dir.path(), &pdf);
        assert_eq!(Path::new(&back), dir.path().join("X.pdf"));
        assert!(dir.path().join("X.pdf.highlights.json").exists());
    }
    #[test]
    fn a_pdf_restored_before_its_highlights_is_joined_by_them() {
        let dir = a_space();
        let pdf = trash(dir.path(), "X.pdf", true);
        let highlights = trash(dir.path(), "X.pdf.highlights.json", true);
        restore(dir.path(), &pdf);
        restore(dir.path(), &highlights);
        assert!(dir.path().join("X.pdf").exists());
        assert!(dir.path().join("X.pdf.highlights.json").exists());
    }
}
