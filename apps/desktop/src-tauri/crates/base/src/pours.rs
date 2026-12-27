use std::collections::HashMap;
use std::fmt::Display;
use std::fs;
use std::io::{self, BufRead, BufReader, Seek as _};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use crate::gone::{leads_nowhere, says_gone};
use crate::logs::note;
use crate::paths::{
    cannot, folder_key, if_there, lies, lies_in, made, poured, whole_as_left, Place,
};
use crate::Held as _;

pub const MOST: usize = 64 * 1024 * 1024;
const FOLDER: &str = "pours";
const KIND: &str = "pour";
const PATIENCE: Duration = Duration::from_secs(30 * 24 * 60 * 60);
pub type Keep = Box<dyn Fn(&Path, &[u8]) -> Result<Option<PathBuf>, String> + Send + Sync>;
static POURS: OnceLock<Pours> = OnceLock::new();

struct Pours {
    dir: PathBuf,
    keep: Keep,
    left: Mutex<HashMap<PathBuf, Left>>,
}
struct Left {
    target: PathBuf,
    turn: Arc<Mutex<()>>,
}
struct Pour {
    target: PathBuf,
    old: Vec<u8>,
    new: Vec<u8>,
}
pub fn start(data: &Path, keep: Keep) -> Result<(), String> {
    let pours = Pours::new(data.join(FOLDER), keep);
    pours.begin()?;
    let _ = POURS.set(pours);
    Ok(())
}
pub(crate) fn begun(target: &Path, old: &[u8], new: &[u8]) -> Option<PathBuf> {
    let pours = POURS.get().filter(|_| old.len().max(new.len()) <= MOST)?;
    pours.begun(target, old, new).inspect_err(|error| note("warn", error)).ok()
}
pub(crate) fn ended(log: &Path) {
    if let Some(pours) = POURS.get() {
        pours.ended(log);
    }
}
pub(crate) fn waits(log: PathBuf, target: &Path) {
    if let Some(pours) = POURS.get() {
        pours.waits(log, target.to_path_buf());
    }
}
pub(crate) fn replaced(target: &Path) {
    if let Some(pours) = POURS.get() {
        pours.ended(&pours.log_of(target));
    }
}
pub(crate) fn finish_at(target: &Path) -> io::Result<()> {
    POURS.get().map_or(Ok(()), |pours| pours.finish(&pours.log_of(target)))
}
pub(crate) fn finish_in(root: &Path) -> io::Result<()> {
    let Some(pours) = POURS.get() else { return Ok(()) };
    let held = pours.left(|target| !matches!(lies(root, target), Place::Out));
    held.iter().try_for_each(|log| pours.finish(log))
}
#[cfg(test)]
pub(crate) fn log_at(target: &Path) -> PathBuf {
    POURS.get().expect("started").log_of(target)
}
pub fn left_in(root: &Path) -> Vec<PathBuf> {
    left(|target| lies_in(root, target))
}
pub fn left(which: impl Fn(&Path) -> bool) -> Vec<PathBuf> {
    POURS.get().map(|pours| pours.left(which)).unwrap_or_default()
}
pub fn finish(left: &[PathBuf]) {
    let Some(pours) = POURS.get() else { return };
    for log in left {
        if let Err(error) = pours.finish(log) {
            note("warn", &error.to_string());
        }
    }
}
impl Pours {
    fn new(dir: PathBuf, keep: Keep) -> Self {
        Self { dir, keep, left: Mutex::default() }
    }
    fn begin(&self) -> Result<(), String> {
        made(&self.dir)?;
        for file in self.files()? {
            let whole = file.extension().is_some_and(|kind| kind == KIND)
                && !fs::metadata(&file).is_ok_and(|log| log.len() == 0);
            if !whole {
                let _ = fs::remove_file(file);
            } else if let Ok(log) = fs::File::open(&file) {
                if let Some((target, _)) = head(&mut BufReader::new(log)) {
                    self.waits(file, target);
                }
            }
        }
        Ok(())
    }
    fn files(&self) -> Result<Vec<PathBuf>, String> {
        let found = fs::read_dir(&self.dir).map_err(|error| cannot("read", &self.dir, &error))?;
        Ok(found.flatten().map(|entry| entry.path()).collect())
    }
    fn log_of(&self, target: &Path) -> PathBuf {
        self.dir.join(folder_key(&target.to_string_lossy())).with_extension(KIND)
    }
    fn begun(&self, target: &Path, old: &[u8], new: &[u8]) -> Result<PathBuf, String> {
        let log = self.log_of(target);
        let head = serde_json::to_vec(&(target, old.len()));
        let head = head.map_err(|error| cannot("write", &log, &error))?;
        let turn = self.turn(&log);
        let _mine = turn.as_ref().map(|turn| turn.held());
        self.left.held().remove(&log);
        crate::paths::replaced(&log, &[head.as_slice(), b"\n", old, new].concat(), true)?
            .map_err(|error| cannot("write", &log, &error))?;
        Ok(log)
    }
    fn waits(&self, log: PathBuf, target: PathBuf) {
        self.left.held().insert(log, Left { target, turn: Arc::default() });
    }
    fn left(&self, which: impl Fn(&Path) -> bool) -> Vec<PathBuf> {
        let left = self.left.held();
        left.iter().filter(|(_, one)| which(&one.target)).map(|(log, _)| log.clone()).collect()
    }
    fn ended(&self, log: &Path) {
        self.left.held().remove(log);
        let Err(error) = fs::remove_file(log) else { return };
        if says_gone(log, &error) {
            return;
        }
        note("warn", &cannot("remove", log, &error));
        let emptied = fs::OpenOptions::new().write(true).truncate(true).open(log);
        if let Err(error) = emptied.and_then(|file| file.sync_all()) {
            note("error", &cannot("empty", log, &error));
        }
    }
    fn turn(&self, log: &Path) -> Option<Arc<Mutex<()>>> {
        self.left.held().get(log).map(|left| Arc::clone(&left.turn))
    }
    fn finish(&self, log: &Path) -> io::Result<()> {
        let Some(turn) = self.turn(log) else { return Ok(()) };
        let _mine = turn.held();
        if !self.left.held().contains_key(log) {
            return Ok(());
        }
        let Some(pour) = Pour::read(log)? else { return Ok(()) };
        match self.finished(log, &pour)? {
            Ok(()) => self.ended(log),
            Err(waiting) => note("warn", &waiting),
        }
        Ok(())
    }
    fn finished(
        &self,
        log: &Path,
        Pour { target, old, new }: &Pour,
    ) -> io::Result<Result<(), String>> {
        let most = old.len().max(new.len());
        let left = whole_as_left(target, most, true);
        let (mut file, now) = match left.or_else(|_| whole_as_left(target, most, false)) {
            Ok(left) => left,
            Err(error) => return self.unopened(log, target, new, error),
        };
        if now == *new {
            return Ok(Ok(()));
        }
        if !torn(&now, old, new) {
            return Ok((self.keep)(target, new).map(drop));
        }
        let unfinished = |error: &dyn Display| io::Error::other(cannot("finish", target, &error));
        (self.keep)(target, &now).map_err(|error| unfinished(&error))?;
        file.rewind()
            .and_then(|()| poured(&mut file, new, cfg!(windows)))
            .map_err(|error| unfinished(&error))?;
        Ok(Ok(()))
    }
    fn unopened(
        &self,
        log: &Path,
        target: &Path,
        new: &[u8],
        error: io::Error,
    ) -> io::Result<Result<(), String>> {
        let there = fs::symlink_metadata(target);
        let no_file = match &there {
            Ok(there) => !there.is_file(),
            Err(error) => leads_nowhere(error),
        };
        let space = match (self.keep)(target, new) {
            Ok(space) => space,
            Err(unkept) if no_file => return Ok(Err(unkept)),
            Err(_) => return Err(error),
        };
        let mut around = [target.parent(), space.as_deref()].into_iter().flatten();
        let reached = match &there {
            Ok(_) => true,
            Err(error) => says_gone(target, error) && around.any(Path::is_dir),
        };
        let away = cannot("finish", target, &"it is out of reach");
        if (no_file && reached) || (there.is_err() && waited_long(log)) {
            note("warn", &away);
            Ok(Ok(()))
        } else if no_file {
            Ok(Err(away))
        } else {
            Err(error)
        }
    }
}
impl Pour {
    fn read(log: &Path) -> io::Result<Option<Self>> {
        if_there(log, fs::read(log))
            .map(|log| log.and_then(|log| Self::said(&log)))
            .map_err(|error| io::Error::other(cannot("read", log, &error)))
    }
    fn said(mut log: &[u8]) -> Option<Self> {
        let (target, length) = head(&mut log)?;
        let (old, new) = log.split_at_checked(length)?;
        Some(Self { target, old: old.to_vec(), new: new.to_vec() })
    }
}
fn head(log: &mut impl BufRead) -> Option<(PathBuf, usize)> {
    let mut line = Vec::new();
    log.read_until(b'\n', &mut line).ok()?;
    serde_json::from_slice(&line).ok()
}
fn waited_long(log: &Path) -> bool {
    let written = fs::metadata(log).and_then(|log| log.modified());
    written.is_ok_and(|at| at.elapsed().is_ok_and(|waited| waited > PATIENCE))
}
fn torn(now: &[u8], old: &[u8], new: &[u8]) -> bool {
    (old.len().min(new.len())..=old.len().max(new.len())).contains(&now.len())
        && now
            .iter()
            .enumerate()
            .all(|(at, byte)| *byte == 0 || old.get(at) == Some(byte) || new.get(at) == Some(byte))
}
#[cfg(test)]
mod tests {
    use super::{torn, Keep, Pours};
    use crate::paths::{poured, Pourable};
    use crate::Held as _;
    use std::io::{Error, ErrorKind, Result, Write};
    use std::path::Path;
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, SystemTime};

    struct Cut {
        bytes: Vec<u8>,
        at: usize,
        steps: usize,
    }
    impl Cut {
        fn step(&mut self) -> Result<()> {
            self.steps = self.steps.checked_sub(1).ok_or_else(|| Error::other("the power went"))?;
            Ok(())
        }
    }
    impl Write for Cut {
        fn write(&mut self, bytes: &[u8]) -> Result<usize> {
            self.step()?;
            self.bytes.resize(self.bytes.len().max(self.at + 1), 0);
            self.bytes[self.at] = bytes[0];
            self.at += 1;
            Ok(1)
        }
        fn flush(&mut self) -> Result<()> {
            Ok(())
        }
    }
    impl Pourable for Cut {
        fn size(&self) -> Result<u64> {
            Ok(self.bytes.len() as u64)
        }
        fn shrink(&mut self, to: u64) -> Result<()> {
            self.step()?;
            self.bytes.truncate(usize::try_from(to).expect("a small file"));
            Ok(())
        }
        fn sync(&mut self) -> Result<()> {
            self.step()
        }
    }
    fn texts(letters: &[u8], most: usize) -> Vec<Vec<u8>> {
        let mut longest = vec![Vec::new()];
        let mut all = longest.clone();
        for _ in 0..most {
            let longer = |one: &Vec<u8>| {
                letters.iter().map(|letter| [one.as_slice(), &[*letter]].concat()).collect()
            };
            longest = longest.iter().flat_map::<Vec<_>, _>(longer).collect();
            all.extend_from_slice(&longest);
        }
        all
    }
    fn cuts(from: &[u8], new: &[u8], shrink_first: bool) -> Vec<Vec<u8>> {
        let mut states = Vec::new();
        for steps in 0.. {
            let mut file = Cut { bytes: from.to_vec(), at: 0, steps };
            let whole = poured(&mut file, new, shrink_first).is_ok();
            states.push(file.bytes);
            if whole {
                break;
            }
        }
        states
    }
    #[test]
    fn a_save_or_its_finishing_cut_anywhere_is_known_for_a_torn_one_and_ends_as_the_new_text() {
        let known = |now: &[u8], old: &[u8], new: &[u8]| now == new || torn(now, old, new);
        for old in &texts(b"ab", 3) {
            for new in &texts(b"ab", 3) {
                for shrink_first in [true, false] {
                    for state in cuts(old, new, shrink_first) {
                        assert!(known(&state, old, new), "{old:?} to {new:?} at {state:?}");
                        let finishing = cuts(&state, new, shrink_first);
                        assert!(finishing.iter().all(|now| known(now, old, new)));
                        assert_eq!(finishing.last(), Some(new));
                    }
                }
                for other in texts(b"abc", 4) {
                    let ours = other.len() >= old.len().min(new.len())
                        && other.len() <= old.len().max(new.len())
                        && (0..other.len()).all(|at| {
                            [old, new].iter().any(|one| one.get(at..=at) == other.get(at..=at))
                        });
                    assert_eq!(torn(&other, old, new), ours, "{old:?}, {new:?}: {other:?}");
                }
            }
        }
    }
    fn started_again(pours: &Pours) {
        pours.left.held().clear();
        pours.begin().expect("begun");
        for log in pours.left(|_| true) {
            pours.finish(&log).expect("no half text");
        }
    }
    #[test]
    fn only_a_half_text_that_cannot_be_finished_may_not_be_read() {
        let table = [
            (Some("a neold"), Err(ErrorKind::Other)),
            (Some("a new text"), Ok(0)),
            (Some("theirs"), Ok(1)),
            (None, Ok(1)),
        ];
        for (now, said) in table {
            let dir = tempfile::tempdir().expect("a folder");
            let target = dir.path().join("Note.md");
            let full = Box::new(|_: &Path, _: &[u8]| Err("the disk is full".to_owned()));
            let pours = Pours::new(dir.path().join("pours"), full);
            pours.begin().expect("begun");
            let log = pours.begun(&target, b"the old", b"a new text").expect("a log");
            if let Some(now) = now {
                crate::paths::put(&target, now).expect("what the cut left");
            }
            pours.begin().expect("begun again");
            let finished = pours.finish(&log).map_err(|error| error.kind());
            let logs = pours.files().expect("the logs").len();
            assert_eq!(finished.map(|()| logs), said, "{now:?}");
            assert_eq!(logs, usize::from(now != Some("a new text")), "{now:?}");
            assert_eq!(std::fs::read_to_string(&target).ok().as_deref(), now);
        }
    }
    #[test]
    fn what_a_power_cut_left_is_finished_once_and_no_text_is_lost() {
        let table: [(Option<&str>, Option<&str>, &[&str]); 7] = [
            (Some(""), Some(""), &["a new text"]),
            (Some("the"), Some("the"), &["a new text"]),
            (Some("the old"), Some("a new text"), &["the old"]),
            (Some("a neold"), Some("a new text"), &["a neold"]),
            (Some("a new text"), Some("a new text"), &[]),
            (Some("theirs"), Some("theirs"), &["a new text"]),
            (None, None, &["a new text"]),
        ];
        for (now, after, versions) in table {
            let dir = tempfile::tempdir().expect("a folder");
            let (space, target) = (dir.path().join("Space"), dir.path().join("Space/Note.md"));
            let kept = Arc::new(Mutex::new(Vec::new()));
            let pours = Pours::new(dir.path().join("pours"), keeping(&kept, None));
            pours.begin().expect("begun");
            let log = pours.begun(&target, b"the old", b"a new text").expect("a log");
            crate::paths::put(log.with_extension("tmp"), "a log cut short").expect("a copy");
            started_again(&pours);
            assert_eq!(kept.held().drain(..).collect::<Vec<_>>(), ["a new text"]);
            assert_eq!(pours.files().as_deref(), Ok([log].as_slice()));
            std::fs::create_dir(&space).expect("the drive is back");
            if let Some(now) = now {
                crate::paths::put(&target, now).expect("what the cut left");
            }
            for _ in 0..2 {
                started_again(&pours);
                assert_eq!(std::fs::read_to_string(&target).ok().as_deref(), after, "{now:?}");
                assert_eq!(*kept.held(), versions, "{now:?}");
                assert_eq!(pours.files(), Ok(Vec::new()), "{now:?}");
            }
        }
    }
    #[test]
    fn a_record_ends_when_its_folder_is_gone_from_the_space_or_after_a_month_without_the_drive() {
        for (space_there, days, ends) in [(true, 0, true), (false, 29, false), (false, 31, true)] {
            let dir = tempfile::tempdir().expect("a folder");
            let space = dir.path().join("Space");
            let kept = Arc::new(Mutex::new(Vec::new()));
            let pours = Pours::new(dir.path().join("pours"), keeping(&kept, Some(&space)));
            pours.begin().expect("begun");
            let log = pours.begun(&space.join("Gone/Note.md"), b"the old", b"a new text");
            let log = std::fs::OpenOptions::new().write(true).open(log.expect("a log"));
            let written = SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60);
            log.and_then(|log| log.set_modified(written)).expect("its age");
            if space_there {
                std::fs::create_dir(&space).expect("the space");
            }
            started_again(&pours);
            assert_eq!(*kept.held(), ["a new text"]);
            assert_eq!(pours.files().expect("the logs").is_empty(), ends, "{space_there} {days}");
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_log_that_cannot_be_removed_says_nothing_any_more() {
        use std::os::unix::fs::PermissionsExt as _;
        let dir = tempfile::tempdir().expect("a folder");
        let target = dir.path().join("Note.md");
        let pours = Pours::new(dir.path().join("pours"), Box::new(|_, _| Ok(None)));
        pours.begin().expect("begun");
        let log = pours.begun(&target, b"the old", b"a new text").expect("a log");
        let may = |mode| {
            std::fs::set_permissions(&pours.dir, std::fs::Permissions::from_mode(mode))
                .expect("the mode");
        };
        may(0o555);
        pours.ended(&log);
        may(0o755);
        assert_eq!(std::fs::read(&log).expect("the log"), b"");
        crate::paths::put(&target, "a neold").expect("a text like a torn one");
        started_again(&pours);
        assert_eq!(std::fs::read(&target).expect("the note"), b"a neold");
        assert_eq!(pours.files(), Ok(Vec::new()));
    }
    fn keeping(kept: &Arc<Mutex<Vec<String>>>, space: Option<&Path>) -> Keep {
        let (kept, space) = (Arc::clone(kept), space.map(Path::to_path_buf));
        Box::new(move |_: &Path, bytes: &[u8]| {
            kept.held().push(String::from_utf8_lossy(bytes).into_owned());
            Ok(space.clone())
        })
    }
    #[cfg(unix)]
    #[test]
    fn a_log_is_the_owners_alone() {
        use std::os::unix::fs::PermissionsExt as _;
        let dir = tempfile::tempdir().expect("a folder");
        let pours = Pours::new(dir.path().into(), Box::new(|_, _| Ok(None)));
        let log = pours.begun(Path::new("/a/Note.md"), b"old", b"new").expect("a log");
        let mode = std::fs::metadata(&log).expect("the log").permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
}
