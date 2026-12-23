use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use crate::kept::Kept;
use crate::paths::{cannot, held_open, lies, temp_beside, unnamed, Place};
use crate::Held as _;

#[derive(Clone, Copy)]
enum Links {
    Followed,
    Kept,
}
#[expect(clippy::disallowed_methods, reason = "what this file makes safe against a power cut")]
mod raw {
    use std::{fs, io, path::Path};

    pub(super) fn copy(from: &Path, to: &Path) -> io::Result<u64> {
        fs::copy(from, to)
    }
    pub(super) fn rename(from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }
    pub(super) fn remove_dir_all(folder: &Path) -> io::Result<()> {
        fs::remove_dir_all(folder)
    }
}
pub fn copy_whole(source: &Path, target: &Path) -> Result<(), String> {
    copy_or_nothing(source, target, Links::Followed, &mut plainly)
}
pub fn copy_kept(source: &Path, target: &Path) -> Result<(), String> {
    copy_kept_by(source, target, &mut plainly)
}
pub fn copy_over(source: &Path, target: &Path) -> Result<(), String> {
    let temp = temp_beside(target)?;
    copy_file(source, &temp).and_then(|()| replace(&temp, target)).map_err(|error| {
        let _ = fs::remove_file(&temp);
        cannot("copy", source, &error)
    })
}
pub fn copy_file(source: &Path, target: &Path) -> io::Result<()> {
    copied(source, target, None)
}
fn copied(source: &Path, target: &Path, kind: Option<&fs::Metadata>) -> io::Result<()> {
    raw::copy(source, target)?;
    let own = fs::symlink_metadata(target)?;
    finished(target, kind.unwrap_or(&own))
}
pub fn copy_kept_by<E: From<String>>(
    source: &Path,
    target: &Path,
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata) -> Result<(), E>,
) -> Result<(), E> {
    copy_or_nothing(source, target, Links::Kept, each)
}
pub fn move_whole(source: &Path, target: &Path, verb: &str) -> Result<(), String> {
    let copy = |source: &Path, target: &Path| {
        copy_kept_by(source, target, &mut |from, to, kind| {
            let done =
                if kind.is_dir() { finished(to, kind) } else { copied(from, to, Some(kind)) };
            done.map_err(|error| cannot("copy", from, &error))
        })
    };
    moved_by(source, target, verb, rename_new, copy)
}
pub fn move_kept_by<E: From<String>>(
    source: &Path,
    target: &Path,
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata) -> Result<(), E>,
) -> Result<(), E> {
    let copy = |source: &Path, target: &Path| copy_kept_by(source, target, each);
    moved_by(source, target, "move", rename_new, copy)
}
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    crate::pours::finish_in(from)?;
    match renamed_unless_taken(from, to) {
        Err(error) if unsupported(&error) => renamed_into_claim(from, to),
        done => done,
    }
}
pub fn replace(from: &Path, to: &Path) -> io::Result<()> {
    raw::rename(from, to)?;
    settled(to);
    Ok(())
}
pub(crate) fn settled(entry: &Path) {
    crate::pours::replaced(entry);
    if let Some(folder) = entry.parent() {
        settled_in(folder);
    }
}
fn settled_in(folder: &Path) {
    static SAID: std::sync::Once = std::sync::Once::new();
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
    })?;
    settled(target);
    Ok(())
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
#[cfg(any(target_os = "linux", target_os = "macos", target_os = "ios"))]
#[allow(unsafe_code)]
fn renamed_unless_taken(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    #[cfg(target_os = "linux")]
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
    #[cfg(not(target_os = "linux"))]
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
fn moved_by<E: From<String>>(
    source: &Path,
    target: &Path,
    verb: &str,
    mut rename: impl FnMut(&Path, &Path) -> io::Result<()>,
    copy: impl FnOnce(&Path, &Path) -> Result<(), E>,
) -> Result<(), E> {
    match rename(source, target) {
        Ok(()) => {
            let (from, to) = (source.parent(), target.parent());
            to.into_iter().chain(from.filter(|one| Some(*one) != to)).for_each(settled_in);
            return Ok(());
        }
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {}
        Err(error) => return Err(cannot(verb, source, &error).into()),
    }
    let away = temp_beside(source)?;
    let before = stamps(source).map_err(|error| cannot("read", source, &error))?;
    copy(source, target)?;
    settled(target);
    if let Err(error) = rename(source, &away) {
        let _ = taken_away(target);
        return Err(cannot(verb, source, &error).into());
    }
    if stamps(&away).ok() != Some(before) {
        match rename_new(&away, source) {
            Ok(()) => drop(taken_away(target)),
            Err(error) => crate::logs::note("warn", &cannot("put back", &away, &error)),
        }
        return Err(cannot(verb, source, &"it changed meanwhile").into());
    }
    let gone = away.with_extension(GONE);
    let left = if rename_new(&away, &gone).is_ok() { &gone } else { &away };
    if let Err(error) = taken_away(left) {
        crate::logs::note("warn", &cannot("remove", left, &error));
    }
    Ok(())
}
const GONE: &str = "gone";
pub fn left_over(path: &Path) {
    static SAID: std::sync::Once = std::sync::Once::new();
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    if name.ends_with(".orden.gone") {
        if DELETING.held().iter().any(|one| path.ends_with(one)) {
            return;
        }
        if let Err(error) = taken_away(path) {
            crate::logs::note("warn", &cannot("remove", path, &error));
        }
    } else if name.ends_with(".orden.tmp") && !name.contains(&format!(".{}-", std::process::id())) {
        SAID.call_once(|| {
            crate::logs::note("warn", &format!("{} is left from a copy cut short", path.display()));
        });
    }
}
type Stamps = std::collections::BTreeMap<PathBuf, (u64, Option<std::time::SystemTime>)>;
fn stamps(path: &Path) -> io::Result<Stamps> {
    let mut all = Stamps::new();
    let mut waiting = vec![PathBuf::new()];
    while let Some(rel) = waiting.pop() {
        let at = if rel.as_os_str().is_empty() { path.to_path_buf() } else { path.join(&rel) };
        let kind = fs::symlink_metadata(&at)?;
        if kind.is_dir() {
            waiting.extend(entries_of(&at)?.iter().map(|one| rel.join(one.file_name())));
        } else {
            all.insert(rel, (kind.len(), kind.modified().ok()));
        }
    }
    Ok(all)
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
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata) -> Result<(), E>,
) -> Result<(), E> {
    if fs::symlink_metadata(target).is_ok() {
        return Err("something already lives there".to_owned().into());
    }
    into_itself(source, target)?;
    crate::pours::finish_in(source).map_err(|error| cannot("copy", source, &error))?;
    let temp = temp_beside(target)?;
    copy_all(source, &temp, links, each)
        .and_then(|()| {
            named(&temp, target, &rename_new).map_err(|error| cannot("copy", source, &error).into())
        })
        .inspect_err(|_| {
            let _ = taken_away(&temp);
        })
}
fn named(
    temp: &Path,
    target: &Path,
    rename: &impl Fn(&Path, &Path) -> io::Result<()>,
) -> io::Result<()> {
    match rename(temp, target) {
        Err(error) if held_open(&error) && fs::symlink_metadata(temp)?.is_dir() => {}
        done => return done,
    }
    fs::create_dir(target)?;
    let mut landed = Vec::new();
    let all = entries_of(temp).and_then(|inner| {
        inner.iter().try_for_each(|one| {
            let to = target.join(one.file_name());
            named(&one.path(), &to, rename)?;
            landed.push(to);
            Ok(())
        })
    });
    if all.is_err() {
        for one in &landed {
            let _ = taken_away(one);
        }
        let _ = fs::remove_dir(target);
        return all;
    }
    let _ = taken_away(temp);
    Ok(())
}
fn copy_all<E: From<String>>(
    source: &Path,
    target: &Path,
    links: Links,
    each: &mut impl FnMut(&Path, &Path, &fs::Metadata) -> Result<(), E>,
) -> Result<(), E> {
    let kind = fs::symlink_metadata(source).map_err(|error| cannot("read", source, &error))?;
    if kind.is_symlink() {
        let points = match links {
            Links::Kept => Some(fs::read_link(source)),
            Links::Followed => match fs::canonicalize(source) {
                Ok(real) if fs::symlink_metadata(&real).is_ok_and(|kind| kind.is_file()) => None,
                Ok(real) => Some(Ok(real)),
                Err(_) => Some(fs::read_link(source)),
            },
        };
        if let Some(points) = points {
            return relinked(source, target, points).map_err(E::from);
        }
    }
    if kind.is_dir() {
        fs::create_dir(target).map_err(|error| cannot("copy", source, &error))?;
        let entries = entries_of(source).map_err(|error| cannot("read", source, &error))?;
        for entry in entries {
            copy_all(&entry.path(), &target.join(entry.file_name()), links, each)?;
        }
    }
    each(source, target, &kind)
}
fn plainly(source: &Path, target: &Path, kind: &fs::Metadata) -> Result<(), String> {
    if kind.is_dir() {
        settled_in(target);
        return Ok(());
    }
    copy_file(source, target).map_err(|error| cannot("copy", source, &error))
}
pub fn finished(file: &Path, kind: &fs::Metadata) -> io::Result<()> {
    if kind.is_dir() {
        settled_in(file);
        let _ = fs::set_permissions(file, kind.permissions());
        return Ok(());
    }
    #[cfg(windows)]
    {
        let mut open = fs::symlink_metadata(file)?.permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        open.set_readonly(false);
        fs::set_permissions(file, open)?;
    }
    let file = fs::OpenOptions::new().read(true).write(cfg!(windows)).open(file)?;
    if let Ok(modified) = kind.modified() {
        let _ = file.set_modified(modified);
    }
    let _ = file.set_permissions(kind.permissions());
    file.sync_all()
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
pub fn delete(path: impl AsRef<Path>) -> io::Result<()> {
    let path = path.as_ref();
    if !fs::symlink_metadata(path)?.is_dir() {
        return taken_away(path);
    }
    let aside = temp_beside(path).map_err(io::Error::other)?.with_extension(GONE);
    let name = aside.file_name().unwrap_or_default().to_owned();
    DELETING.held().push(name.clone());
    let data = DATA.get();
    if let Some(data) = data {
        noted(data, |going| going.push(aside.clone()));
    }
    let done = rename_new(path, &aside)
        .and_then(|()| raw::remove_dir_all(&aside).inspect_err(|_| drop(rename_new(&aside, path))));
    DELETING.held().retain(|one| *one != name);
    if let Some(data) = data {
        ended(data, &aside);
    }
    done
}
static DELETING: Mutex<Vec<OsString>> = Mutex::new(Vec::new());
static GOING: Kept<Vec<PathBuf>> = Kept::new("going.json", |_, _| Vec::new());
static DATA: OnceLock<PathBuf> = OnceLock::new();
fn is_gone(aside: &Path) -> bool {
    !aside.exists() && aside.parent().is_some_and(Path::is_dir)
}
fn noted(data: &Path, change: impl FnOnce(&mut Vec<PathBuf>)) {
    let done = GOING.update(data, |going| {
        change(going);
        Ok(())
    });
    if let Err(error) = done {
        crate::logs::note("warn", &error);
    }
}
fn ended(data: &Path, aside: &Path) {
    if is_gone(aside) {
        noted(data, |going| going.retain(|one| one != aside));
    }
}
pub fn finish_deletes(data: PathBuf) -> Result<(), String> {
    let left = GOING.read(&data)?;
    let data = DATA.get_or_init(|| data);
    crate::lane::aside(move || left.iter().for_each(|aside| finished_delete(data, aside)));
    Ok(())
}
fn finished_delete(data: &Path, aside: &Path) {
    if aside.exists() {
        left_over(aside);
    }
    ended(data, aside);
}
fn taken_away(path: &Path) -> io::Result<()> {
    let kind = fs::symlink_metadata(path)?;
    if kind.is_dir() {
        #[cfg(unix)]
        let _ = opened_up(path);
        return raw::remove_dir_all(path);
    }
    match fs::remove_file(path) {
        Err(error) if kind.is_symlink() => fs::remove_dir(path).map_err(|_| error),
        done => done,
    }
}
#[cfg(unix)]
fn opened_up(folder: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt as _;

    fs::set_permissions(folder, fs::Permissions::from_mode(0o700))?;
    for one in entries_of(folder)? {
        if one.file_type()?.is_dir() {
            opened_up(&one.path())?;
        }
    }
    Ok(())
}
#[cfg(all(any(test, feature = "testing"), windows))]
pub fn unreadable(path: &Path) -> Unreadable {
    use std::os::windows::fs::OpenOptionsExt as _;

    let opened = fs::OpenOptions::new().read(true).share_mode(0).open(path);
    Unreadable { _handle: opened.expect("held alone") }
}
#[cfg(all(any(test, feature = "testing"), unix))]
pub fn unreadable(path: &Path) -> Unreadable {
    use std::os::unix::fs::PermissionsExt as _;

    fs::set_permissions(path, fs::Permissions::from_mode(0o000)).expect("shut");
    Unreadable { path: path.to_path_buf() }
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
        copy_kept, copy_kept_by, copy_whole, delete, every, finished_delete, into_itself,
        move_whole, named, plainly, rename_new, renamed_into_claim, renamed_unless_taken, synced,
        unreadable,
    };
    use crate::paths::link_to;
    use std::fs;
    use std::io;
    use std::path::Path;

    fn moved_by(
        source: &Path,
        target: &Path,
        verb: &str,
        rename: impl FnMut(&Path, &Path) -> io::Result<()>,
    ) -> Result<(), String> {
        super::moved_by(source, target, verb, rename, copy_kept)
    }
    fn across() -> impl FnMut(&Path, &Path) -> io::Result<()> {
        let mut first = true;
        move |from, to| {
            if std::mem::take(&mut first) {
                return Err(io::ErrorKind::CrossesDevices.into());
            }
            rename_new(from, to)
        }
    }
    #[test]
    fn a_folder_is_synced_on_every_system() {
        synced(tempfile::tempdir().expect("a folder").path()).expect("synced");
    }
    fn trip(dir: &Path) -> std::path::PathBuf {
        let trip = dir.join("Trip");
        fs::create_dir_all(trip.join("assets")).expect("the folders");
        crate::paths::put(trip.join("Trip.md"), "# Trip").expect("a note");
        crate::paths::put(trip.join("assets").join("map.png"), "map").expect("a picture");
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
    fn a_copy_has_its_name_only_when_all_of_it_is_there_and_never_takes_one_that_came_meanwhile() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let file = source.join("Trip.md");
        for (from, comes) in [(&source, false), (&file, false), (&source, true), (&file, true)] {
            let into = tempfile::tempdir().expect("a folder");
            let target = into.path().join("Copy");
            let copied = copy_kept_by(from, &target, &mut |one, to, kind| {
                assert!(comes || !target.exists(), "half a copy had the name");
                if comes {
                    crate::paths::put(&target, "theirs").map_err(|error| error.to_string())?;
                }
                plainly(one, to, kind)
            });
            assert_eq!(copied.is_err(), comes, "{copied:?}");
            assert_eq!(comes, fs::read_to_string(&target).is_ok_and(|kept| kept == "theirs"));
            let beside = fs::read_dir(into.path()).expect("the folder").count();
            assert_eq!(beside, 1, "a piece was left");
        }
    }
    #[test]
    fn a_folder_is_copied_though_another_program_reads_in_the_copy() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (source, target) = (trip(dir.path()), dir.path().join("Copy"));
        let mut read = Vec::new();
        copy_kept_by(&source, &target, &mut |one, to, kind| {
            plainly(one, to, kind)?;
            if kind.is_file() {
                read.push(fs::File::open(to).map_err(|error| error.to_string())?);
            }
            Ok::<(), String>(())
        })
        .expect("copied");
        whole_trip(&target);
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 2, "a piece was left");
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
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let read_only = fs::Permissions::from_mode(0o555);
            fs::set_permissions(source.join("assets"), read_only).expect("read-only");
        }
        moved_by(&source, &target, "delete", across()).expect("the move");
        whole_trip(&target);
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 1, "a piece was left");
    }
    #[test]
    fn a_file_moves_across_disks_too() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Idea.md");
        crate::paths::put(&source, "an idea").expect("a note");
        let target = dir.path().join("Idea moved.md");
        moved_by(&source, &target, "delete", across()).expect("the move");
        assert_eq!(fs::read_to_string(&target).expect("the note"), "an idea");
        assert!(!source.exists());
    }
    #[test]
    fn a_rename_refused_for_another_reason_moves_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Moved");
        let refused =
            moved_by(
                &source,
                &target,
                "delete",
                |_, _| Err(io::ErrorKind::PermissionDenied.into()),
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
        crate::paths::put(&held, "scan").expect("a picture nobody may read");
        let _held = unreadable(&held);
        let target = dir.path().join("Moved");
        assert!(moved_by(&source, &target, "delete", across()).is_err());
        assert!(!target.exists(), "half a copy was left behind");
        whole_trip(&source);
    }
    #[test]
    fn a_folder_that_may_not_go_across_disks_stays_whole_and_its_copy_goes() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let refused = moved_by(&source, &dir.path().join("Moved"), "delete", |_, to| {
            Err(if to.ends_with("Moved") {
                io::ErrorKind::CrossesDevices.into()
            } else {
                io::ErrorKind::PermissionDenied.into()
            })
        });
        assert!(refused.is_err());
        whole_trip(&source);
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 1, "the copy stayed");
    }
    #[test]
    fn words_written_into_the_first_one_after_its_copy_are_kept_and_nothing_moves() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let refused = super::moved_by(
            &source,
            &dir.path().join("Moved"),
            "move",
            across(),
            |from, to| -> Result<(), String> {
                copy_kept(from, to)?;
                crate::paths::put(from.join("late.md"), "late").map_err(|error| error.to_string())
            },
        );
        assert!(refused.is_err());
        assert_eq!(fs::read_to_string(source.join("late.md")).expect("the late words"), "late");
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 1);
    }
    #[test]
    fn a_link_whose_rename_is_refused_moves_nothing_of_the_folder_it_leads_to() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let elsewhere = trip(dir.path());
        let (link, target) = (dir.path().join("Link"), dir.path().join("Copy"));
        link_to(&elsewhere, &link);
        let held = |_: &Path, _: &Path| Err(io::Error::from_raw_os_error(32));
        assert!(named(&link, &target, &held).is_err());
        assert!(!target.exists());
        whole_trip(&elsewhere);
    }
    #[test]
    fn a_link_that_moves_is_still_a_link() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let elsewhere = dir.path().join("Elsewhere");
        fs::create_dir_all(&elsewhere).expect("somewhere else");
        crate::paths::put(elsewhere.join("Other.md"), "other").expect("a note elsewhere");
        link_to(&elsewhere, &source.join("out"));
        let target = dir.path().join("Moved");
        if moved_by(&source, &target, "delete", across()).is_ok() {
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
        crate::paths::put(elsewhere.join("Other.md"), "other").expect("a note elsewhere");
        link_to(&elsewhere, &source.join("out"));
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
        link_to(&elsewhere, &linked);
        let target = dir.path().join("Linked copy");
        if copy_whole(&linked, &target).is_ok() {
            whole_trip(&target);
        } else {
            assert!(!target.exists());
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_that_cannot_be_deleted_keeps_all_that_is_in_it() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().expect("a folder");
        trip(dir.path());
        let may = |mode| fs::set_permissions(dir.path(), fs::Permissions::from_mode(mode));
        may(0o500).expect("nothing in it may go");
        let refused = delete(dir.path().join("Trip"));
        may(0o700).expect("all may go again");
        assert!(refused.is_err());
        whole_trip(&dir.path().join("Trip"));
        delete(dir.path().join("Trip")).expect("deleted");
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 0);
    }
    #[test]
    fn a_delete_cut_short_is_finished_at_the_next_start_once_its_drive_is_there() {
        let dir = tempfile::tempdir().expect("a folder");
        let (drive, away) = (dir.path().join("Drive"), dir.path().join("Away"));
        fs::create_dir(&drive).expect("a drive");
        let aside = drive.join(format!(".Trip.{}-1.orden.gone", std::process::id()));
        super::replace(&trip(dir.path()), &aside).expect("renamed aside");
        let kept = || super::GOING.read(dir.path()).expect("what is noted");
        super::noted(dir.path(), |going| going.push(aside.clone()));
        super::replace(&drive, &away).expect("the drive went");
        finished_delete(dir.path(), &aside);
        assert_eq!(kept(), [aside.as_path()]);
        super::replace(&away, &drive).expect("the drive back");
        finished_delete(dir.path(), &aside);
        assert!(!aside.exists() && kept().is_empty());
    }
    #[test]
    fn a_folder_never_goes_inside_itself() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let deeper = source.join("assets").join("Trip");
        assert!(copy_whole(&source, &deeper).is_err());
        assert!(moved_by(&source, &deeper, "move", across()).is_err());
        assert!(!deeper.exists(), "a copy began inside itself");
        whole_trip(&source);
        let seen = dir.path().join("Seen");
        link_to(&source, &seen);
        assert!(into_itself(&source, &seen.join("assets").join("Trip")).is_err());
        assert!(into_itself(&seen, &source.join("assets").join("Link")).is_ok());
        assert!(into_itself(&source, &dir.path().join("Trip 2")).is_ok());
    }
    #[test]
    fn a_copy_never_writes_over_anything() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let target = dir.path().join("Taken");
        fs::create_dir_all(&target).expect("something already there");
        crate::paths::put(target.join("Mine.md"), "mine").expect("a note of its own");
        assert!(copy_whole(&source, &target).is_err());
        assert_eq!(fs::read_to_string(target.join("Mine.md")).expect("still there"), "mine");
        assert!(!target.join("Trip.md").exists());
    }
    #[test]
    fn a_move_never_writes_over_what_is_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Idea.md");
        crate::paths::put(&source, "new").expect("a note");
        let target = dir.path().join("Plan.md");
        crate::paths::put(&target, "old").expect("a note already there");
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
    fn a_disk_that_cannot_refuse_a_taken_name_never_has_one_replaced() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (note, taken) = (dir.path().join("Idea.md"), dir.path().join("Plan.md"));
        crate::paths::put(&note, "mine").expect("a note");
        crate::paths::put(&taken, "theirs").expect("a note there");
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
            crate::paths::put(&note, "read").expect("a note");
            crate::paths::put(&saved, "newer").expect("the next save");
            let start = std::sync::Barrier::new(2);
            std::thread::scope(|both| {
                both.spawn(|| {
                    start.wait();
                    super::replace(&saved, &note).expect("another program saves");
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
        crate::paths::put(&note, "mine").expect("a note");
        crate::paths::put(&taken, "theirs").expect("a note there");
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
        link_to(&dir.path().join("Gone"), &target);
        assert!(!target.exists(), "the link leads somewhere");
        assert!(move_whole(&source, &target, "move").is_err());
        assert!(fs::symlink_metadata(&target).is_ok_and(|kind| kind.is_symlink()));
        whole_trip(&source);
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_move_between_two_real_disks_lands_whole() {
        use std::os::unix::fs::MetadataExt as _;

        let memory = tempfile::tempdir_in("/dev/shm").expect("a folder in memory");
        let disk = tempfile::tempdir().expect("a temp folder");
        let device = |path: &Path| fs::metadata(path).expect("a folder").dev();
        assert_ne!(device(memory.path()), device(disk.path()), "one disk");
        let source = trip(memory.path());
        let target = disk.path().join("Trip");
        move_whole(&source, &target, "delete").expect("the move");
        whole_trip(&target);
        assert!(!source.exists());
    }
}
