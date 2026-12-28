use orden_base::Held as _;
use serde::Serialize;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::{fs, io};
use tauri::AppHandle;

use crate::notes::icloud;
use orden_base::carry::{
    copy_whole_by, delete, entries_of, remove_empty, rename_new, room_in, things_in,
};
use orden_base::lane::each_at_once;
use orden_base::paths::{
    self, cannot, config_dir, free_spot, lies_in, made, same_bytes, same_path, write_atomically,
    SPACES_KEPT, SPACES_OUTSIDE, SPACES_TAKEN,
};
use orden_base::rebased::rebase_spaces_home;

const TAKEN: &str = "spaces-taken-in";
const COMING: &str = "Spaces.coming";
const KEPT: &str = ".orden";
const FROM: &str = ".from";
const RETIRED: &str = ".retired";
const CONVERTING: &str = ".converting";
const MAX_TRIES: usize = 500;
const SPARE: u64 = 1 << 30;
type Room = fn(&Path) -> io::Result<u64>;
static TAKING: orden_base::Slow<()> = orden_base::Slow::new(());
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct Moved {
    from: String,
    to: String,
}
#[derive(Serialize, Debug)]
pub struct TakenIn {
    folder: String,
    moved: Vec<Moved>,
    left: Vec<String>,
}
#[derive(Serialize, Clone, Copy)]
pub struct Copied {
    checking: bool,
    done: u64,
    all: u64,
}
static COPIED: Mutex<Copied> = Mutex::new(Copied { checking: false, done: 0, all: 0 });
#[tauri::command]
pub fn copied_so_far() -> Copied {
    *COPIED.held()
}
#[tauri::command]
pub fn outside_spaces() -> Option<String> {
    let pending = SPACES_OUTSIDE.held().clone();
    pending.map(|folder| folder.to_string_lossy().to_string())
}
#[tauri::command(async)]
pub fn take_in_outside(app: AppHandle) -> Result<Option<TakenIn>, String> {
    let _one = TAKING.slowly();
    let Some(folder) = SPACES_OUTSIDE.held().clone() else {
        return Ok(None);
    };
    let own = paths::spaces_dir(&app)?;
    if came_from(&own, &folder)? {
        return Ok(Some(whole(&folder, &own)));
    }
    if !folder.is_dir() {
        return Ok(None);
    }
    if same_path(&folder, &own) {
        let taken = moved_home(&app, &folder);
        return taken.map(Some).inspect_err(|_| *SPACES_OUTSIDE.held() = None);
    }
    let taken = take_in_from(&folder, &own, &config_dir(&app)?.join(TAKEN), room_in);
    for name in &taken.left {
        orden_base::logs::say(
            &app,
            "error",
            &format!("{name} stays in {} only: it could not be copied", folder.display()),
        );
    }
    Ok(Some(taken))
}
#[tauri::command(async)]
pub fn settle_outside(app: AppHandle) -> Result<(), String> {
    let _one = TAKING.slowly();
    let own = paths::spaces_dir(&app)?;
    let settings = config_dir(&app)?;
    SPACES_KEPT.keep(&settings, &own.to_string_lossy())?;
    let _ = orden_base::kept::delete_own_file(settings.join(TAKEN));
    *SPACES_OUTSIDE.held() = None;
    Ok(())
}
fn moved_home(app: &AppHandle, folder: &Path) -> Result<TakenIn, String> {
    let away = not_here(folder);
    if !away.is_empty() {
        fits(&real_of(folder)?, folder, room_in)?;
        let said = format!("{} files of {} are only in the cloud", away.len(), folder.display());
        fetch(app, away);
        return Err(said);
    }
    let own = paths::own_spaces(app)?;
    match whole_into(folder, &own, room_in) {
        Ok(None) => {}
        Ok(Some(aside)) => {
            let said = format!("the spaces folder in the way is now {}", aside.display());
            orden_base::logs::say(app, "warn", &said);
        }
        Err(_) if came_from(&own, folder) == Ok(true) => {}
        Err(error) => return Err(error),
    }
    let taken = whole(folder, &own);
    paths::spaces_moved(app, own);
    Ok(taken)
}
fn came_from(own: &Path, folder: &Path) -> Result<bool, String> {
    let taken = SPACES_TAKEN.read(own)?;
    Ok(taken.is_some_and(|from| same_path(Path::new(&from), folder)))
}
fn whole(folder: &Path, own: &Path) -> TakenIn {
    let from = folder.to_string_lossy().to_string();
    let moved = Moved { from: from.clone(), to: own.to_string_lossy().to_string() };
    TakenIn { folder: from, moved: vec![moved], left: vec![] }
}
fn real_of(folder: &Path) -> Result<PathBuf, String> {
    if fs::symlink_metadata(folder).is_ok_and(|kind| kind.is_symlink()) {
        return fs::canonicalize(folder).map_err(|error| cannot("read", folder, &error));
    }
    Ok(folder.to_path_buf())
}
fn whole_into(folder: &Path, own: &Path, free_in: Room) -> Result<Option<PathBuf>, String> {
    let home = own.parent().ok_or("the spaces have no folder around them")?;
    made(home)?;
    for left in entries_of(home).map_err(|error| cannot("read", home, &error))? {
        if left.file_name().to_string_lossy().contains(COMING) {
            delete(left.path()).map_err(|error| cannot("remove", &left.path(), &error))?;
        }
    }
    let coming = home.join(COMING);
    copied(&real_of(folder)?, &coming, free_in)?;
    rebase_spaces_home(&coming.join(KEPT), &[(folder.to_path_buf(), own.to_path_buf())]);
    SPACES_TAKEN.keep(&coming, &folder.to_string_lossy())?;
    let in_the_way = fs::symlink_metadata(own).is_ok() && remove_empty(own).is_err();
    let aside = in_the_way.then(|| free_spot(own, false));
    if let Some(aside) = &aside {
        rename_new(own, aside).map_err(|error| cannot("move", own, &error))?;
    }
    rename_new(&coming, own).map_err(|error| cannot("move", &coming, &error))?;
    Ok(aside)
}
fn not_here(folder: &Path) -> Vec<PathBuf> {
    let mut away = Vec::new();
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let (path, name) = (entry.path(), entry.file_name());
        let named = name.to_str().and_then(icloud::evicted_name);
        if let Some(target) = named.map(|name| folder.join(name)).filter(|one| icloud::evicted(one))
        {
            away.push(target);
        } else if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            away.extend(not_here(&path));
        } else if entry.metadata().is_ok_and(|meta| in_the_cloud(&meta)) {
            away.push(path);
        }
    }
    away
}
#[cfg(not(windows))]
fn in_the_cloud(meta: &fs::Metadata) -> bool {
    icloud::is_dataless(meta)
}
#[cfg(windows)]
fn in_the_cloud(meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt as _;

    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x4_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
    meta.file_attributes() & (OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS) != 0
}
fn fetch(app: &AppHandle, away: Vec<PathBuf>) {
    #[cfg(target_os = "macos")]
    let app = app.clone();
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    orden_base::lane::aside(move || {
        for one in away {
            #[cfg(target_os = "macos")]
            let _ = icloud::fetched(&app, &one);
            let _ = fs::File::open(&one).and_then(|mut file| io::copy(&mut file, &mut io::sink()));
        }
    });
}
fn take_in_from(folder: &Path, own: &Path, record: &Path, free_in: Room) -> TakenIn {
    let mut done = taken_before(record);
    let mut left = Vec::new();
    for (from, into, kept) in spaces_outside(folder, own) {
        let root = space_root_of(&from, kept);
        if done.iter().any(|one| one.from == root) {
            continue;
        }
        match carried_into(&from, &into, kept, free_in) {
            Ok(to) => {
                let moved = Moved { from: root, to: space_root_of(&to, kept) };
                note_taken(record, &done, &moved);
                done.push(moved);
            }
            Err(error) => {
                orden_base::logs::note("error", &error);
                left.push(leaf_name(&from));
            }
        }
    }
    TakenIn { folder: folder.to_string_lossy().to_string(), moved: done, left }
}
fn leaf_name(path: &Path) -> String {
    path.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_default()
}
fn space_root_of(folder: &Path, kept: bool) -> String {
    let root = if kept { folder.join(leaf_name(folder)) } else { folder.to_path_buf() };
    root.to_string_lossy().to_string()
}
fn taken_before(record: &Path) -> Vec<Moved> {
    fs::read_to_string(record)
        .unwrap_or_default()
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .map(|(from, to)| Moved { from: from.to_owned(), to: to.to_owned() })
        .collect()
}
fn note_taken(record: &Path, done: &[Moved], moved: &Moved) {
    let mut lines = String::new();
    for one in done.iter().chain([moved]) {
        let _ = writeln!(lines, "{}\t{}", one.from, one.to);
    }
    if let Some(dir) = record.parent() {
        let _ = made(dir);
    }
    let _ = write_atomically(record, lines.as_bytes());
}
fn spaces_outside(folder: &Path, own: &Path) -> Vec<(PathBuf, PathBuf, bool)> {
    let home = folder.join(KEPT);
    let mut made_of: Vec<String> = lines_in_file(&home.join(RETIRED));
    let mut out = Vec::new();
    for space in undotted_folders(&home) {
        if fs::symlink_metadata(space.join(CONVERTING)).is_ok() {
            continue;
        }
        made_of.extend(lines_in_file(&space.join(FROM)));
        out.push((space, own.join(KEPT), true));
    }
    for space in undotted_folders(folder) {
        if made_of.iter().any(|one| Path::new(one) == space) {
            continue;
        }
        out.push((space, own.to_path_buf(), false));
    }
    out.retain(|(from, _, _)| !lies_in(from, own));
    out
}
fn lines_in_file(path: &Path) -> Vec<String> {
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect()
}
fn undotted_folders(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| !entry.file_name().to_string_lossy().starts_with('.'))
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect();
    found.sort();
    found
}
fn carried_into(from: &Path, into: &Path, kept: bool, free_in: Room) -> Result<PathBuf, String> {
    let name = leaf_name(from);
    made(into)?;
    let mut to = into.join(&name);
    for counter in 2..=MAX_TRIES {
        if fs::symlink_metadata(&to).is_err() {
            break;
        }
        to = into.join(format!("{name} {counter}"));
    }
    copied(from, &to, free_in)?;
    if kept && to.file_name() != from.file_name() {
        let _ = rename_new(&to.join(&name), &to.join(leaf_name(&to)));
    }
    Ok(to)
}
fn copied(from: &Path, to: &Path, free_in: Room) -> Result<(), String> {
    let all = fits(from, to.parent().unwrap_or(to), free_in)?;
    *COPIED.held() = Copied { checking: false, done: 0, all };
    copy_whole_by(from, to, &mut |_, more| {
        COPIED.held().done += more;
        true
    })?;
    copied_alike(from, to).inspect_err(|_| drop(delete(to)))
}
fn fits(from: &Path, disk: &Path, free_in: Room) -> Result<u64, String> {
    let copied = weight(&files_in(from, from)?);
    let fetched = not_here(from).into_iter().filter_map(|one| Some(fs::metadata(one).ok()?.len()));
    let needed = fetched.fold(copied.saturating_add(SPARE), u64::saturating_add);
    let free = free_in(disk).map_err(|error| cannot("measure", disk, &error))?;
    if needed <= free {
        return Ok(copied);
    }
    Err(format!("{} needs {needed} free bytes, not {free}", from.display()))
}
fn copied_alike(from: &Path, to: &Path) -> Result<(), String> {
    let now = files_in(from, to)?;
    *COPIED.held() = Copied { checking: true, done: 0, all: weight(&now) };
    each_at_once(&now, |(from, to, size)| {
        if !same_bytes(from, to).unwrap_or(false) {
            return Err(format!("{} did not copy as it was", from.display()));
        }
        COPIED.held().done += size;
        Ok(())
    })
    .map(drop)
}
fn weight(files: &[(PathBuf, PathBuf, u64)]) -> u64 {
    files.iter().fold(0, |sum, (_, _, size)| sum.saturating_add(*size))
}
fn files_in(from: &Path, to: &Path) -> Result<Vec<(PathBuf, PathBuf, u64)>, String> {
    let said = |error: io::Error| cannot("read", from, &error);
    if from.is_file() {
        let size = fs::metadata(from).map_err(said)?.len();
        return Ok(vec![(from.to_path_buf(), to.to_path_buf(), size)]);
    }
    let mut all = Vec::new();
    if fs::symlink_metadata(from).map_err(said)?.is_dir() {
        for entry in things_in(from).map_err(said)? {
            all.extend(files_in(&entry.path(), &to.join(entry.file_name()))?);
        }
    }
    Ok(all)
}
#[cfg(test)]
mod tests {
    use super::{came_from, not_here, Moved, TakenIn, COMING, SPARE, TAKEN};
    use orden_base::paths::SPACES_TAKEN;
    use std::fs;
    use std::path::{Path, PathBuf};

    fn whole_into(folder: &Path, own: &Path) -> Result<Option<PathBuf>, String> {
        super::whole_into(folder, own, |_| Ok(u64::MAX))
    }
    fn take_in_from(folder: &Path, own: &Path, record: &Path) -> TakenIn {
        super::take_in_from(folder, own, record, |_| Ok(u64::MAX))
    }
    #[test]
    fn a_folder_that_gets_new_files_while_it_is_copied_is_not_changed_for_its_copy() {
        use std::sync::atomic::{AtomicBool, Ordering};

        let dir = tempfile::tempdir().expect("a temp folder");
        let (outside, data) = (dir.path().join("Outside"), dir.path().join("data"));
        let (own, work) = (data.join("Spaces"), outside.join("Work"));
        for at in 0..30 {
            put_text(&work.join(format!("{at}.md")), "12345");
        }
        let over = AtomicBool::new(false);
        let (first, begun) = std::sync::mpsc::channel();
        let came = std::thread::scope(|threads| {
            let (work, over) = (&work, &over);
            threads.spawn(move || {
                for at in 0..20_000 {
                    if over.load(Ordering::Relaxed) {
                        break;
                    }
                    let new = orden_base::paths::draft_file(work.join(format!("new {at}.md")));
                    new.and_then(|new| new.sync_all()).expect("a new file");
                    let _ = first.send(());
                }
            });
            begun.recv().expect("the first new file");
            let came = whole_into(&outside, &own);
            over.store(true, Ordering::Relaxed);
            came
        });
        assert!(came.is_err());
        assert_eq!(fs::read_dir(&data).expect("the data").count(), 0);
        assert_eq!(whole_into(&outside, &own), Ok(None));
        let count = |spaces: &Path| fs::read_dir(spaces.join("Work")).expect("the space").count();
        assert_eq!(count(&own), count(&outside));
    }
    #[test]
    fn a_folder_that_has_no_room_is_not_copied_and_one_that_just_has_it_is() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (outside, data) = (dir.path().join("Outside"), dir.path().join("data"));
        let (own, record) = (data.join("Spaces"), dir.path().join(TAKEN));
        put_text(&outside.join("Work").join("Plans.md"), "12345");
        put_text(&outside.join("Work").join("deep").join("List.md"), "123");
        let short = |_: &Path| Ok(SPARE + 7);
        assert!(super::whole_into(&outside, &own, short).is_err());
        assert_eq!(fs::read_dir(&data).expect("the data").count(), 0);
        let taken = super::take_in_from(&outside, &own, &record, short);
        assert_eq!((taken.moved.len(), taken.left), (0, vec!["Work".to_owned()]));
        assert_eq!(fs::read_dir(&own).expect("the spaces").count(), 0);
        assert_eq!(said_in(&outside.join("Work").join("Plans.md")), "12345");
        let taken = super::take_in_from(&outside, &own, &record, |_| Ok(SPARE + 8));
        assert_eq!((taken.moved.len(), taken.left.len()), (1, 0));
        assert!(super::whole_into(&outside, &own, |_| Ok(SPARE + 8)).is_ok());
        assert_eq!(said_in(&own.join("Work").join("deep").join("List.md")), "123");
    }

    fn put_text(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().expect("a folder")).expect("its folder");
        orden_base::paths::put(path, text).expect("a file");
    }
    fn said_in(path: &Path) -> String {
        fs::read_to_string(path).expect("a file")
    }
    #[test]
    fn every_space_of_an_outside_folder_is_copied_in_once_and_the_folder_left_as_it_was() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let vault = dir.path().join("Vault");
        let own = dir.path().join("data").join("Spaces");
        let record = dir.path().join("settings").join(TAKEN);
        put_text(&vault.join("Work").join("Plans.md"), "# Plans");
        put_text(&vault.join("Work").join(".obsidian").join("app.json"), "{}");
        put_text(&vault.join("Home").join("deep").join("List.md"), "- milk");
        put_text(&vault.join("Loose.md"), "not in a space");
        put_text(&vault.join(".obsidian").join("app.json"), "{}");
        put_text(&own.join("Work").join("Old.md"), "already here");
        let taken = take_in_from(&vault, &own, &record);
        let path = |at: &Path| at.to_string_lossy().to_string();
        assert_eq!(
            taken.moved,
            vec![
                Moved { from: path(&vault.join("Home")), to: path(&own.join("Home")) },
                Moved { from: path(&vault.join("Work")), to: path(&own.join("Work 2")) },
            ]
        );
        assert!(taken.left.is_empty());
        assert_eq!(said_in(&own.join("Work 2").join("Plans.md")), "# Plans");
        assert_eq!(said_in(&own.join("Work 2").join(".obsidian").join("app.json")), "{}");
        assert_eq!(said_in(&own.join("Home").join("deep").join("List.md")), "- milk");
        assert_eq!(said_in(&own.join("Work").join("Old.md")), "already here");
        assert!(!own.join("Loose.md").exists());
        assert!(!own.join(".obsidian").exists());
        assert_eq!(said_in(&vault.join("Work").join("Plans.md")), "# Plans");
        let again = take_in_from(&vault, &own, &record);
        assert_eq!(again.moved, taken.moved);
        assert!(!own.join("Work 3").exists());
        assert!(!own.join("Home 2").exists());
    }
    #[test]
    fn a_space_whose_folder_windows_could_know_by_another_name_is_copied_in_too() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let vault = dir.path().join("VAULT~1");
        let own = dir.path().join("Spaces");
        put_text(&vault.join("Work").join("Plans.md"), "# Plans");
        let taken = take_in_from(&vault, &own, &dir.path().join(TAKEN));
        assert_eq!((taken.moved.len(), taken.left.len()), (1, 0));
        assert_eq!(said_in(&own.join("Work").join("Plans.md")), "# Plans");
    }
    #[test]
    fn the_folder_in_documents_comes_home_whole_with_its_trash_and_stays_as_it_was() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let former = dir.path().join("Documents").join("Former");
        let data = dir.path().join("data");
        let own = data.join("Spaces");
        put_text(&former.join("Work").join("Plans.md"), "# Plans");
        put_text(&former.join(".trash").join("1-2").join("Gone.md"), "gone");
        put_text(
            &former.join(".orden").join("Notes").join(".from"),
            &former.join("Notes").to_string_lossy(),
        );
        put_text(&own.join("Else").join("Kept.md"), "of another time");
        put_text(&data.join(COMING).join("Work").join("Plans.md"), "cut short");
        put_text(&data.join(format!(".{COMING}.7-1.orden.tmp")).join("Half.md"), "cut short");
        assert_eq!(came_from(&own, &former), Ok(false));
        assert_eq!(whole_into(&former, &own), Ok(Some(data.join("Spaces 2"))));
        assert_eq!(came_from(&own, &former), Ok(true));
        assert_eq!(said_in(&own.join("Work").join("Plans.md")), "# Plans");
        assert_eq!(said_in(&own.join(".trash").join("1-2").join("Gone.md")), "gone");
        assert_eq!(
            said_in(&own.join(".orden").join("Notes").join(".from")),
            own.join("Notes").to_string_lossy()
        );
        assert_eq!(said_in(&former.join("Work").join("Plans.md")), "# Plans");
        assert_eq!(said_in(&data.join("Spaces 2").join("Else").join("Kept.md")), "of another time");
        assert_eq!(fs::read_dir(&data).expect("the data").count(), 2);
    }
    #[test]
    fn a_folder_that_cannot_come_whole_does_not_come_at_all() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let former = dir.path().join("Former");
        let own = dir.path().join("data").join("Spaces");
        put_text(&former.join("Home").join("List.md"), "- milk");
        put_text(&former.join("Work").join("Plans.md"), "# Plans");
        put_text(&own.join("Else").join("Kept.md"), "of another time");
        let taken = SPACES_TAKEN.at(&former);
        fs::create_dir_all(&taken).expect("a folder where the copy says where it came from");
        assert!(whole_into(&former, &own).is_err());
        assert_eq!(came_from(&own, &former), Ok(false));
        assert_eq!(said_in(&own.join("Else").join("Kept.md")), "of another time");
        assert!(!own.join("Work").exists());
        orden_base::carry::remove_empty(&taken).expect("the folder");
        put_text(&former.join("Work").join("Plans.md"), "# Newer plans");
        whole_into(&former, &own).expect("all of it");
        assert_eq!(said_in(&own.join("Work").join("Plans.md")), "# Newer plans");
    }
    #[test]
    fn words_written_into_the_copy_are_never_taken_away() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let former = dir.path().join("Former");
        let data = dir.path().join("data");
        let own = data.join("Spaces");
        put_text(&former.join("Work").join("Plans.md"), "# Plans");
        whole_into(&former, &own).expect("all of it");
        orden_base::kept::delete_own_file(own.join("Work").join("Plans.md")).expect("the note");
        put_text(&own.join("Work").join("Plans.md"), "# Written since");
        whole_into(&former, &own).expect("all of it");
        let aside = data.join("Spaces 2").join("Work").join("Plans.md");
        assert_eq!(said_in(&aside), "# Written since");
    }
    #[test]
    fn a_note_that_is_only_in_the_cloud_is_known_before_anything_is_copied() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let work = dir.path().join("Work");
        put_text(&work.join("Here.md"), "here");
        assert!(not_here(dir.path()).is_empty());
        put_text(&work.join(".Away.md.icloud"), "bplist00 Away.md");
        put_text(&work.join(".Mine.md.icloud"), "a file of my own");
        assert_eq!(not_here(dir.path()), vec![work.join("Away.md")]);
    }
    #[test]
    fn a_kept_space_comes_whole_and_the_folder_it_was_made_of_does_not() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let outside = dir.path().join("Elsewhere");
        let own = dir.path().join("Spaces");
        let record = dir.path().join(TAKEN);
        let made_of = outside.join("Notes");
        put_text(&made_of.join("a.md"), "the folder it was");
        let kept = outside.join(".orden").join("Notes");
        put_text(&kept.join("Notes"), "");
        put_text(&kept.join(".index.0.json"), "{}");
        put_text(&kept.join(".from"), &made_of.to_string_lossy());
        put_text(&outside.join(".orden").join("Half").join(".converting"), "");
        let taken = take_in_from(&outside, &own, &record);
        let path = |at: &Path| at.to_string_lossy().to_string();
        assert_eq!(
            taken.moved,
            vec![Moved {
                from: path(&kept.join("Notes")),
                to: path(&own.join(".orden").join("Notes").join("Notes")),
            }]
        );
        assert_eq!(said_in(&own.join(".orden").join("Notes").join(".index.0.json")), "{}");
        assert!(!own.join("Notes").exists());
        assert!(!own.join(".orden").join("Half").exists());
    }
}
