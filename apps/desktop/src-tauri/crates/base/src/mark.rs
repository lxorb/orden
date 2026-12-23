use std::fs;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SETTLED: Duration = Duration::from_secs(3);
#[cfg(not(any(test, feature = "testing")))]
fn now() -> SystemTime {
    SystemTime::now()
}
#[cfg(any(test, feature = "testing"))]
fn now() -> SystemTime {
    SystemTime::now() + SETTLED
}
pub fn mark_of(meta: &fs::Metadata) -> Option<String> {
    mark_at(meta, now())
}
fn mark_at(meta: &fs::Metadata, now: SystemTime) -> Option<String> {
    let modified = meta.modified().ok()?;
    let mark =
        format!("{:x}:{:x}", meta.len(), modified.duration_since(UNIX_EPOCH).ok()?.as_nanos());
    #[cfg(unix)]
    let (mark, last) = {
        use std::os::unix::fs::MetadataExt;
        let secs = u64::try_from(meta.ctime()).ok()?;
        let changed = UNIX_EPOCH + Duration::new(secs, u32::try_from(meta.ctime_nsec()).ok()?);
        (format!("{mark}:{:x}.{:x}", meta.ctime(), meta.ctime_nsec()), changed.max(modified))
    };
    #[cfg(not(unix))]
    let last = modified;
    (now.duration_since(last).ok()? >= SETTLED).then_some(mark)
}
#[cfg(test)]
mod tests {
    use super::{mark_at, SETTLED};
    use std::fs;
    use std::path::Path;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    #[test]
    fn a_file_written_within_the_settling_time_has_no_mark_and_one_left_alone_has_one() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        crate::paths::put(&path, "words").expect("a note");
        let meta = fs::metadata(&path).expect("its times");
        assert_eq!(
            mark_at(&meta, SystemTime::now()),
            None,
            "a second write could fall in its tick"
        );
        assert!(mark_at(&meta, SystemTime::now() + SETTLED).is_some());
    }
    #[test]
    fn a_whole_second_left_alone_has_a_mark_and_a_write_inside_that_second_moves_it() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        crate::paths::put(&path, "words").expect("a note");
        let file = fs::File::options().write(true).open(&path).expect("opened");
        let whole = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let mark = |path: &Path| {
            mark_at(&fs::metadata(path).expect("its times"), SystemTime::now() + SETTLED)
        };
        file.set_modified(whole).expect("an unpacked file's time");
        let before = mark(&path).expect("a mark for a file left alone");
        file.set_modified(whole + Duration::from_micros(1)).expect("a microsecond later");
        assert_ne!(mark(&path).expect("a mark"), before, "the same size and the same second");
    }
    #[cfg(unix)]
    #[test]
    fn a_mark_carries_the_change_time_that_no_tool_can_put_back() {
        use std::os::unix::fs::MetadataExt;
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        crate::paths::put(&path, "words").expect("a note");
        let meta = fs::metadata(&path).expect("its times");
        let mark = super::mark_of(&meta).expect("a mark once the test clock has moved on");
        assert!(mark.ends_with(&format!(":{:x}.{:x}", meta.ctime(), meta.ctime_nsec())), "{mark}");
    }
}
