use orden_base::Held as _;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf, MAIN_SEPARATOR_STR};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

use orden_base::carry::move_whole;
use orden_base::clock;
use orden_base::kept::Kept;
use orden_base::lane::off_the_runtime;
use orden_base::paths::{
    folded, free_spot, in_spaces, inside, is_reserved, made, move_held, move_paper,
    rejoins_highlights, restore_held, spaces_dir, stays_in_space, write_atomically, HIGHLIGHTS,
    TRASH,
};
use orden_base::trees::{trees_of, Trees};

use crate::notes::{held, put_back, taken_as_read, Identity, Was, Wrote};

const MANIFEST: &str = "manifest.json";
const KINDS: [&str; 3] = ["note", "folder", "space"];
static COUNTER: AtomicU64 = AtomicU64::new(0);
static MANIFEST_LOCK: Mutex<()> = Mutex::new(());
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
) -> Result<Wrote<TrashEntry>, String> {
    if !KINDS.contains(&kind.as_str()) {
        return Err(format!("{kind} is not something Orden can delete"));
    }
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Wrote<TrashEntry>, String> {
            let source = in_spaces(&app, &path)?;
            let (alone, arrived) = (alone == Some(true), arrived == Some(true));
            binned(&spaces_dir(&app)?, &source, kind, alone, arrived, was.as_ref(), held)
        })
        .await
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
    let _guard = MANIFEST_LOCK.held();
    let entry = entry_for(from, name, kind, alone, arrived);
    let into = trash_in(base).and_then(|dir| taken(&dir, out, &entry).map(|held| (dir, held)));
    let (dir, held) = match (into, &aside) {
        (Ok(into), _) => into,
        (Err(error), Some(aside)) => return Err(put_back(aside, source, &error)),
        (Err(error), None) => return Err(error),
    };
    kept(&dir, source, &held, entry).map(Wrote::Landed)
}
fn trashed(
    dir: &Path,
    source: &Path,
    from: String,
    name: String,
    kind: String,
    alone: bool,
    arrived: bool,
) -> Result<TrashEntry, String> {
    let entry = entry_for(from, name, kind, alone, arrived);
    let held = taken(dir, source, &entry)?;
    kept(dir, source, &held, entry)
}
fn entry_for(from: String, name: String, kind: String, alone: bool, arrived: bool) -> TrashEntry {
    TrashEntry { id: new_id(), kind, name, from, trashed_at: clock::now(), apart: alone, arrived }
}
fn taken(dir: &Path, source: &Path, entry: &TrashEntry) -> Result<PathBuf, String> {
    let slot = dir.join(&entry.id);
    made(&slot)?;
    let held = slot.join(&entry.name);
    if let Err(error) = move_whole(source, &held, "delete") {
        let _ = fs::remove_dir(&slot);
        return Err(error);
    }
    Ok(held)
}
fn kept(dir: &Path, source: &Path, held: &Path, entry: TrashEntry) -> Result<TrashEntry, String> {
    if entry.apart {
        move_paper(source, held);
    } else {
        move_held(source, held);
    }
    let slot = dir.join(&entry.id);
    recorded(dir, entry, || {
        if move_whole(held, source, "restore").is_ok() {
            restore_held(held, source);
            let _ = fs::remove_dir(&slot);
        }
    })
}
pub(crate) fn set_aside(base: &Path, source: &Path) -> Result<TrashEntry, String> {
    let (from, name) = manifest_place(base, source)?;
    let _guard = MANIFEST_LOCK.held();
    trashed(&trash_in(base)?, source, from, name, "note".into(), true, false)
}
#[tauri::command(async)]
pub fn trash_words(app: AppHandle, path: String, content: String) -> Result<TrashEntry, String> {
    let (_, from, name) = placed(&app, &path)?;
    if !is_name(&name) {
        return Err(format!("{name} is not a name Orden can keep"));
    }
    let _guard = MANIFEST_LOCK.held();
    let dir = trash_dir(&app)?;
    let id = new_id();
    let slot = dir.join(&id);
    made(&slot)?;
    if let Err(error) = write_atomically(&slot.join(&name), content.as_bytes()) {
        let _ = fs::remove_dir_all(&slot);
        return Err(error);
    }
    let entry = TrashEntry {
        id,
        kind: "note".into(),
        name,
        from,
        trashed_at: clock::now(),
        apart: false,
        arrived: false,
    };
    recorded(&dir, entry, || {
        let _ = fs::remove_dir_all(&slot);
    })
}
fn placed(app: &AppHandle, path: &str) -> Result<(PathBuf, String, String), String> {
    let base = spaces_dir(app)?;
    let source = in_spaces(app, path)?;
    let (from, name) = manifest_place(&base, &source)?;
    Ok((source, from, name))
}
fn manifest_place(base: &Path, source: &Path) -> Result<(String, String), String> {
    let relative = source
        .strip_prefix(base)
        .map_err(|_| format!("{} is not in the notes folder", source.display()))?;
    if relative.as_os_str().is_empty() {
        return Err("that cannot be deleted".into());
    }
    let from = relative
        .components()
        .map(|part| part.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .ok_or("that has no name")?;
    Ok((from, name))
}
fn recorded(dir: &Path, entry: TrashEntry, undo: impl FnOnce()) -> Result<TrashEntry, String> {
    ENTRIES
        .update(dir, |entries| {
            entries.push(entry.clone());
            Ok(entry)
        })
        .inspect_err(|_| undo())
}
pub fn space_renamed(app: &AppHandle, from: &Path, to: &Path) {
    let (Some(from), Some(to)) = (from.file_name(), to.file_name()) else {
        return;
    };
    let _guard = MANIFEST_LOCK.held();
    let moved = trash_dir(app)
        .and_then(|dir| follows(&dir, &from.to_string_lossy(), &to.to_string_lossy()));
    if let Err(error) = moved {
        eprintln!("orden: the trash did not follow a space's new name: {error}");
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
            .filter(|entry| entry.kind == "space" && entry.from == from)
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
    let mut entries = ENTRIES.read(&trash_dir(&app)?)?;
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.trashed_at));
    Ok(entries)
}
#[tauri::command]
pub async fn restore_trash(app: AppHandle, id: String) -> Result<String, String> {
    let base = spaces_dir(&app)?;
    restored_held(base, id, move |back| trees_of(&app, &[back])).await
}
async fn restored_held(
    base: PathBuf,
    id: String,
    trees: impl Fn(&str) -> Trees + Send + Sync + 'static,
) -> Result<String, String> {
    let step = Arc::new(move |held: Option<&Trees>| -> Result<Result<String, Trees>, String> {
        let _guard = MANIFEST_LOCK.held();
        let dir = trash_in(&base)?;
        let now = trees(&place_of(&base, &dir, &id));
        if held != Some(&now) {
            return Ok(Err(now));
        }
        restored(&base, &dir, &id).map(Ok)
    });
    let look = Arc::clone(&step);
    let mut found = off_the_runtime(move || look(None)).await?;
    for _ in 0..2 {
        let Err(now) = found else { break };
        let (step, held) = (Arc::clone(&step), now.clone());
        found = now.held_off(move || step(Some(&held))).await?;
    }
    found.map_err(|_| "the trash changed while it was being restored, so try again".into())
}
fn place_of(base: &Path, dir: &Path, id: &str) -> String {
    let entries = ENTRIES.read(dir).unwrap_or_default();
    entries
        .into_iter()
        .find(|entry| entry.id == id)
        .and_then(|entry| restore_target(base, &entry).ok())
        .map(|target| target.to_string_lossy().into_owned())
        .unwrap_or_default()
}
fn restored(base: &Path, dir: &Path, id: &str) -> Result<String, String> {
    let back = ENTRIES.update(dir, |entries| taken_back(base, dir, entries, id))?;
    Ok(back.ok_or("it is already gone")?.to_string_lossy().to_string())
}
fn taken_back(
    base: &Path,
    dir: &Path,
    entries: &mut Vec<TrashEntry>,
    id: &str,
) -> Result<Option<PathBuf>, String> {
    let position = entries.iter().position(|entry| entry.id == id).ok_or("nothing to restore")?;
    let entry = entries[position].clone();
    if !is_slot(&entry.id) {
        return Err("that is not something in the trash".into());
    }
    let slot = dir.join(&entry.id);
    let held = slot.join(&entry.name);
    let target = restore_target(base, &entry)?;
    stays_in_space(base, &target)?;
    if !held.exists() {
        entries.remove(position);
        return Ok(None);
    }
    if let Some(parent) = target.parent() {
        made(parent)?;
    }
    move_whole(&held, &target, "restore")?;
    restore_held(&held, &target);
    match left_in(&slot) {
        None => {
            let _ = fs::remove_dir(&slot);
            entries.remove(position);
        }
        Some(left) => {
            let folder = entry.from.rsplit_once('/').map_or("", |(folder, _)| folder);
            entries[position].from =
                if folder.is_empty() { left.clone() } else { format!("{folder}/{left}") };
            entries[position].name = left;
            entries[position].kind = "note".into();
        }
    }
    Ok(Some(target))
}
fn left_in(slot: &Path) -> Option<String> {
    let mut left: Vec<String> = fs::read_dir(slot)
        .ok()?
        .flatten()
        .map(|one| one.file_name().to_string_lossy().into_owned())
        .collect();
    left.sort_by_key(|name| name.ends_with(HIGHLIGHTS));
    left.into_iter().next()
}
#[tauri::command(async)]
pub fn purge_trash(app: AppHandle, id: String) -> Result<(), String> {
    if !is_slot(&id) {
        return Err(format!("{id} is not something in the trash"));
    }
    let _guard = MANIFEST_LOCK.held();
    let dir = trash_dir(&app)?;
    ENTRIES.update(&dir, |entries| {
        purge(&dir, entries, &id);
        Ok(())
    })
}
#[tauri::command(async)]
pub fn purge_trash_older_than(app: AppHandle, age: u64) -> Result<u32, String> {
    let _guard = MANIFEST_LOCK.held();
    let dir = trash_dir(&app)?;
    let cutoff = clock::now().saturating_sub(age);
    ENTRIES.update(&dir, |entries| {
        let old: Vec<String> = entries
            .iter()
            .filter(|entry| entry.trashed_at < cutoff)
            .map(|entry| entry.id.clone())
            .collect();
        for id in &old {
            purge(&dir, entries, id);
        }
        Ok(u32::try_from(old.len()).unwrap_or(u32::MAX))
    })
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
fn is_slot(id: &str) -> bool {
    id.split_once('-').is_some_and(|(moment, counter)| {
        [moment, counter].iter().all(|part| {
            (1..=20).contains(&part.len()) && part.bytes().all(|byte| byte.is_ascii_digit())
        })
    })
}
fn purge(dir: &Path, entries: &mut Vec<TrashEntry>, id: &str) {
    if is_slot(id) {
        let _ = fs::remove_dir_all(dir.join(id));
    }
    entries.retain(|entry| entry.id != id);
}
fn restore_target(base: &Path, entry: &TrashEntry) -> Result<PathBuf, String> {
    if !names_one_entry(&entry.name) {
        return Err("that is not a name Orden stored".into());
    }
    let wanted = folded(&base.join(entry.from.replace('/', MAIN_SEPARATOR_STR)));
    if !inside(base, &wanted) || inside(&base.join(TRASH), &wanted) || wanted == folded(base) {
        return Err("that did not come from the notes folder".into());
    }
    if entry.apart && entry.kind == "note" && rejoins_highlights(&wanted) {
        return Ok(wanted);
    }
    Ok(free_spot(&wanted, entry.kind == "note"))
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
mod tests {
    use super::{
        follows, is_name, is_slot, manifest_place, purge, recorded, restore_target, restored_held,
        trashed, TrashEntry, ENTRIES, MANIFEST,
    };
    use orden_base::trees::trees_in;
    use std::path::{Path, PathBuf};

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
    fn path(parts: &[&str]) -> PathBuf {
        parts.iter().collect()
    }
    #[test]
    fn the_trash_knows_which_notes_sync_put_there_and_which_the_reader_did() {
        let dir = tempfile::tempdir().expect("a folder");
        let trash = dir.path().join(".trash");
        std::fs::create_dir_all(&trash).expect("the trash");
        let note = |name: &str| {
            let at = dir.path().join(name);
            std::fs::write(&at, "words").expect("a note");
            at
        };
        let by_sync = trashed(
            &trash,
            &note("Gone elsewhere.md"),
            "Notes/Gone elsewhere.md".into(),
            "Gone elsewhere.md".into(),
            "note".into(),
            true,
            true,
        )
        .expect("trashed by sync");
        let by_reader = trashed(
            &trash,
            &note("Mine.md"),
            "Notes/Mine.md".into(),
            "Mine.md".into(),
            "note".into(),
            false,
            false,
        )
        .expect("trashed by the reader");
        let arrived = |id: &str| {
            read_manifest(&trash).into_iter().find(|one| one.id == id).map(|one| one.arrived)
        };
        assert_eq!(arrived(&by_sync.id), Some(true));
        assert_eq!(arrived(&by_reader.id), Some(false));
    }
    #[test]
    fn an_entry_written_before_the_trash_knew_who_put_it_there_is_the_reader_s() {
        let dir = tempfile::tempdir().expect("a folder");
        std::fs::write(
            dir.path().join(MANIFEST),
            r#"[{"id":"1-0","kind":"note","name":"a.md","from":"Notes/a.md","trashedAt":1}]"#,
        )
        .expect("an old manifest");
        let entries = read_manifest(dir.path());
        assert_eq!(entries.len(), 1);
        assert!(!entries[0].arrived);
    }
    #[test]
    fn what_was_deleted_out_of_a_space_follows_its_new_name() {
        let dir = tempfile::tempdir().expect("a folder");
        write_manifest(
            dir.path(),
            &[
                entry("a", "a.md", "Work/a.md"),
                entry("b", "b.md", "Work/deep/b.md"),
                entry("c", "c.md", "Workshop/c.md"),
            ],
        )
        .expect("written");
        follows(dir.path(), "Work", "Job").expect("followed");
        let from: Vec<String> = read_manifest(dir.path()).into_iter().map(|one| one.from).collect();
        assert_eq!(from, ["Job/a.md", "Job/deep/b.md", "Workshop/c.md"]);
    }
    #[test]
    fn what_was_deleted_before_its_space_stays_with_that_space() {
        let dir = tempfile::tempdir().expect("a folder");
        let at = |one: TrashEntry, when: u64, kind: &str| TrashEntry {
            trashed_at: when,
            kind: kind.into(),
            ..one
        };
        write_manifest(
            dir.path(),
            &[
                at(entry("a", "old.md", "Work/old.md"), 1, "note"),
                at(entry("b", "Work", "Work"), 2, "space"),
                at(entry("c", "new.md", "Work/new.md"), 3, "note"),
            ],
        )
        .expect("written");
        follows(dir.path(), "Work", "Job").expect("followed");
        let from: Vec<String> = read_manifest(dir.path()).into_iter().map(|one| one.from).collect();
        assert_eq!(from, ["Work/old.md", "Work", "Job/new.md"]);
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
        std::fs::write(elsewhere.join("Idea.md"), "mine").expect("a note in it");
        let mut entries = Vec::new();
        for id in ["../Notes", "..", r"..\Notes"] {
            purge(&trash, &mut entries, id);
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
        let base = path(&["Documents", "Orden"]);
        assert_eq!(
            restore_target(&base, &entry("1-0", ".secret.md", "Work/.secret.md")),
            Ok(base.join("Work").join(".secret.md"))
        );
    }
    #[test]
    fn restoring_lands_back_inside_the_notes_folder() {
        let base = path(&["Documents", "Orden"]);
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
        std::fs::write(base.join("Idea.md"), "the one that stayed").expect("a note");
        let target = restore_target(base, &entry("1-0", "Idea.md", "Idea.md")).expect("a place");
        assert_eq!(target, base.join("Idea 2.md"));
        assert!(Path::new(&target).parent().is_some());
    }
    #[test]
    fn a_folder_of_a_page_notes_name_restores_beside_a_pdf_of_its_papers_name() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        std::fs::write(base.join("Report.pages.pdf"), b"%PDF mine").expect("a PDF");
        let mut folder = entry("1-0", "Report.pages", "Report.pages");
        folder.kind = "folder".into();
        assert_eq!(restore_target(base, &folder), Ok(base.join("Report.pages")));
    }
    #[test]
    fn a_page_note_restores_beside_a_pdf_of_its_papers_name() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        std::fs::write(base.join("Report.pages.pdf"), b"%PDF mine").expect("somebody's PDF");
        let target =
            restore_target(base, &entry("1-0", "Report.pages", "Report.pages")).expect("a place");
        assert_eq!(target, base.join("Report 2.pages"));
    }
    #[test]
    fn a_pdf_restores_beside_a_page_note_of_its_name() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        std::fs::write(base.join("Report.pages"), "{}").expect("a notebook");
        let target = restore_target(base, &entry("1-0", "Report.pages.pdf", "Report.pages.pdf"))
            .expect("a place");
        assert_eq!(target, base.join("Report.pages 2.pdf"));
    }
    #[test]
    fn a_recorded_entry_joins_the_manifest() {
        let dir = tempfile::tempdir().expect("a temp folder");
        write_manifest(dir.path(), &[entry("1-0", "Idea.md", "Work/Idea.md")]).expect("one");
        let mut undone = false;
        let kept = recorded(dir.path(), entry("1-1", "Plan.md", "Work/Plan.md"), || {
            undone = true;
        })
        .expect("recorded");
        assert_eq!(kept.name, "Plan.md");
        assert!(!undone);
        let read = read_manifest(dir.path());
        assert_eq!(read.len(), 2);
        assert_eq!(read[1].from, "Work/Plan.md");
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
            std::fs::write(dir.path().join(MANIFEST), broken).expect("a broken manifest");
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
                Some(text) => std::fs::write(&manifest, text).expect("another form"),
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
        std::fs::write(base.join("Work/Drop/x.md"), "planted").expect("a note");
        let id = super::trashed(
            &base.join(".trash"),
            &base.join("Work/Drop/x.md"),
            "Work/Drop/x.md".into(),
            "x.md".into(),
            "note".into(),
            true,
            false,
        )
        .expect("deleted")
        .id;
        std::fs::remove_dir(base.join("Work/Drop")).expect("its folder gone");
        std::os::unix::fs::symlink(&elsewhere, base.join("Work/Drop")).expect("a link out");
        assert!(super::restored(&base, &base.join(".trash"), &id).is_err());
        assert!(!elsewhere.join("x.md").exists());
    }
    #[test]
    fn a_restore_whose_space_is_renamed_meanwhile_lands_under_the_new_space_s_lock() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let base = dir.path();
        std::fs::create_dir_all(base.join("Alpha")).expect("a space");
        std::fs::create_dir(base.join(".trash")).expect("the trash");
        std::fs::write(base.join("Alpha").join("note.md"), "words").expect("a note");
        let source = base.join("Alpha").join("note.md");
        let (from, name) = manifest_place(base, &source).expect("a place");
        let trash = base.join(".trash");
        let id = trashed(&trash, &source, from, name, "note".into(), false, false).expect("in").id;
        let (alpha, beta) = (base.join("Alpha"), base.join("Beta"));
        let looks = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let (spaces, renamed, looked) = (base.to_path_buf(), beta.clone(), looks.clone());
        let trees = move |back: &str| {
            let trees = trees_in(Some(&spaces), &[back]);
            let mut looked = looked.lock().unwrap();
            if looked.is_empty() {
                std::fs::rename(&alpha, &renamed).expect("renamed");
                follows(&trash, "Alpha", "Beta").expect("the trash follows");
            }
            looked.push(trees.clone());
            trees
        };
        let back = tauri::async_runtime::block_on(restored_held(base.to_path_buf(), id, trees));
        let note = beta.join("note.md");
        assert_eq!(back, Ok(note.to_string_lossy().into_owned()));
        assert_eq!(std::fs::read_to_string(&note).expect("back"), "words");
        let [alpha, beta] = ["Alpha", "Beta"].map(|name| trees_in(Some(base), &[base.join(name)]));
        assert_eq!(*looks.lock().unwrap(), [alpha, beta.clone(), beta]);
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
            std::fs::write(dir.path().join(name), words).expect("a file");
        }
        std::fs::create_dir(dir.path().join(".trash")).expect("the trash");
        dir
    }
    fn trash(dir: &Path, name: &str, alone: bool) -> String {
        super::trashed(
            &dir.join(".trash"),
            &dir.join(name),
            name.into(),
            name.into(),
            "note".into(),
            alone,
            false,
        )
        .expect("deleted")
        .id
    }
    fn restore(dir: &Path, id: &str) -> String {
        super::restored(dir, &dir.join(".trash"), id).expect("restored")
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
