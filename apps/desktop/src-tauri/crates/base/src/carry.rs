use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::paths::{cannot, lies, made, temp_beside, unnamed, Place};

#[derive(Clone, Copy)]
enum Links {
    Followed,
    Kept,
}
pub fn copy_whole(source: &Path, target: &Path) -> Result<(), String> {
    copy_or_nothing(source, target, Links::Followed, &mut plainly)
}
pub fn copy_kept(source: &Path, target: &Path) -> Result<(), String> {
    copy_kept_by(source, target, &mut plainly)
}
pub fn copy_kept_by<E: From<String>>(
    source: &Path,
    target: &Path,
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata, &mut bool) -> Result<(), E>,
) -> Result<(), E> {
    copy_or_nothing(source, target, Links::Kept, each)
}
pub fn move_whole(source: &Path, target: &Path, verb: &str) -> Result<(), String> {
    moved_by(source, target, verb, rename_new, taken_away)
}
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    match renamed_unless_taken(from, to) {
        Err(error) if unsupported(&error) => renamed_into_claim(from, to),
        done => done,
    }
}
pub fn replace(from: &Path, to: &Path) -> io::Result<()> {
    fs::rename(from, to)?;
    settled(to);
    Ok(())
}
pub(crate) fn settled(entry: &Path) {
    static SAID: std::sync::Once = std::sync::Once::new();
    let Some(folder) = entry.parent() else { return };
    if let Err(error) = synced(folder) {
        SAID.call_once(|| crate::logs::note("warn", &cannot("sync", folder, &error)));
    }
}
fn synced(folder: &Path) -> io::Result<()> {
    let mut options = fs::OpenOptions::new();
    #[cfg(not(windows))]
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt as _;
        use windows::Win32::Storage::FileSystem::FILE_FLAG_BACKUP_SEMANTICS;

        options.write(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0);
    }
    options.open(folder)?.sync_all()
}
fn renamed_into_claim(from: &Path, to: &Path) -> io::Result<()> {
    if fs::symlink_metadata(from)?.is_dir() {
        if fs::symlink_metadata(to).is_ok() {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        return replace(from, to);
    }
    drop(fs::File::create_new(to)?);
    replace(from, to).inspect_err(|_| {
        if fs::symlink_metadata(to).is_ok_and(|left| left.len() == 0) {
            let _ = fs::remove_file(to);
        }
    })
}
pub fn respell(source: &Path, target: &Path) -> Result<(), String> {
    let step = stepping_name(source)
        .ok_or_else(|| format!("{} has no name to rename", source.display()))?;
    if fs::symlink_metadata(&step).is_ok() {
        return Err("something already lives there".into());
    }
    rename_new(source, &step).map_err(|error| cannot("rename", source, &error))?;
    rename_new(&step, target).map_err(|error| {
        let _ = rename_new(&step, source);
        cannot("rename", source, &error)
    })
}
fn stepping_name(source: &Path) -> Option<PathBuf> {
    let mut name = std::ffi::OsString::from(".");
    name.push(source.file_name()?);
    name.push(".orden-renaming");
    Some(source.with_file_name(name))
}
fn unsupported(error: &io::Error) -> bool {
    matches!(error.kind(), io::ErrorKind::Unsupported)
        || error.raw_os_error().is_some_and(|code| UNSUPPORTED.contains(&code))
}
#[cfg(target_os = "linux")]
const UNSUPPORTED: [i32; 2] = [libc::EINVAL, libc::ENOSYS];
#[cfg(any(target_os = "macos", target_os = "ios"))]
const UNSUPPORTED: [i32; 2] = [libc::EINVAL, libc::ENOTSUP];
#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "ios")))]
const UNSUPPORTED: [i32; 0] = [];
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "ios"))]
fn c_path(path: &Path) -> io::Result<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt as _;

    Ok(std::ffi::CString::new(path.as_os_str().as_bytes())?)
}
#[cfg(target_os = "linux")]
#[allow(unsafe_code)]
fn renamed_unless_taken(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    let done = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    if done == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}
#[cfg(any(target_os = "macos", target_os = "ios"))]
#[allow(unsafe_code)]
fn renamed_unless_taken(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    let done = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
    if done == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}
#[cfg(windows)]
fn of_any_length(path: &Path) -> io::Result<Vec<u16>> {
    use std::os::windows::ffi::OsStrExt as _;
    use std::path::{Component, Prefix};

    let whole = std::path::absolute(path)?;
    let (start, skipped) = match whole.components().next() {
        Some(Component::Prefix(drive)) => match drive.kind() {
            Prefix::Disk(_) => (r"\\?\", 0),
            Prefix::UNC(..) => (r"\\?\UNC", 1),
            _ => ("", 0),
        },
        _ => ("", 0),
    };
    let rest = whole.as_os_str().encode_wide().skip(skipped);
    Ok(start.encode_utf16().chain(rest).chain([0]).collect())
}
#[cfg(windows)]
#[allow(unsafe_code)]
fn renamed_unless_taken(from: &Path, to: &Path) -> io::Result<()> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};

    let (from, to) = (of_any_length(from)?, of_any_length(to)?);
    let done =
        unsafe { MoveFileExW(PCWSTR(from.as_ptr()), PCWSTR(to.as_ptr()), MOVE_FILE_FLAGS(0)) };
    done.map_err(|error| {
        let code = error.code().0;
        if code.cast_unsigned() & 0xFFFF_0000 == 0x8007_0000 {
            io::Error::from_raw_os_error(code & 0xFFFF)
        } else {
            io::Error::other(error)
        }
    })
}
#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "ios", windows)))]
fn renamed_unless_taken(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}
fn moved_by(
    source: &Path,
    target: &Path,
    verb: &str,
    rename: impl FnOnce(&Path, &Path) -> io::Result<()>,
    take_away: impl FnOnce(&Path) -> io::Result<()>,
) -> Result<(), String> {
    match rename(source, target) {
        Ok(()) => return Ok(()),
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {}
        Err(error) => return Err(cannot(verb, source, &error)),
    }
    copy_kept(source, target)?;
    if let Err(error) = take_away(source) {
        if put_back(target, source).is_ok() {
            let _ = taken_away(target);
        }
        return Err(cannot(verb, source, &error));
    }
    Ok(())
}
pub fn into_itself(source: &Path, target: &Path) -> Result<(), String> {
    let real_target = crate::paths::real_entry(target);
    if let Some(why) = unnamed(&real_target) {
        return Err(format!("{} {why}", target.display()));
    }
    let folder = fs::symlink_metadata(source).is_ok_and(|kind| kind.is_dir());
    let holds = |source: &Path, target: &Path| match lies(source, target) {
        Place::In => true,
        Place::Out | Place::Unsure => false,
    };
    if holds(source, target)
        || (folder && fs::canonicalize(source).is_ok_and(|source| holds(&source, &real_target)))
    {
        return Err(format!("{} cannot go inside itself", source.display()));
    }
    Ok(())
}
pub fn entries_of(folder: &Path) -> io::Result<Vec<fs::DirEntry>> {
    every(fs::read_dir(folder)?)
}
fn every<T>(listing: impl Iterator<Item = io::Result<T>>) -> io::Result<Vec<T>> {
    listing.collect()
}
fn copy_or_nothing<E: From<String>>(
    source: &Path,
    target: &Path,
    links: Links,
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata, &mut bool) -> Result<(), E>,
) -> Result<(), E> {
    if fs::symlink_metadata(target).is_ok() {
        return Err("something already lives there".to_owned().into());
    }
    into_itself(source, target)?;
    let mut made = false;
    copy_all(source, target, links, &mut made, each).inspect_err(|_| {
        if made {
            let _ = taken_away(target);
        }
    })
}
fn copy_all<E: From<String>>(
    source: &Path,
    target: &Path,
    links: Links,
    made: &mut bool,
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata, &mut bool) -> Result<(), E>,
) -> Result<(), E> {
    let kind = fs::symlink_metadata(source).map_err(|error| cannot("read", source, &error))?;
    if kind.is_symlink() {
        let points = match links {
            Links::Kept => Some(fs::read_link(source)),
            Links::Followed if !source.is_file() => {
                Some(fs::canonicalize(source).or_else(|_| fs::read_link(source)))
            }
            Links::Followed => None,
        };
        if let Some(points) = points {
            relinked(source, target, points)?;
            *made = true;
            return Ok(());
        }
    }
    if kind.is_dir() {
        fs::create_dir(target).map_err(|error| cannot("create", target, &error))?;
        *made = true;
        let entries = entries_of(source).map_err(|error| cannot("read", source, &error))?;
        for entry in entries {
            copy_all(&entry.path(), &target.join(entry.file_name()), links, &mut true, each)?;
        }
    }
    each(source, target, &kind, made)
}
fn plainly(
    source: &Path,
    target: &Path,
    kind: &fs::Metadata,
    made: &mut bool,
) -> Result<(), String> {
    if kind.is_dir() {
        return Ok(());
    }
    let temp = temp_beside(target)?;
    let copied = fs::copy(source, &temp).and_then(|_| rename_new(&temp, target));
    *made = copied.is_ok();
    copied.map_err(|error| {
        let _ = fs::remove_file(&temp);
        cannot("copy", source, &error)
    })
}
fn relinked(source: &Path, target: &Path, points: io::Result<PathBuf>) -> Result<(), String> {
    let points = points.map_err(|error| cannot("read", source, &error))?;
    #[cfg(unix)]
    let linked = std::os::unix::fs::symlink(&points, target);
    #[cfg(windows)]
    let linked = {
        use std::os::windows::fs::FileTypeExt as _;

        let folder =
            fs::symlink_metadata(source).is_ok_and(|kind| kind.file_type().is_symlink_dir());
        if folder {
            std::os::windows::fs::symlink_dir(&points, target)
        } else {
            std::os::windows::fs::symlink_file(&points, target)
        }
    };
    linked.map_err(|error| cannot("copy", source, &error))
}
fn put_back(copy: &Path, source: &Path) -> Result<(), String> {
    let kind = fs::symlink_metadata(copy).map_err(|error| cannot("read", copy, &error))?;
    if kind.is_dir() {
        made(source)?;
        for entry in entries_of(copy).map_err(|error| cannot("read", copy, &error))? {
            put_back(&entry.path(), &source.join(entry.file_name()))?;
        }
        return Ok(());
    }
    if fs::symlink_metadata(source).is_ok() {
        return Ok(());
    }
    copy_all(copy, source, Links::Kept, &mut false, &mut plainly)
}
fn taken_away(path: &Path) -> io::Result<()> {
    let kind = fs::symlink_metadata(path)?;
    if kind.is_dir() || (kind.is_symlink() && path.is_dir()) {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}
#[cfg(all(any(test, feature = "testing"), windows))]
pub fn unreadable(path: &Path) -> Option<Unreadable> {
    use std::os::windows::fs::OpenOptionsExt as _;

    let handle = fs::OpenOptions::new().read(true).share_mode(0).open(path).ok()?;
    Some(Unreadable { _handle: handle })
}
#[cfg(all(any(test, feature = "testing"), unix))]
pub fn unreadable(path: &Path) -> Option<Unreadable> {
    use std::os::unix::fs::PermissionsExt as _;

    fs::set_permissions(path, fs::Permissions::from_mode(0o000)).ok()?;
    let held = Unreadable { path: path.to_path_buf() };
    fs::File::open(path).is_err().then_some(held)
}
#[cfg(any(test, feature = "testing"))]
pub struct Unreadable {
    #[cfg(windows)]
    _handle: fs::File,
    #[cfg(unix)]
    path: std::path::PathBuf,
}
#[cfg(all(any(test, feature = "testing"), unix))]
impl Drop for Unreadable {
    fn drop(&mut self) {
        use std::os::unix::fs::PermissionsExt as _;

        let _ = fs::set_permissions(&self.path, fs::Permissions::from_mode(0o644));
    }
}
#[cfg(test)]
mod tests {
    use super::{
        copy_all, copy_whole, every, into_itself, move_whole, moved_by, plainly, rename_new,
        renamed_into_claim, renamed_unless_taken, synced, taken_away, unreadable, Links,
    };
    use crate::paths::link_to;
    use std::fs;
    use std::io;
    use std::path::Path;

    fn across(_: &Path, _: &Path) -> io::Result<()> {
        Err(io::ErrorKind::CrossesDevices.into())
    }
    #[test]
    fn a_folder_is_synced_on_every_system() {
        synced(tempfile::tempdir().expect("a folder").path()).expect("synced");
    }
    fn trip(dir: &Path) -> std::path::PathBuf {
        let trip = dir.join("Trip");
        fs::create_dir_all(trip.join("assets")).expect("the folders");
        fs::write(trip.join("Trip.md"), "# Trip").expect("a note");
        fs::write(trip.join("assets").join("map.png"), "map").expect("a picture");
        trip
    }
    fn whole_trip(at: &Path) {
        assert_eq!(fs::read_to_string(at.join("Trip.md")).expect("the note"), "# Trip");
        assert_eq!(
            fs::read_to_string(at.join("assets").join("map.png")).expect("the picture"),
            "map"
        );
    }
    #[test]
    fn a_folder_that_lists_only_in_part_is_not_listed() {
        let halted = || io::Error::from(io::ErrorKind::PermissionDenied);
        assert!(every([Ok(1), Err(halted()), Ok(2)].into_iter()).is_err());
        assert_eq!(every([Ok(1), Ok(2)].into_iter()).expect("all"), [1, 2]);
    }
    #[test]
    fn a_copy_that_finds_a_folder_in_its_place_says_it_made_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let theirs = dir.path().join("Theirs");
        fs::create_dir(&theirs).expect("their folder");
        let mut made = false;
        assert!(copy_all(&source, &theirs, Links::Kept, &mut made, &mut plainly).is_err());
        assert!(!made, "their folder was taken for the copy's own");
    }
    #[test]
    fn a_move_on_one_disk_is_a_rename() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Moved");
        move_whole(&source, &target, "move").expect("the move");
        whole_trip(&target);
        assert!(!source.exists());
    }
    #[test]
    fn a_move_across_disks_is_a_copy_and_then_a_removal() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Moved");
        moved_by(&source, &target, "delete", across, taken_away).expect("the move");
        whole_trip(&target);
        assert!(!source.exists(), "the folder is still where it was");
    }
    #[test]
    fn a_file_moves_across_disks_too() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Idea.md");
        fs::write(&source, "an idea").expect("a note");
        let target = dir.path().join("Idea moved.md");
        moved_by(&source, &target, "delete", across, taken_away).expect("the move");
        assert_eq!(fs::read_to_string(&target).expect("the note"), "an idea");
        assert!(!source.exists());
    }
    #[test]
    fn a_rename_refused_for_another_reason_moves_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Moved");
        let refused = moved_by(
            &source,
            &target,
            "delete",
            |_, _| Err(io::ErrorKind::PermissionDenied.into()),
            taken_away,
        );
        assert!(refused.is_err_and(|said| said.starts_with("could not delete")));
        assert!(!target.exists());
        whole_trip(&source);
    }
    #[test]
    fn a_copy_across_disks_that_stops_leaves_the_folder_where_it_was() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let held = source.join("assets").join("scan.png");
        fs::write(&held, "scan").expect("a picture nobody may read");
        let Some(_held) = unreadable(&held) else {
            return;
        };
        let target = dir.path().join("Moved");
        assert!(moved_by(&source, &target, "delete", across, taken_away).is_err());
        assert!(!target.exists(), "half a copy was left behind");
        whole_trip(&source);
    }
    #[test]
    fn a_removal_that_stops_half_way_puts_back_what_it_took() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Moved");
        let refused = moved_by(&source, &target, "delete", across, |from| {
            fs::remove_file(from.join("assets").join("map.png"))?;
            fs::remove_dir(from.join("assets"))?;
            Err(io::ErrorKind::PermissionDenied.into())
        });
        assert!(refused.is_err());
        whole_trip(&source);
        assert!(!target.exists(), "the copy stayed as well");
    }
    #[test]
    fn a_link_that_moves_is_still_a_link() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let elsewhere = dir.path().join("Elsewhere");
        fs::create_dir_all(&elsewhere).expect("somewhere else");
        fs::write(elsewhere.join("Other.md"), "other").expect("a note elsewhere");
        if !link_to(&elsewhere, &source.join("out")) {
            return;
        }
        let target = dir.path().join("Moved");
        if moved_by(&source, &target, "delete", across, taken_away).is_ok() {
            let kind = fs::symlink_metadata(target.join("out")).expect("the link");
            assert!(kind.is_symlink(), "the link became a copy");
            assert!(!source.exists());
        } else {
            assert!(!target.exists());
            whole_trip(&source);
        }
        assert_eq!(fs::read_to_string(elsewhere.join("Other.md")).expect("untouched"), "other");
    }
    #[test]
    fn a_copy_carries_a_link_to_a_folder_as_a_link() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let elsewhere = dir.path().join("Elsewhere");
        fs::create_dir_all(&elsewhere).expect("somewhere else");
        fs::write(elsewhere.join("Other.md"), "other").expect("a note elsewhere");
        if !link_to(&elsewhere, &source.join("out")) {
            return;
        }
        let target = dir.path().join("Deeper").join("Trip copy");
        fs::create_dir_all(dir.path().join("Deeper")).expect("a folder to copy into");
        if copy_whole(&source, &target).is_ok() {
            whole_trip(&target);
            let kind = fs::symlink_metadata(target.join("out")).expect("the link");
            assert!(kind.is_symlink(), "the folder it leads to was copied");
            assert_eq!(
                fs::read_to_string(target.join("out").join("Other.md")).expect("through it"),
                "other"
            );
        } else {
            assert!(!target.exists(), "half a copy was left behind");
        }
    }
    #[test]
    fn a_linked_folder_copied_is_not_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let elsewhere = trip(dir.path());
        let linked = dir.path().join("Linked");
        if !link_to(&elsewhere, &linked) {
            return;
        }
        let target = dir.path().join("Linked copy");
        if copy_whole(&linked, &target).is_ok() {
            whole_trip(&target);
        } else {
            assert!(!target.exists());
        }
    }
    #[test]
    fn a_folder_never_goes_inside_itself() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let deeper = source.join("assets").join("Trip");
        assert!(copy_whole(&source, &deeper).is_err());
        assert!(moved_by(&source, &deeper, "move", across, taken_away).is_err());
        assert!(!deeper.exists(), "a copy began inside itself");
        whole_trip(&source);
        let seen = dir.path().join("Seen");
        if link_to(&source, &seen) {
            assert!(into_itself(&source, &seen.join("assets").join("Trip")).is_err());
            assert!(into_itself(&seen, &source.join("assets").join("Link")).is_ok());
        }
        assert!(into_itself(&source, &dir.path().join("Trip 2")).is_ok());
    }
    #[test]
    fn a_copy_never_writes_over_anything() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Taken");
        fs::create_dir_all(&target).expect("something already there");
        fs::write(target.join("Mine.md"), "mine").expect("a note of its own");
        assert!(copy_whole(&source, &target).is_err());
        assert_eq!(fs::read_to_string(target.join("Mine.md")).expect("still there"), "mine");
        assert!(!target.join("Trip.md").exists());
    }
    #[test]
    fn a_move_never_writes_over_what_is_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Idea.md");
        fs::write(&source, "new").expect("a note");
        let target = dir.path().join("Plan.md");
        fs::write(&target, "old").expect("a note already there");
        assert!(move_whole(&source, &target, "move").is_err());
        assert!(rename_new(&source, &target).is_err());
        assert_eq!(fs::read_to_string(&target).expect("kept"), "old");
        assert_eq!(fs::read_to_string(&source).expect("kept"), "new");
        let folder = trip(dir.path());
        let taken = dir.path().join("Taken");
        fs::create_dir_all(&taken).expect("an empty folder already there");
        assert!(move_whole(&folder, &taken, "move").is_err());
        whole_trip(&folder);
        assert!(fs::read_dir(&taken).expect("still a folder").next().is_none());
    }
    #[test]
    fn a_copy_never_lands_over_a_file_that_came_after_it_looked() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (source, target) = (dir.path().join("Idea.md"), dir.path().join("Plan.md"));
        fs::write(&source, "mine").expect("a note");
        fs::write(&target, "theirs").expect("a note that came");
        let mut made = false;
        assert!(copy_all(&source, &target, Links::Kept, &mut made, &mut plainly).is_err());
        assert!(!made, "their note was taken for the copy's own");
        assert_eq!(fs::read_to_string(&target).expect("kept"), "theirs");
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 2);
    }
    #[test]
    fn a_disk_that_cannot_refuse_a_taken_name_never_has_one_replaced() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (note, taken) = (dir.path().join("Idea.md"), dir.path().join("Plan.md"));
        fs::write(&note, "mine").expect("a note");
        fs::write(&taken, "theirs").expect("a note there");
        let refused = renamed_into_claim(&note, &taken).expect_err("a taken name");
        assert_eq!(refused.kind(), io::ErrorKind::AlreadyExists);
        let free = dir.path().join("Free.md");
        renamed_into_claim(&note, &free).expect("a free name");
        assert_eq!(fs::read_to_string(&free).expect("moved"), "mine");
        assert!(!note.exists());
        let folder = trip(dir.path());
        let empty = dir.path().join("Empty");
        fs::create_dir(&empty).expect("an empty folder there");
        assert!(renamed_into_claim(&folder, &taken).is_err());
        assert!(renamed_into_claim(&folder, &empty).is_err());
        assert_eq!(fs::read_to_string(&taken).expect("kept"), "theirs");
        let moved = dir.path().join("Moved");
        renamed_into_claim(&folder, &moved).expect("a free name");
        whole_trip(&moved);
        assert!(!folder.exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_note_saved_while_it_moves_keeps_the_newer_words_on_a_disk_that_cannot_refuse() {
        let dir = tempfile::tempdir().expect("a temp folder");
        for round in 0..500 {
            let at = |name: &str| dir.path().join(format!("{name} {round}"));
            let (note, saved, moved) = (at("Idea"), at("Saved"), at("Moved"));
            fs::write(&note, "read").expect("a note");
            fs::write(&saved, "newer").expect("the next save");
            let start = std::sync::Barrier::new(2);
            std::thread::scope(|both| {
                both.spawn(|| {
                    start.wait();
                    fs::rename(&saved, &note).expect("another program saves");
                });
                start.wait();
                renamed_into_claim(&note, &moved).expect("a free name");
            });
            let left = [&note, &moved].map(|one| fs::read_to_string(one).ok());
            assert!(left.iter().flatten().any(|words| words == "newer"), "{round}: {left:?}");
        }
    }
    #[test]
    fn a_move_far_down_a_folder_never_writes_over_what_is_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let deep = (0..6).fold(dir.path().to_path_buf(), |at, _| at.join("d".repeat(60)));
        fs::create_dir_all(&deep).expect("a long way down");
        let (note, taken) = (deep.join("Idea.md"), deep.join("Plan.md"));
        fs::write(&note, "mine").expect("a note");
        fs::write(&taken, "theirs").expect("a note there");
        let refused = renamed_unless_taken(&note, &taken).expect_err("a taken name");
        assert_eq!(refused.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read_to_string(&taken).expect("kept"), "theirs");
        renamed_unless_taken(&note, &deep.join("Free.md")).expect("a free name");
    }
    #[test]
    fn a_move_never_writes_over_a_link_that_leads_nowhere() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Dangling");
        if !link_to(&dir.path().join("Gone"), &target) {
            return;
        }
        assert!(!target.exists(), "the link leads somewhere");
        assert!(move_whole(&source, &target, "move").is_err());
        assert!(fs::symlink_metadata(&target).is_ok_and(|kind| kind.is_symlink()));
        whole_trip(&source);
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_move_between_two_real_disks_lands_whole() {
        use std::os::unix::fs::MetadataExt as _;

        let Ok(memory) = tempfile::tempdir_in("/dev/shm") else {
            return;
        };
        let disk = tempfile::tempdir().expect("a temp folder");
        let device = |path: &Path| fs::metadata(path).map(|data| data.dev()).ok();
        if device(memory.path()) == device(disk.path()) {
            return;
        }
        let source = trip(memory.path());
        let target = disk.path().join("Trip");
        move_whole(&source, &target, "delete").expect("the move");
        whole_trip(&target);
        assert!(!source.exists());
    }
}
