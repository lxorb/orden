use serde::Serialize;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager as _};

use orden_base::carry::entries_of;
use orden_base::clock;
use orden_base::one_app::DataFolder;
use orden_base::paths::{
    self, cannot, config_dir, data_dir, folded, kept_folder, lies, made, made_private, space_root,
    spaces_dir, write_atomically, Place, HIGHLIGHTS, ORIGIN,
};
use orden_base::{logs, pours};

const KEEP: usize = 40;
#[derive(Serialize)]
pub struct Snapshot {
    taken_at: u64,
    size: u64,
    path: String,
}
const OLD_SOURCE: &str = "by";
#[tauri::command(async)]
pub fn snapshot_note(app: AppHandle, path: String, content: String) -> Result<(), String> {
    if content.trim().is_empty() {
        return Ok(());
    }
    keep_in(&history_root(&app, &path)?, &path, &content)
}
const WRITTEN_BY_HAND: [fn(&Path) -> bool; 8] = [
    paths::is_markdown,
    paths::is_canvas,
    paths::is_pages,
    paths::is_base,
    paths::is_chat,
    paths::is_term,
    paths::is_shortcut,
    |path| path.to_string_lossy().ends_with(HIGHLIGHTS),
];
pub fn finish_pours(app: &AppHandle) {
    if app.try_state::<DataFolder>().is_some_and(|folder| folder.unheld().is_some()) {
        return;
    }
    let keeper = app.clone();
    let keep = move |target: &Path, bytes: &[u8]| {
        let by_hand = WRITTEN_BY_HAND.iter().any(|is| is(target));
        if let (true, Ok(words)) = (by_hand, std::str::from_utf8(bytes)) {
            let path = target.to_string_lossy().into_owned();
            snapshot_note(keeper.clone(), path, words.to_owned())?;
        }
        Ok(space_root(&spaces_dir(&keeper)?, target))
    };
    let started = data_dir(app).and_then(|data| pours::start(&data, Box::new(keep)));
    if let Err(error) = started {
        logs::say(app, "warn", &error);
    }
    for own in [config_dir(app), data_dir(app)].into_iter().flatten() {
        pours::finish(&pours::left_in(&own));
    }
    let elsewhere = || pours::finish(&pours::left(|_| true));
    let spawned = std::thread::Builder::new().name("cut saves".into()).spawn(elsewhere);
    if let Err(error) = spawned {
        logs::say(app, "warn", &format!("cut saves wait for their space to be scanned: {error}"));
    }
}
fn keep_in(dir: &Path, path: &str, content: &str) -> Result<(), String> {
    let mut existing = snapshot_files(dir)?;
    if let Some(last) = existing.last() {
        if fs::read_to_string(last).is_ok_and(|body| body == content) {
            return Ok(());
        }
    }
    let mut taken_at = clock::now();
    while dir.join(format!("{taken_at}.md")).exists() {
        taken_at += 1;
    }
    let origin = dir.join(ORIGIN);
    if fs::read_to_string(&origin).ok().as_deref() != Some(path) {
        write_atomically(&origin, path.as_bytes())?;
    }
    let file = dir.join(format!("{taken_at}.md"));
    write_atomically(&file, content.as_bytes())?;
    existing = snapshot_files(dir)?;
    if existing.len() > KEEP {
        for old in &existing[..existing.len() - KEEP] {
            drop_version(old);
        }
    }
    Ok(())
}
fn drop_version(snapshot: &Path) -> bool {
    let _ = fs::remove_file(snapshot.with_extension(OLD_SOURCE));
    fs::remove_file(snapshot).is_ok()
}
#[tauri::command(async)]
pub fn list_snapshots(app: AppHandle, path: String) -> Result<Vec<Snapshot>, String> {
    listed(&history_root(&app, &path)?)
}
fn listed(dir: &Path) -> Result<Vec<Snapshot>, String> {
    let mut snapshots: Vec<Snapshot> = snapshot_files(dir)?
        .into_iter()
        .filter_map(|file| {
            let taken_at = moment(&file)?;
            Some(Snapshot {
                taken_at,
                size: fs::metadata(&file).map_or(0, |one| one.len()),
                path: file.to_string_lossy().to_string(),
            })
        })
        .collect();
    snapshots.reverse();
    Ok(snapshots)
}
const HOUR: u64 = 60 * 60 * 1000;
const DAY: u64 = 24 * HOUR;
fn stale(taken: &[u64], now: u64, days: u64) -> Vec<u64> {
    let mut newest_first: Vec<u64> = taken.to_vec();
    newest_first.sort_unstable_by(|a, b| b.cmp(a));
    let mut stale = Vec::new();
    let mut hours_kept = HashSet::new();
    let retention = days.saturating_mul(DAY);
    for at in newest_first {
        let age = now.saturating_sub(at);
        if age > retention || (age > DAY && !hours_kept.insert(at / HOUR)) {
            stale.push(at);
        }
    }
    stale
}
#[tauri::command(async)]
pub fn purge_snapshots(app: AppHandle, days: u64) -> Result<usize, String> {
    let root = history_dir(&app)?;
    let Ok(entries) = fs::read_dir(&root) else {
        return Ok(0);
    };
    let now = clock::now();
    let mut dropped = 0;
    for note in entries.flatten().map(|entry| entry.path()) {
        let Ok(files) = snapshot_files(&note) else {
            continue;
        };
        let taken: Vec<u64> = files.iter().filter_map(|file| moment(file)).collect();
        for at in stale(&taken, now, days) {
            if drop_version(&note.join(format!("{at}.md"))) {
                dropped += 1;
            }
        }
        if snapshot_files(&note).is_ok_and(|left| left.is_empty()) {
            let _ = fs::remove_file(note.join(ORIGIN));
            let _ = fs::remove_dir(&note);
        }
    }
    Ok(dropped)
}
#[tauri::command(async)]
pub fn rehome_snapshots(app: AppHandle, from: String, to: String) -> Result<usize, String> {
    Ok(rehome_in(&history_dir(&app)?, &from, &to))
}
fn rehome_in(root: &Path, from: &str, to: &str) -> usize {
    let Ok(entries) = fs::read_dir(root) else {
        return 0;
    };
    let mut moved = 0;
    for note in entries.flatten().map(|entry| entry.path()) {
        let Ok(was) = fs::read_to_string(note.join(ORIGIN)) else {
            continue;
        };
        let Some(rest) = was.strip_prefix(from) else {
            continue;
        };
        if !rest.is_empty() && !rest.starts_with(['/', '\\']) {
            continue;
        }
        let now = format!("{to}{rest}");
        let there = kept_folder(root, &now);
        if there.exists() {
            if joined(&note, &there) {
                moved += 1;
            }
            continue;
        }
        if orden_base::carry::rename_new(&note, &there).is_ok() {
            let _ = write_atomically(&there.join(ORIGIN), now.as_bytes());
            moved += 1;
        }
    }
    moved
}
fn joined(note: &Path, there: &Path) -> bool {
    let Ok(versions) = entries_of(note) else {
        return false;
    };
    for version in versions.iter().map(fs::DirEntry::path) {
        let Some(name) = version.file_name() else {
            continue;
        };
        if name == OsStr::new(ORIGIN) {
            continue;
        }
        let _ = orden_base::carry::rename_new(&version, &there.join(name));
    }
    let emptied = entries_of(note)
        .is_ok_and(|left| left.iter().all(|entry| entry.file_name() == OsStr::new(ORIGIN)));
    emptied && fs::remove_dir_all(note).is_ok()
}
fn moment(file: &Path) -> Option<u64> {
    file.file_stem().and_then(OsStr::to_str).and_then(|stem| stem.parse::<u64>().ok())
}
#[tauri::command(async)]
pub fn read_snapshot(app: AppHandle, path: String) -> Result<String, String> {
    let kept = folded(Path::new(&path));
    match lies(&history_dir(&app)?, &kept) {
        Place::In => fs::read_to_string(&kept).map_err(|error| cannot("read", &kept, &error)),
        Place::Out | Place::Unsure => Err(format!("{path} is not a kept version of a note")),
    }
}
fn history_dir(app: &AppHandle) -> Result<PathBuf, String> {
    made_private(config_dir(app)?.join("history"))
}
fn history_root(app: &AppHandle, note_path: &str) -> Result<PathBuf, String> {
    let dir = kept_folder(&history_dir(app)?, note_path);
    made(&dir)?;
    Ok(dir)
}
fn snapshot_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files: Vec<PathBuf> = entries_of(dir)
        .map_err(|error| cannot("read", dir, &error))?
        .iter()
        .map(fs::DirEntry::path)
        .filter(|path| path.extension().and_then(OsStr::to_str) == Some("md"))
        .collect();
    files.sort();
    Ok(files)
}
#[cfg(test)]
mod tests {
    use super::{keep_in, listed, rehome_in, snapshot_files, stale, DAY, HOUR, KEEP};
    use orden_base::paths::{folder_key, ORIGIN};
    use std::fs;

    const OLD: &str = "/var/mobile/Containers/Data/Application/03742EE0/Documents/Orden";
    const NEW: &str = "/var/mobile/Containers/Data/Application/853E8E51/Documents/Orden";
    fn kept_at(root: &std::path::Path, note: &str) -> std::path::PathBuf {
        let dir = root.join(folder_key(note));
        fs::create_dir_all(&dir).expect("a history folder");
        orden_base::paths::put(dir.join(ORIGIN), note).expect("its origin");
        orden_base::paths::put(dir.join("1773500400000.md"), "a version").expect("a version");
        dir
    }
    #[test]
    fn a_history_follows_its_note_when_the_spaces_folder_moves() {
        let root = tempfile::tempdir().expect("a temp folder");
        let before = kept_at(root.path(), &format!("{OLD}/Notes/Read me.md"));
        assert_eq!(rehome_in(root.path(), OLD, NEW), 1);
        let now = format!("{NEW}/Notes/Read me.md");
        let after = root.path().join(folder_key(&now));
        assert!(!before.exists());
        assert_eq!(fs::read_to_string(after.join(ORIGIN)).expect("the origin"), now);
        assert!(after.join("1773500400000.md").exists());
    }
    #[test]
    fn a_history_follows_its_note_when_the_note_is_renamed() {
        let root = tempfile::tempdir().expect("a temp folder");
        let was = format!("{OLD}/Notes/Draft.md");
        let before = kept_at(root.path(), &was);
        let beside = kept_at(root.path(), &format!("{OLD}/Notes/Draft.md 2"));
        let now = format!("{OLD}/Notes/Diary.md");
        assert_eq!(rehome_in(root.path(), &was, &now), 1);
        assert!(!before.exists());
        assert!(beside.exists());
        assert!(root.path().join(folder_key(&now)).join("1773500400000.md").exists());
    }
    #[test]
    fn a_history_outside_the_old_folder_stays_where_it_is() {
        let root = tempfile::tempdir().expect("a temp folder");
        let beside = kept_at(root.path(), &format!("{OLD}2/Notes/a.md"));
        let elsewhere = kept_at(root.path(), "/somewhere/else/a.md");
        assert_eq!(rehome_in(root.path(), OLD, NEW), 0);
        assert!(beside.exists());
        assert!(elsewhere.exists());
    }
    #[test]
    fn a_history_already_kept_at_the_new_path_is_not_written_over() {
        let root = tempfile::tempdir().expect("a temp folder");
        let before = kept_at(root.path(), &format!("{OLD}/Notes/a.md"));
        let already = kept_at(root.path(), &format!("{NEW}/Notes/a.md"));
        assert_eq!(rehome_in(root.path(), OLD, NEW), 0);
        assert!(before.exists());
        assert!(already.exists());
        assert_eq!(
            fs::read_to_string(already.join("1773500400000.md")).expect("its version"),
            "a version"
        );
    }
    #[test]
    fn a_history_joins_one_already_kept_at_the_new_path() {
        let root = tempfile::tempdir().expect("a temp folder");
        let before = kept_at(root.path(), &format!("{OLD}/Notes/a.md"));
        orden_base::paths::put(before.join("1773500500000.md"), "a later version")
            .expect("a version");
        fs::remove_file(before.join("1773500400000.md")).expect("one version only");
        let already = kept_at(root.path(), &format!("{NEW}/Notes/a.md"));
        assert_eq!(rehome_in(root.path(), OLD, NEW), 1);
        assert!(!before.exists());
        assert!(already.join("1773500400000.md").exists());
        assert_eq!(
            fs::read_to_string(already.join("1773500500000.md")).expect("the moved version"),
            "a later version"
        );
    }
    const NOW: u64 = 1_773_500_400_000;
    fn kept(taken: &[u64], days: u64) -> Vec<u64> {
        let dropped = stale(taken, NOW, days);
        taken.iter().copied().filter(|at| !dropped.contains(at)).collect()
    }
    #[test]
    fn the_sweep_keeps_the_last_day_and_an_hour_apart_until_the_retention() {
        let today = [NOW - 60_000, NOW - 120_000, NOW - HOUR, NOW - DAY + 1];
        assert!(stale(&today, NOW, 7).is_empty());
        let old = NOW - 8 * DAY;
        assert_eq!(stale(&[old], NOW, 7), vec![old]);
        assert!(stale(&[old], NOW, 30).is_empty());
        let hour = NOW - 2 * DAY;
        let versions = [hour, hour + 10 * 60_000, hour + 20 * 60_000];
        assert_eq!(kept(&versions, 7), vec![hour + 20 * 60_000]);
        let start = NOW - 3 * DAY;
        let versions: Vec<u64> = (0..24 * 60).map(|minute| start + minute * 60_000).collect();
        assert_eq!(versions.len(), 1440);
        assert_eq!(kept(&versions, 7).len(), 24);
        assert!(stale(&[], NOW, 7).is_empty());
        let versions = [NOW - 60_000, NOW - 8 * DAY, NOW - 400 * DAY];
        assert!(stale(&versions, NOW, 1 << 54).is_empty());
        assert!(stale(&versions, NOW, u64::MAX).is_empty());
    }
    #[test]
    fn a_version_names_no_agent_even_one_an_older_app_named() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        keep_in(here, "/notes/a.md", "before the agent").expect("kept");
        let first = snapshot_files(here).expect("the files").remove(0);
        orden_base::paths::put(first.with_extension("by"), "Claude Code").expect("an old name");
        keep_in(here, "/notes/a.md", "saved").expect("a save");
        let said = serde_json::to_string(&listed(here).expect("read")).expect("the listing");
        assert!(!said.contains("Claude Code"));
        assert!(!said.contains("source"));
    }
    #[test]
    fn the_names_older_apps_kept_beside_versions_go_with_them() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        keep_in(here, "/notes/a.md", "first").expect("kept");
        let first = snapshot_files(here).expect("the files").remove(0);
        orden_base::paths::put(first.with_extension("by"), "Claude Code").expect("an old name");
        for at in 0..KEEP {
            keep_in(here, "/notes/a.md", &format!("save {at}")).expect("a save");
        }
        let left = fs::read_dir(here)
            .expect("the folder")
            .flatten()
            .filter(|entry| entry.path().extension().is_some_and(|one| one == "by"))
            .count();
        assert_eq!(left, 0);
        assert_eq!(listed(here).expect("read").len(), KEEP);
    }
    #[test]
    fn snapshots_come_back_oldest_first_and_nothing_else_does() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        orden_base::paths::put(here.join("1700000000002.md"), "second").expect("a snapshot");
        orden_base::paths::put(here.join("1700000000001.md"), "first").expect("an older snapshot");
        orden_base::paths::put(here.join("origin.txt"), "/notes/a.md").expect("the origin");
        let files = snapshot_files(here).expect("the files");
        let names: Vec<String> = files
            .iter()
            .filter_map(|path| path.file_name())
            .map(|name| name.to_string_lossy().to_string())
            .collect();
        assert_eq!(names, ["1700000000001.md", "1700000000002.md"]);
    }
}
