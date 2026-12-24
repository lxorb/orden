use orden_base::Held as _;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

#[cfg(target_os = "linux")]
#[path = "bin/freedesktop.rs"]
mod system;
#[cfg(target_os = "macos")]
#[path = "bin/finder.rs"]
mod system;
#[cfg(windows)]
#[path = "bin/recycled.rs"]
mod system;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, Hash)]
pub struct Ticket {
    pub path: String,
    pub back: String,
    pub at: u64,
}
static GIVEN: Mutex<Option<HashSet<Ticket>>> = Mutex::new(None);
fn given() -> MutexGuard<'static, Option<HashSet<Ticket>>> {
    GIVEN.held()
}
fn hand_out(ticket: Ticket) -> Ticket {
    given().get_or_insert_with(HashSet::new).insert(ticket.clone());
    ticket
}
fn take_back(ticket: &Ticket) -> bool {
    given().as_mut().is_some_and(|all| all.remove(ticket))
}
#[derive(Debug)]
pub struct Stays {
    pub why: String,
    pub binless: bool,
}
impl From<String> for Stays {
    fn from(why: String) -> Self {
        Self { why, binless: false }
    }
}
pub fn trash(path: &Path) -> Result<Ticket, Stays> {
    let back = system::binned(path)?.display().to_string();
    Ok(hand_out(Ticket { path: path.display().to_string(), back, at: orden_base::clock::now() }))
}
pub fn untrash(ticket: &Ticket) -> Result<PathBuf, String> {
    if !take_back(ticket) {
        return Err(format!("{} was not put in the trash here", ticket.path));
    }
    let (back, path) = (Path::new(&ticket.back), PathBuf::from(&ticket.path));
    brought_back(back, &path).inspect_err(|_| {
        hand_out(ticket.clone());
    })?;
    system::forget(back);
    Ok(path)
}
fn brought_back(back: &Path, path: &Path) -> Result<(), String> {
    let said = |error: std::io::Error| format!("{}: {error}", path.display());
    std::fs::symlink_metadata(back).map_err(said)?;
    if let Some(folder) = path.parent().filter(|one| !one.is_dir()) {
        std::fs::create_dir_all(folder).map_err(said)?;
    }
    orden_base::carry::move_whole(back, path, "restore")
}
fn spelled(path: &Path) -> PathBuf {
    let all = path.parent().and_then(|folder| orden_base::carry::entries_of(folder).ok());
    let names: Vec<PathBuf> = all.into_iter().flatten().map(|one| one.path()).collect();
    let one = names.iter().find(|one| *one == path);
    let one = one.or_else(|| names.iter().find(|one| orden_base::paths::same_entry(one, path)));
    one.map_or_else(|| path.to_path_buf(), PathBuf::clone)
}
pub fn replaced<T, Error: From<String>>(
    old: &Path,
    went: &mut Vec<Ticket>,
    bring: impl FnOnce() -> Result<T, Error>,
) -> Result<T, Error> {
    let ticket = trash(&spelled(old)).map_err(|stays| stays.why)?;
    let brought = bring();
    if brought.is_ok() || untrash(&ticket).is_err() {
        went.push(ticket);
    }
    brought
}
#[cfg(test)]
mod tests {
    use super::{hand_out, replaced, take_back, untrash, Ticket};
    use std::path::Path;

    #[test]
    fn a_ticket_the_trash_never_gave_brings_nothing_back() {
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("kept.json");
        orden_base::paths::put(&kept, "grants").unwrap();
        let ticket = Ticket {
            path: dir.path().join("out.json").display().to_string(),
            back: kept.display().to_string(),
            at: 0,
        };
        assert!(!take_back(&ticket));
        assert!(untrash(&ticket).is_err());
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "grants");
        assert!(!dir.path().join("out.json").exists());
    }
    #[test]
    fn a_ticket_the_trash_gave_is_taken_back_once() {
        let ticket = Ticket {
            path: "/nowhere/given.txt".into(),
            back: "/nowhere/.Trash/given.txt".into(),
            at: 7,
        };
        hand_out(ticket.clone());
        assert!(take_back(&ticket));
        assert!(!take_back(&ticket));
    }
    #[test]
    fn what_a_replace_puts_away_is_back_if_nothing_came_and_comes_back_whole_if_something_did() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("Plan.txt");
        let words = |at: &Path| std::fs::read_to_string(at).unwrap_or_default();
        orden_base::paths::put(&old, "old").unwrap();
        let mut went = Vec::new();
        let full = || Err::<(), String>("the disk is full".to_owned());
        assert!(replaced(&old, &mut went, full).is_err());
        assert_eq!((words(&old).as_str(), went.len()), ("old", 0));
        let new = || orden_base::paths::put(&old, "new").map_err(|why| why.to_string());
        replaced(&old, &mut went, new).unwrap();
        assert_eq!((words(&old).as_str(), went.len()), ("new", 1));
        assert!(untrash(&went[0]).is_err());
        assert_eq!(words(&old), "new");
        orden_base::carry::delete(dir.path()).unwrap();
        untrash(&went[0]).unwrap();
        assert_eq!(words(&old), "old");
        assert!(!Path::new(&went[0].back).exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_link_that_leads_nowhere_comes_back_from_the_trash() {
        let dir = tempfile::tempdir().unwrap();
        let link = dir.path().join("Old plan");
        std::os::unix::fs::symlink("/nowhere/at/all", &link).unwrap();
        let ticket = super::trash(&link).unwrap();
        assert!(link.symlink_metadata().is_err());
        untrash(&ticket).unwrap();
        assert_eq!(link.read_link().unwrap(), Path::new("/nowhere/at/all"));
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn what_is_reached_through_a_link_to_another_disk_goes_to_the_trash_of_that_disk() {
        let (dir, other) =
            (tempfile::tempdir().unwrap(), tempfile::tempdir_in("/dev/shm").unwrap());
        let link = dir.path().join("Data");
        std::os::unix::fs::symlink(other.path(), &link).unwrap();
        let file = link.join("Plan.txt");
        orden_base::paths::put(&file, "words").unwrap();
        let ticket = super::trash(&file).unwrap();
        assert_eq!(std::fs::read_dir(other.path()).unwrap().count(), 0);
        untrash(&ticket).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "words");
    }
}
