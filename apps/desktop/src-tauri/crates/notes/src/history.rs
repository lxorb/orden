use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, MutexGuard};
use tauri::{AppHandle, Manager as _};

use orden_base::carry::{entries_of, rename_new};
use orden_base::clock;
use orden_base::kept::delete_own_file;
use orden_base::lane::off_the_runtime;
use orden_base::one_app::DataFolder;
use orden_base::paths::{
    cannot, config_dir, data_dir, fnv1a, folded, folder_key, if_there, kept_folder, lies_in, made,
    made_private, space_root, spaces_dir, write_atomically, HIGHLIGHTS, ORIGIN,
};
use orden_base::{logs, pours, Slow};

use crate::tree::written_here;

const KEEP: usize = 40;
type Seen = HashMap<PathBuf, String>;
static SEEN: LazyLock<Slow<Seen>> = LazyLock::new(Slow::default);
const NOTES: usize = 64;
static KEEPING: [Slow<()>; NOTES] = [const { Slow::new(()) }; NOTES];
fn one_held(path: &str) -> Option<MutexGuard<'static, ()>> {
    let at = usize::try_from(fnv1a(folder_key(path).as_bytes()) % NOTES as u64).ok()?;
    KEEPING.get(at).map(Slow::slowly)
}
fn all_held() -> Vec<MutexGuard<'static, ()>> {
    KEEPING.iter().map(Slow::slowly).collect()
}
#[derive(Serialize)]
pub struct Snapshot {
    taken_at: u64,
    size: u64,
    path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    ai: Option<String>,
}
const OLD_SOURCE: &str = "by";
const AI: &str = "ai";
#[tauri::command]
pub async fn snapshot_note(
    app: AppHandle,
    path: String,
    content: String,
    ai: Option<String>,
) -> Result<(), String> {
    off_the_runtime(move || keep_from(&history_dir(&app)?, &path, &content, ai.as_deref())).await
}
pub fn finish_pours(app: &AppHandle) {
    if app.try_state::<DataFolder>().is_some_and(|folder| folder.unheld().is_some()) {
        return;
    }
    let keeper = app.clone();
    let keep = move |target: &Path, bytes: &[u8]| {
        let path = target.to_string_lossy().into_owned();
        let by_hand = written_here(target) || path.ends_with(HIGHLIGHTS);
        if let (true, Ok(words)) = (by_hand, std::str::from_utf8(bytes)) {
            keep_in(&history_dir(&keeper)?, &path, words)?;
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
pub(crate) fn keep_in(root: &Path, path: &str, content: &str) -> Result<(), String> {
    keep_from(root, path, content, None)
}
fn keep_from(root: &Path, path: &str, content: &str, ai: Option<&str>) -> Result<(), String> {
    if content.trim().is_empty() {
        return Ok(());
    }
    let mark = |kept: &Path| {
        ai.map_or(Ok(()), |ai| write_atomically(&kept.with_extension(AI), ai.as_bytes()))
    };
    let _one = one_held(path);
    let dir = &home_of(root, path)?;
    let mut existing = snapshot_files(dir)?;
    let last = existing.last();
    let same = |one: &&PathBuf| fs::read_to_string(one).is_ok_and(|body| body == content);
    if let Some(last) = last.filter(same) {
        return mark(last);
    }
    let after = last.and_then(|one| moment(one)).map_or(0, |at| at.saturating_add(1));
    let taken_at = clock::now().max(after);
    if address(dir).ok().flatten().as_deref() != Some(path) {
        SEEN.slowly().remove(dir);
        write_atomically(&dir.join(ORIGIN), path.as_bytes())?;
    }
    let file = dir.join(format!("{taken_at}.md"));
    write_atomically(&file, content.as_bytes())?;
    mark(&file)?;
    existing = snapshot_files(dir)?;
    if existing.len() > KEEP {
        for old in &existing[..existing.len() - KEEP] {
            drop_version(old);
        }
    }
    Ok(())
}
fn drop_version(snapshot: &Path) -> bool {
    for beside in [OLD_SOURCE, AI] {
        let _ = delete_own_file(snapshot.with_extension(beside));
    }
    delete_own_file(snapshot).is_ok()
}
#[tauri::command(async)]
pub fn list_snapshots(app: AppHandle, path: String) -> Result<Vec<Snapshot>, String> {
    listed(&history_dir(&app)?, &path)
}
pub(crate) fn listed(root: &Path, path: &str) -> Result<Vec<Snapshot>, String> {
    let _all = all_held();
    let mut seen = SEEN.slowly();
    let place = kept_folder(root, path);
    let mut snapshots = Vec::new();
    for home in homes(root)? {
        let mine = is_of(&known(&mut seen, &home), path);
        if !mine.unwrap_or_else(|| home == place && home.is_dir()) {
            continue;
        }
        snapshots.extend(snapshot_files(&home)?.into_iter().filter_map(|file| {
            Some(Snapshot {
                taken_at: moment(&file)?,
                size: fs::metadata(&file).map_or(0, |one| one.len()),
                path: file.to_string_lossy().to_string(),
                ai: fs::read_to_string(file.with_extension(AI)).ok(),
            })
        }));
    }
    snapshots.sort_by_key(|one| one.taken_at);
    let mut after = 0;
    for one in &mut snapshots {
        one.taken_at = one.taken_at.max(after);
        after = one.taken_at.saturating_add(1);
    }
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
    let _all = all_held();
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
            let _ = delete_own_file(note.join(ORIGIN));
            let _ = orden_base::carry::remove_empty(note);
        }
    }
    Ok(dropped)
}
#[tauri::command(async)]
pub fn rehome_snapshots(app: AppHandle, moves: Vec<Went>) -> Result<usize, String> {
    rehome_in(&history_dir(&app)?, &moves)
}
#[derive(Deserialize)]
pub struct Went {
    pub(crate) from: String,
    pub(crate) to: String,
}
pub(crate) fn rehome_in(root: &Path, moves: &[Went]) -> Result<usize, String> {
    let _all = all_held();
    SEEN.slowly().clear();
    let said = |home: &PathBuf| {
        address(home).unwrap_or_else(|error| {
            logs::note("warn", &error);
            None
        })
    };
    let mut all: Vec<(PathBuf, String)> =
        homes(root)?.into_iter().filter_map(|home| said(&home).map(|was| (home, was))).collect();
    for (done, went) in moves.iter().enumerate() {
        let mut left = Ok(());
        for (home, was) in &mut all {
            let Some(now) = readdressed(was, went) else { continue };
            if let Err(error) = write_atomically(&home.join(ORIGIN), now.as_bytes()) {
                left = Err(error);
                continue;
            }
            let there = kept_folder(root, &now);
            if rename_new(home, &there).is_ok() {
                *home = there;
            }
            *was = now;
        }
        match left {
            Err(error) if done == 0 => return Err(error),
            Err(error) => {
                logs::note("warn", &error);
                return Ok(done);
            }
            Ok(()) => {}
        }
    }
    Ok(moves.len())
}
fn readdressed(was: &str, Went { from, to }: &Went) -> Option<String> {
    let below = |rest: &&str| rest.is_empty() || rest.starts_with(['/', '\\']);
    was.strip_prefix(from.as_str()).filter(below).map(|rest| format!("{to}{rest}"))
}
type Address = Result<Option<String>, String>;
fn address(home: &Path) -> Address {
    let origin = home.join(ORIGIN);
    if_there(&origin, fs::read_to_string(&origin)).map_err(|error| cannot("read", &origin, &error))
}
fn known(seen: &mut Seen, home: &Path) -> Address {
    if let Some(said) = seen.get(home) {
        return Ok(Some(said.clone()));
    }
    let said = address(home)?;
    seen.extend(said.iter().map(|one| (home.to_owned(), one.clone())));
    Ok(said)
}
fn is_of(said: &Address, path: &str) -> Option<bool> {
    match said {
        Ok(said) => said.as_ref().map(|said| folder_key(said) == folder_key(path)),
        Err(_) => Some(false),
    }
}
fn homes(root: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = entries_of(root).map_err(|error| cannot("read", root, &error))?;
    Ok(entries.iter().map(fs::DirEntry::path).collect())
}
fn home_of(root: &Path, path: &str) -> Result<PathBuf, String> {
    let mut home = kept_folder(root, path);
    for beside in 1_u32.. {
        if !home.exists() || is_of(&address(&home), path).unwrap_or_else(|| home.is_dir()) {
            break;
        }
        home = root.join(format!("{}-{beside}", folder_key(path)));
    }
    made(&home)?;
    Ok(home)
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
    if !lies_in(root, &kept) {
        return Err(format!("{path} is not a kept version of a note"));
    }
    fs::read_to_string(&kept).map_err(|error| cannot("read", &kept, &error))
}
fn history_dir(app: &AppHandle) -> Result<PathBuf, String> {
    made_private(config_dir(app)?.join("history"))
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
    use super::*;
    use orden_base::paths::put;

    const A: &str = "/notes/a.md";
    const B: &str = "/notes/b.md";
    const C: &str = "/notes/c.md";
    fn version(root: &Path, note: &str, at: u64) {
        let home = home_of(root, note).expect("a history");
        put(home.join(format!("{at}.md")), format!("{note} {at}")).expect("a version");
    }
    fn went(from: &str, to: &str) -> Went {
        Went { from: from.to_owned(), to: to.to_owned() }
    }
    fn words(root: &Path, note: &str) -> Vec<String> {
        let kept = listed(root, note).expect("the listing");
        assert!(kept.is_sorted_by(|one, next| one.taken_at > next.taken_at));
        kept.iter().map(|one| version_in(root, &one.path).expect("a version")).collect()
    }
    #[test]
    fn versions_stand_in_the_order_they_were_kept_whatever_the_clock_says() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (root, later) = (dir.path(), clock::now() + DAY);
        keep_in(root, A, "first").expect("kept");
        version(root, A, later);
        keep_in(root, A, "last").expect("kept");
        assert_eq!(words(root, A), ["last", &format!("{A} {later}"), "first"]);
        std::thread::scope(|all| {
            for at in 0..8 {
                all.spawn(move || keep_in(root, A, &at.to_string()).expect("kept"));
            }
        });
        assert_eq!(words(root, A).len(), 11);
    }
    #[test]
    fn a_history_goes_with_its_note_whatever_stands_where_its_folder_would_go() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let root = dir.path();
        keep_in(root, A, "one").expect("kept");
        version(root, A, 7);
        put(kept_folder(root, C), "in the way").expect("a file");
        assert_eq!(rehome_in(root, &[went(A, C)]), Ok(1));
        assert_eq!(words(root, A), [""; 0]);
        keep_in(root, A, "new").expect("kept");
        version(root, C, 7);
        keep_in(root, C, "two").expect("kept");
        assert_eq!(words(root, A), ["new"]);
        assert_eq!(rehome_in(root, &[went(C, B)]), Ok(1));
        assert_eq!((words(root, B).len(), words(root, C).len()), (4, 0));
        assert!([A, C].iter().all(|note| words(root, B)[2..].contains(&format!("{note} 7"))));
        assert_eq!(rehome_in(root, &[went("/notes", "/moved")]), Ok(1));
        assert_eq!((words(root, "/moved/a.md").len(), words(root, "/moved/b.md").len()), (1, 4));
    }
    #[test]
    fn moves_told_at_once_end_as_they_do_one_by_one() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let root = dir.path();
        keep_in(root, A, "one").expect("kept");
        keep_in(root, B, "two").expect("kept");
        let swapped = [went(A, C), went(B, A), went(C, B), went("/notes", "/moved")];
        assert_eq!(rehome_in(root, &swapped), Ok(4));
        assert_eq!(
            (words(root, "/moved/a.md"), words(root, "/moved/b.md")),
            (vec!["two".into()], vec!["one".into()])
        );
    }
    #[test]
    #[cfg(unix)]
    fn moves_told_at_once_stop_at_the_first_whose_history_stays() {
        use std::os::unix::fs::PermissionsExt as _;
        let dir = tempfile::tempdir().expect("a temp folder");
        let root = dir.path();
        keep_in(root, A, "one").expect("kept");
        keep_in(root, B, "two").expect("kept");
        let held = kept_folder(root, B);
        let mode = |mode| {
            std::fs::set_permissions(&held, std::fs::Permissions::from_mode(mode)).expect("a mode");
        };
        let moves =
            [went(A, "/notes/x.md"), went(B, "/notes/y.md"), went("/notes/x.md", "/notes/z.md")];
        mode(0o555);
        assert_eq!(rehome_in(root, &moves), Ok(1));
        assert!(rehome_in(root, &moves[1..]).is_err());
        mode(0o755);
        assert_eq!(
            (words(root, B), words(root, "/notes/x.md")),
            (vec!["two".into()], vec!["one".into()])
        );
        assert_eq!(rehome_in(root, &moves[1..]), Ok(2));
        assert_eq!(
            (words(root, "/notes/y.md"), words(root, "/notes/z.md")),
            (vec!["two".into()], vec!["one".into()])
        );
    }
    #[test]
    fn a_history_whose_address_cannot_be_read_is_given_to_no_note() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let root = dir.path();
        let place = kept_folder(root, A);
        std::fs::create_dir_all(place.join(ORIGIN)).expect("an address nobody can read");
        put(place.join("7.md"), "of another note").expect("a version");
        keep_in(root, A, "mine").expect("kept");
        assert_eq!(words(root, A), ["mine"]);
        assert_eq!(rehome_in(root, &[went(A, B)]), Ok(1));
        assert_eq!((words(root, A).len(), words(root, B)), (0, vec!["mine".to_owned()]));
        assert!(place.join("7.md").exists());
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
    fn the_ai_that_wrote_a_version_is_told_with_it_and_every_name_beside_it_goes_with_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let root = dir.path();
        keep_in(root, A, "first").expect("kept");
        keep_from(root, A, "first", Some("Claude")).expect("marked");
        let kept = listed(root, A).expect("the listing").remove(0);
        assert_eq!(kept.ai.as_deref(), Some("Claude"));
        let beside = PathBuf::from(kept.path).with_extension(OLD_SOURCE);
        put(&beside, "an agent").expect("an old name");
        for at in 0..KEEP {
            keep_in(root, A, &format!("save {at}")).expect("a save");
        }
        assert!(!beside.exists() && !beside.with_extension(AI).exists());
        assert_eq!(words(root, A).len(), KEEP);
    }
}
