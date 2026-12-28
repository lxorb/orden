use std::fs::{self, File, Metadata};
use std::io;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Serialize, Serializer};

const SETTLED: Duration = Duration::from_secs(3);
#[cfg(not(any(test, feature = "testing")))]
fn now() -> SystemTime {
    SystemTime::now()
}
#[cfg(any(test, feature = "testing"))]
fn now() -> SystemTime {
    SystemTime::now() + SETTLED
}
#[derive(Clone, Debug, Default)]
pub struct FileMark {
    state: String,
    settled: bool,
}
impl PartialEq for FileMark {
    fn eq(&self, other: &Self) -> bool {
        self.state == other.state
    }
}
impl Eq for FileMark {}
impl Serialize for FileMark {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        self.said().serialize(to)
    }
}
#[derive(Debug)]
pub struct Looked {
    pub meta: Metadata,
    pub mark: FileMark,
}
impl FileMark {
    pub fn settled(&self) -> bool {
        self.settled
    }
    pub fn said(&self) -> &str {
        if self.settled {
            &self.state
        } else {
            ""
        }
    }
    pub fn written_as(&self, other: &Self) -> bool {
        self.state.split(':').take(2).eq(other.state.split(':').take(2))
    }
    pub fn unopened(meta: &Metadata) -> Self {
        Self::at(meta, changed(meta), now())
    }
    fn at(meta: &Metadata, changed: Option<Moved>, now: SystemTime) -> Self {
        let since = |at: SystemTime| at.duration_since(UNIX_EPOCH).ok();
        let Some((modified, written)) =
            meta.modified().ok().and_then(|at| Some((at, since(at)?.as_nanos())))
        else {
            return Self::default();
        };
        let (state, last) = (format!("{:x}:{written:x}", meta.len()), modified);
        let (state, last) = match changed {
            Some((said, at)) => (format!("{state}:{said}"), last.max(at)),
            None => (state, last),
        };
        Self { state, settled: now.duration_since(last).is_ok_and(|since| since >= SETTLED) }
    }
}
type Moved = (String, SystemTime);
#[cfg(unix)]
fn changed(meta: &Metadata) -> Option<Moved> {
    use std::os::unix::fs::MetadataExt as _;

    let (secs, nanos) = (meta.ctime(), meta.ctime_nsec());
    let since = Duration::new(u64::try_from(secs).ok()?, u32::try_from(nanos).ok()?);
    Some((format!("{secs:x}.{nanos:x}"), UNIX_EPOCH + since))
}
#[cfg(windows)]
fn changed(_: &Metadata) -> Option<Moved> {
    None
}
impl Looked {
    fn unopened(meta: Metadata) -> Self {
        Self { mark: FileMark::unopened(&meta), meta }
    }
}
#[cfg(unix)]
pub fn opened(file: &File) -> io::Result<Looked> {
    file.metadata().map(Looked::unopened)
}
#[cfg(windows)]
pub fn opened(file: &File) -> io::Result<Looked> {
    use windows::Win32::Storage::FileSystem::{FileBasicInfo, FILE_BASIC_INFO};
    const TICKS_BEFORE_1970: u64 = 116_444_736_000_000_000;

    let meta = file.metadata()?;
    let changed = crate::paths::told::<FILE_BASIC_INFO>(file, FileBasicInfo).and_then(|info| {
        let ticks = u64::try_from(info.ChangeTime).ok()?;
        let since = ticks.checked_sub(TICKS_BEFORE_1970)?;
        Some((format!("{ticks:x}"), UNIX_EPOCH + Duration::from_micros(since / 10)))
    });
    Ok(Looked { mark: FileMark::at(&meta, changed, now()), meta })
}
#[cfg(unix)]
pub fn look(path: &Path) -> io::Result<Looked> {
    fs::metadata(path).map(Looked::unopened)
}
#[cfg(unix)]
pub fn look_at(path: &Path) -> io::Result<Looked> {
    fs::symlink_metadata(path).map(Looked::unopened)
}
#[cfg(windows)]
pub fn look(path: &Path) -> io::Result<Looked> {
    let file = crate::paths::looked_at(path, 0);
    file.and_then(|file| opened(&file)).or_else(|_| fs::metadata(path).map(Looked::unopened))
}
#[cfg(windows)]
pub fn look_at(path: &Path) -> io::Result<Looked> {
    use windows::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;

    let file = crate::paths::looked_at(path, FILE_FLAG_OPEN_REPARSE_POINT.0);
    file.and_then(|file| opened(&file))
        .or_else(|_| fs::symlink_metadata(path).map(Looked::unopened))
}
#[cfg(any(test, feature = "testing"))]
pub fn a_tick_in(folder: &Path) {
    let written = || {
        crate::paths::put(folder.join("tick"), "tick").expect("written");
        fs::metadata(folder.join("tick")).and_then(|meta| meta.modified()).expect("its time")
    };
    let before = written();
    while written() == before {}
}
#[cfg(test)]
mod tests {
    use super::{a_tick_in, changed, look, opened, FileMark, SETTLED};
    use std::fs::{self, File};
    use std::path::{Path, PathBuf};
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    fn set(path: &Path, at: SystemTime) {
        let file = File::options().write(true).open(path).expect("opened");
        file.set_modified(at).expect("a time put on it");
    }
    #[test]
    fn a_mark_is_said_only_once_the_file_was_left_alone_and_a_later_write_moves_it() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        crate::paths::put(&path, "words").expect("a note");
        let at = |now| {
            let meta = fs::metadata(&path).expect("its times");
            FileMark::at(&meta, changed(&meta), now)
        };
        assert_eq!(at(SystemTime::now()).said(), "", "a second write could fall in its tick");
        let whole = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        set(&path, whole);
        let before = at(SystemTime::now() + SETTLED);
        assert!(!before.said().is_empty());
        set(&path, whole + Duration::from_micros(1));
        assert_ne!(at(SystemTime::now() + SETTLED), before, "the same size and the same second");
    }
    #[test]
    fn a_file_that_takes_the_place_of_another_with_its_size_and_time_has_another_mark() {
        let dir = tempfile::tempdir().expect("a folder");
        let at = |name: &str| dir.path().join(name);
        let (one, other, away) = (at("One.md"), at("Other.md"), at("Away.md"));
        let then = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        for (path, words) in [(&one, "one"), (&other, "two")] {
            crate::paths::put(path, words).expect("a note");
            set(path, then);
        }
        let mark = |path: &PathBuf| look(path).expect("its times").mark;
        let mut seen = vec![mark(&one)];
        assert_eq!(opened(&File::open(&one).expect("opened")).expect("read").mark, seen[0]);
        let mut moved = |how: &str| {
            let now = mark(&one);
            assert!(!seen.contains(&now), "{how}");
            seen.push(now);
            a_tick_in(dir.path());
        };
        a_tick_in(dir.path());
        for (from, to) in [(&one, &away), (&other, &one), (&away, &other)] {
            crate::carry::rename_new(from, to).expect("renamed");
        }
        moved("swapped");
        crate::paths::put(&one, "one").expect("copied over");
        set(&one, then);
        moved("copied over with its time kept");
    }
}
