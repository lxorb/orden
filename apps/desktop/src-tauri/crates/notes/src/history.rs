use serde::Serialize;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager as _};

use orden_base::carry::{entries_of, rename_new};
use orden_base::clock;
use orden_base::one_app::DataFolder;
use orden_base::paths::{
    self, cannot, config_dir, data_dir, folded, kept_folder, lies, made, made_private, space_root,
    spaces_dir, write_atomically, Place, HIGHLIGHTS, ORIGIN,
};
use orden_base::{logs, pours, Held as _};

const KEEP: usize = 40;
static KEEPING: Mutex<()> = Mutex::new(());
#[derive(Serialize)]
pub struct Snapshot {
    taken_at: u64,
    size: u64,
    path: String,
}
const OLD_SOURCE: &str = "by";
#[tauri::command(async)]
pub fn snapshot_note(app: AppHandle, path: String, content: String) -> Result<(), String> {
    keep_in(&versions_of(&history_dir(&app)?, &path)?, &path, &content)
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
    let going = data_dir(app).and_then(orden_base::carry::finish_deletes);
    for error in [started, going].into_iter().filter_map(Result::err) {
        logs::say(app, "warn", &error);
    }
    for own in [config_dir(app), data_dir(app)].into_iter().flatten() {
        pours::finish(&pours::left_in(&own));
    }
    orden_base::lane::aside(|| pours::finish(&pours::left(|_| true)));
}
pub(crate) fn keep_in(dir: &Path, path: &str, content: &str) -> Result<(), String> {
    if content.trim().is_empty() {
        return Ok(());
    }
    let _one = KEEPING.held();
    let mut existing = snapshot_files(dir)?;
    let last = existing.last();
    if last.is_some_and(|one| fs::read_to_string(one).is_ok_and(|body| body == content)) {
        return Ok(());
    }
    let after = last.and_then(|one| moment(one)).map_or(0, |at| at.saturating_add(1));
    let taken_at = clock::now().max(after);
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
    listed(&versions_of(&history_dir(&app)?, &path)?)
}
pub(crate) fn listed(dir: &Path) -> Result<Vec<Snapshot>, String> {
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
fn stale(histories: &[Vec<u64>], days: u64) -> Vec<Vec<u64>> {
    let mut order: Vec<u64> = histories.iter().flatten().map(|at| at / DAY).collect();
    order.sort_unstable_by(|a, b| b.cmp(a));
    order.dedup();
    let nth = |at: u64| usize::try_from(at).ok().and_then(|at| order.get(at)).copied().unwrap_or(0);
    let (whole, oldest) = (nth(1), nth(days));
    let mut going = histories.to_vec();
    for taken in &mut going {
        let mut hours = HashSet::new();
        taken.sort_unstable_by(|a, b| b.cmp(a));
        taken.retain(|at| at / DAY < oldest || (!hours.insert(at / HOUR) && at / DAY < whole));
    }
    going
}
#[tauri::command(async)]
pub fn purge_snapshots(app: AppHandle, days: u64) -> Result<usize, String> {
    let root = history_dir(&app)?;
    let _one = KEEPING.held();
    let notes: Vec<PathBuf> =
        fs::read_dir(&root).into_iter().flatten().flatten().map(|entry| entry.path()).collect();
    let taken = |note: &PathBuf| {
        let files = snapshot_files(note).unwrap_or_default();
        files.iter().filter_map(|file| moment(file)).collect()
    };
    let histories: Vec<Vec<u64>> = notes.iter().map(taken).collect();
    let mut dropped = 0;
    for (note, going) in notes.iter().zip(stale(&histories, days)) {
        for at in going {
            dropped += usize::from(drop_version(&note.join(format!("{at}.md"))));
        }
        if snapshot_files(note).is_ok_and(|left| left.is_empty()) {
            let _ = fs::remove_file(note.join(ORIGIN));
            let _ = fs::remove_dir(note);
        }
    }
    Ok(dropped)
}
#[tauri::command(async)]
pub fn rehome_snapshots(app: AppHandle, from: String, to: String) -> Result<usize, String> {
    rehome_in(&history_dir(&app)?, &from, &to)
}
pub(crate) fn rehome_in(root: &Path, from: &str, to: &str) -> Result<usize, String> {
    let (mut moved, mut left) = (0, 0);
    for note in entries_of(root).map_err(|error| cannot("read", root, &error))? {
        let note = note.path();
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
        let whole = there == note || rename_new(&note, &there).is_ok();
        let named = there.exists() && write_atomically(&there.join(ORIGIN), now.as_bytes()).is_ok();
        if named && (whole || joined(&note, &there)) {
            moved += 1;
        } else {
            left += 1;
        }
    }
    if left > 0 {
        return Err(format!("{left} of the histories kept for {from} are still there"));
    }
    Ok(moved)
}
fn joined(note: &Path, there: &Path) -> bool {
    for version in snapshot_files(note).unwrap_or_default() {
        let Some(mut at) = moment(&version) else {
            continue;
        };
        let mut to = there.join(format!("{at}.md"));
        while rename_new(&version, &to).is_err() && to.exists() {
            at += 1;
            to = there.join(format!("{at}.md"));
        }
    }
    snapshot_files(note).is_ok_and(|left| left.is_empty())
        && orden_base::carry::delete(note).is_ok()
}
fn moment(file: &Path) -> Option<u64> {
    file.file_stem().and_then(OsStr::to_str).and_then(|stem| stem.parse::<u64>().ok())
}
#[tauri::command(async)]
pub fn read_snapshot(app: AppHandle, path: String) -> Result<String, String> {
    version_in(&history_dir(&app)?, &path)
}
pub(crate) fn version_in(root: &Path, path: &str) -> Result<String, String> {
    let kept = folded(Path::new(path));
    match lies(root, &kept) {
        Place::In => fs::read_to_string(&kept).map_err(|error| cannot("read", &kept, &error)),
        Place::Out | Place::Unsure => Err(format!("{path} is not a kept version of a note")),
    }
}
fn history_dir(app: &AppHandle) -> Result<PathBuf, String> {
    made_private(config_dir(app)?.join("history"))
}
pub(crate) fn versions_of(root: &Path, path: &str) -> Result<PathBuf, String> {
    let dir = kept_folder(root, path);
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
    use super::{
        clock, keep_in, kept_folder, listed, rehome_in, snapshot_files, stale, versions_of, DAY,
        KEEP,
    };
    use std::fs;
    use std::path::Path;

    #[test]
    fn versions_stand_in_the_order_they_were_kept_whatever_the_clock_or_another_note_says() {
        let root = tempfile::tempdir().expect("a temp folder");
        let [was, now] = ["/notes/a.md", "/notes/b.md"].map(|note| {
            let dir = versions_of(root.path(), note).expect("a history");
            let later = clock::now() + DAY;
            orden_base::paths::put(dir.join(format!("{later}.md")), note).expect("a version");
            keep_in(&dir, note, "words").expect("kept");
            dir
        });
        let words = |dir: &Path| {
            let files = snapshot_files(dir).expect("the files");
            files.iter().map(|one| fs::read_to_string(one).expect("it")).collect::<Vec<_>>()
        };
        assert_eq!(words(&was), ["/notes/a.md", "words"]);
        let taken = kept_folder(root.path(), "/notes/c.md");
        orden_base::paths::put(&taken, "in the way").expect("a file");
        assert!(rehome_in(root.path(), "/notes/a.md", "/notes/c.md").is_err());
        assert_eq!(words(&was), ["/notes/a.md", "words"]);
        let moments = [
            now.join("1000000000001.md"),
            was.join("1000000000001.md"),
            was.join("1000000000002.md"),
        ];
        for at in &moments {
            orden_base::paths::put(at, at.to_string_lossy().as_bytes()).expect("a version");
        }
        assert_eq!(rehome_in(root.path(), "/notes/a.md", "/notes/b.md"), Ok(1));
        assert_eq!(words(&now)[..3], moments.map(|at| at.to_string_lossy().into_owned()));
        assert_eq!(words(&now).len(), 7);
        assert!(!was.exists());
    }
    #[test]
    fn versions_kept_at_once_are_all_kept() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (here, later) = (dir.path(), clock::now() + DAY);
        orden_base::paths::put(here.join(format!("{later}.md")), "ahead").expect("a version");
        std::thread::scope(|all| {
            for at in 0..8 {
                all.spawn(move || keep_in(here, "/notes/a.md", &at.to_string()).expect("kept"));
            }
        });
        assert_eq!(snapshot_files(here).expect("the files").len(), 9);
    }
    #[test]
    fn the_sweep_drops_what_the_table_the_browser_is_held_to_says() {
        #[derive(serde::Deserialize)]
        struct Rules {
            sweeps: Vec<Sweep>,
        }
        #[derive(serde::Deserialize)]
        struct Sweep {
            keeps: String,
            days: u64,
            minutes: Vec<Vec<u64>>,
            goes: Vec<Vec<u64>>,
        }
        let table = include_str!("../../../../src/lib/web-backend/test/rules.json");
        for sweep in serde_json::from_str::<Rules>(table).expect("the table").sweeps {
            let [taken, goes] = [sweep.minutes, sweep.goes].map(|all| {
                all.iter()
                    .map(|one| one.iter().map(|at| at * 60_000).collect())
                    .collect::<Vec<Vec<u64>>>()
            });
            assert_eq!(stale(&taken, sweep.days), goes, "{}", sweep.keeps);
        }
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
