use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

#[cfg(unix)]
use system::beside_copied;
use system::{
    beside, carried, disk_failed, folder_like, holds_what_is_beside, renamed_unless_taken,
    unsupported, Beside,
};

use crate::gone::is_gone;
use crate::kept::Kept;
use crate::lane::each_at_once;
use crate::paths::{cannot, held_open, lies_in, temp_beside, unnamed, Draft};
use crate::Held as _;

#[allow(unsafe_code)]
mod system;
#[cfg(desktop)]
pub use system::room_in;

#[derive(Clone, Copy)]
enum Links {
    Followed,
    Kept,
}
#[expect(clippy::disallowed_methods, reason = "each door of this crate goes through here")]
pub(crate) mod raw {
    use std::{fs, io, path::Path};

    pub fn rename(from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }
    pub fn remove_dir_all(folder: &Path) -> io::Result<()> {
        fs::remove_dir_all(folder)
    }
    pub fn remove_file(path: &Path) -> io::Result<()> {
        fs::remove_file(path)
    }
    pub fn remove_dir(folder: &Path) -> io::Result<()> {
        fs::remove_dir(folder)
    }
    pub fn opening() -> fs::OpenOptions {
        fs::OpenOptions::new()
    }
}
pub type Watch<'a> = &'a mut (dyn FnMut(&Path, u64) -> bool + Send);
fn unwatched(_: &Path, _: u64) -> bool {
    true
}
pub fn copy_whole(source: &Path, target: &Path) -> Result<(), String> {
    copy_whole_by(source, target, &mut unwatched)
}
pub fn copy_whole_by(source: &Path, target: &Path, watch: Watch) -> Result<(), String> {
    copy_or_nothing(source, target, Links::Followed, watch)
}
pub fn copy_kept(source: &Path, target: &Path) -> Result<(), String> {
    copy_kept_by(source, target, &mut unwatched)
}
pub fn copy_over(source: &Path, target: &Path) -> Result<(), String> {
    let temp = Draft::beside(target)?;
    copy_file(source, &temp)
        .and_then(|()| replace(&temp, target))
        .map_err(|error| cannot("copy", source, &error))
}
pub fn copy_file(source: &Path, target: &Path) -> io::Result<()> {
    let kind = copied(source, target, &mut unwatched)?;
    finished(target, &kind)
}
fn copied(source: &Path, target: &Path, watch: Watch) -> io::Result<fs::Metadata> {
    let kind = fs::metadata(source)?;
    if !kind.is_file() {
        return Err(io::Error::other("not a file that can be read"));
    }
    let mut seen = 0;
    let mut so_far = |now: u64| {
        let more = now.min(kind.len()).saturating_sub(seen);
        seen += more;
        watch(source, more)
    };
    if !so_far(0) {
        return Err(io::ErrorKind::Interrupted.into());
    }
    carried(source, target, &mut so_far)?;
    so_far(kind.len());
    Ok(kind)
}
pub fn copy_kept_by(source: &Path, target: &Path, watch: Watch) -> Result<(), String> {
    copy_or_nothing(source, target, Links::Kept, watch)
}
pub fn move_whole(source: &Path, target: &Path, verb: &str) -> Result<(), String> {
    moved_by(source, target, verb, rename_new, copy_kept)
}
pub fn move_whole_by(source: &Path, target: &Path, watch: Watch) -> Result<(), String> {
    moved_by(source, target, "move", rename_new, |from, to| copy_kept_by(from, to, watch))
}
pub fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    rename_unsettled(from, to)?;
    both_settled(from, to).inspect_err(|_| drop(rename_unsettled(to, from)))
}
pub fn rename_unsettled(from: &Path, to: &Path) -> io::Result<()> {
    crate::pours::finish_in(from)?;
    if from != to && crate::paths::same_entry(from, to) {
        return respelled(from, to);
    }
    match renamed_unless_taken(from, to) {
        Err(error) if unsupported(&error) => renamed_into_claim(from, to),
        done => done,
    }
}
pub fn replace(from: &Path, to: &Path) -> io::Result<()> {
    raw::rename(from, to)?;
    both_settled(from, to)?;
    crate::pours::replaced(to);
    Ok(())
}
pub fn settled(entry: &Path) -> io::Result<()> {
    entry.parent().map_or(Ok(()), settled_in)?;
    crate::pours::replaced(entry);
    Ok(())
}
fn both_settled(from: &Path, to: &Path) -> io::Result<()> {
    let (old, new) = (from.parent(), to.parent());
    new.into_iter().chain(old.filter(|one| Some(*one) != new)).try_for_each(settled_in)
}
fn settled_in(folder: &Path) -> io::Result<()> {
    static SAID: std::sync::Once = std::sync::Once::new();
    let flushed = opened_folder(folder).and_then(|folder| folder.sync_all());
    #[cfg(any(test, feature = "testing"))]
    let flushed = flushed.and_then(|()| unflushed(folder));
    let Err(error) = flushed else { return Ok(()) };
    let said = cannot("sync", folder, &error);
    if disk_failed(&error) {
        return Err(io::Error::new(error.kind(), said));
    }
    SAID.call_once(|| crate::logs::note("warn", &said));
    Ok(())
}
#[cfg(any(test, feature = "testing"))]
pub static UNFLUSHED: Mutex<Vec<(PathBuf, i32)>> = Mutex::new(Vec::new());
#[cfg(any(test, feature = "testing"))]
thread_local! {
    pub static STOP_AFTER: std::cell::Cell<usize> = const { std::cell::Cell::new(usize::MAX) };
}
#[cfg(any(test, feature = "testing"))]
fn unflushed(folder: &Path) -> io::Result<()> {
    let left = STOP_AFTER.get();
    STOP_AFTER.set(left.wrapping_sub(1));
    if left == 0 {
        std::panic::resume_unwind(Box::new("the power went"));
    }
    let all = UNFLUSHED.held();
    let error = all.iter().find(|(one, _)| one == folder);
    error.map_or(Ok(()), |(_, code)| Err(io::Error::from_raw_os_error(*code)))
}
fn opened_folder(folder: &Path) -> io::Result<fs::File> {
    let mut options = raw::opening();
    #[cfg(not(windows))]
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt as _;
        use windows::Win32::Storage::FileSystem::FILE_FLAG_BACKUP_SEMANTICS;

        options.write(true).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0);
    }
    options.open(folder)
}
fn renamed_into_claim(from: &Path, to: &Path) -> io::Result<()> {
    if fs::symlink_metadata(from)?.is_dir() {
        if fs::symlink_metadata(to).is_ok() {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        return raw::rename(from, to);
    }
    if from.parent().map(crate::paths::disk_of) != to.parent().map(crate::paths::disk_of) {
        return Err(io::ErrorKind::CrossesDevices.into());
    }
    drop(raw::opening().write(true).create_new(true).open(to)?);
    raw::rename(from, to).inspect_err(|_| {
        if fs::symlink_metadata(to).is_ok_and(|left| left.len() == 0) {
            let _ = raw::remove_file(to);
        }
    })
}
pub fn respell(source: &Path, target: &Path) -> Result<(), String> {
    respelled(source, target)
        .and_then(|()| settled(target).inspect_err(|_| drop(respelled(target, source))))
        .map_err(|error| cannot("rename", source, &error))
}
fn respelled(source: &Path, target: &Path) -> io::Result<()> {
    let is_file = !source.is_dir();
    let step = crate::paths::first_spot(source, is_file, |one| fs::symlink_metadata(one).is_err());
    rename_unsettled(source, &step)?;
    rename_unsettled(&step, target).inspect_err(|_| drop(rename_unsettled(&step, source)))
}
fn moved_by(
    source: &Path,
    target: &Path,
    verb: &str,
    mut rename: impl FnMut(&Path, &Path) -> io::Result<()>,
    copy: impl FnOnce(&Path, &Path) -> Result<(), String>,
) -> Result<(), String> {
    match rename(source, target) {
        Ok(()) => return Ok(()),
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {}
        Err(error) => return Err(cannot(verb, source, &error)),
    }
    let away = temp_beside(source)?;
    let before = stamps(source).map_err(|error| cannot("read", source, &error))?;
    copy(source, target)?;
    if let Err(lost) = all_there(&before, target) {
        let _ = taken_away(target);
        return Err(cannot(verb, source, &lost));
    }
    let refused = match rename(source, &away) {
        Ok(()) if stamps(&away).is_ok_and(|now| now == before) => None,
        Ok(()) => {
            if let Err(error) = rename_new(&away, source) {
                crate::logs::note("warn", &cannot("put back", &away, &error));
            }
            Some("it changed meanwhile".to_owned())
        }
        Err(error) => Some(error.to_string()),
    };
    if let Some(why) = refused {
        if fs::symlink_metadata(source).is_ok() {
            let _ = taken_away(target);
        }
        return Err(cannot(verb, source, &why));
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
#[derive(PartialEq)]
struct Stamp {
    folder: bool,
    size: u64,
    modified: Option<std::time::SystemTime>,
    beside: Beside,
}
type Stamps = BTreeMap<PathBuf, Stamp>;
fn stamp(at: &Path) -> io::Result<Stamp> {
    let kind = fs::symlink_metadata(at)?;
    let folder = kind.is_dir();
    let beside = if cfg!(windows) && kind.is_symlink() { Beside::new() } else { beside(at)? };
    Ok(if folder {
        Stamp { folder, size: 0, modified: None, beside }
    } else {
        Stamp { folder, size: kind.len(), modified: kind.modified().ok(), beside }
    })
}
fn under(path: &Path, rel: &Path) -> PathBuf {
    if rel.as_os_str().is_empty() {
        path.to_path_buf()
    } else {
        path.join(rel)
    }
}
fn stamps(path: &Path) -> io::Result<Stamps> {
    let mut all = Stamps::new();
    let mut waiting = vec![PathBuf::new()];
    while let Some(rel) = waiting.pop() {
        let at = under(path, &rel);
        let one = stamp(&at)?;
        if one.folder {
            waiting.extend(things_in(&at)?.iter().map(|one| rel.join(one.file_name())));
        }
        all.insert(rel, one);
    }
    Ok(all)
}
fn all_there(before: &Stamps, target: &Path) -> Result<(), String> {
    for (rel, was) in before {
        let at = under(target, rel);
        let now = stamp(&at).map_err(|error| cannot("read", &at, &error))?;
        if (now.folder, now.size) != (was.folder, was.size) {
            return Err(format!("{} was not copied whole", at.display()));
        }
        if let Some((name, _)) =
            was.beside.iter().find(|(name, size)| now.beside.get(*name) != Some(size))
        {
            let name = name.to_string_lossy();
            return Err(format!("the other disk cannot keep what is stored with it ({name})"));
        }
    }
    Ok(())
}
pub fn into_itself(source: &Path, target: &Path) -> Result<(), String> {
    let real_target = crate::paths::real_entry(target);
    if let Some(why) = unnamed(&real_target) {
        return Err(format!("{} {why}", target.display()));
    }
    let folder = fs::symlink_metadata(source).is_ok_and(|kind| kind.is_dir());
    if lies_in(source, target)
        || (folder && fs::canonicalize(source).is_ok_and(|source| lies_in(&source, &real_target)))
    {
        return Err(format!("{} cannot go inside itself", source.display()));
    }
    Ok(())
}
pub fn entries_of(folder: &Path) -> io::Result<Vec<fs::DirEntry>> {
    every(fs::read_dir(folder)?)
}
pub fn things_in(folder: &Path) -> io::Result<Vec<fs::DirEntry>> {
    let mut all = entries_of(folder)?;
    all.retain(|one| !holds_what_is_beside(&one.path()));
    Ok(all)
}
fn every<T>(listing: impl Iterator<Item = io::Result<T>>) -> io::Result<Vec<T>> {
    listing.collect()
}
fn copy_or_nothing(source: &Path, target: &Path, links: Links, watch: Watch) -> Result<(), String> {
    if fs::symlink_metadata(target).is_ok() {
        return Err("something already lives there".to_owned());
    }
    into_itself(source, target)?;
    crate::pours::finish_in(source).map_err(|error| cannot("copy", source, &error))?;
    let temp = temp_beside(target)?;
    copy_all(source, &temp, links, watch)
        .and_then(|()| {
            named(&temp, target, &rename_unsettled)
                .and_then(|()| settled(target).inspect_err(|_| drop(taken_away(target))))
                .map_err(|error| cannot("copy", source, &error))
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
    let all = all.and_then(|()| settled_in(target));
    if all.is_err() {
        for one in &landed {
            let _ = taken_away(one);
        }
        let _ = raw::remove_dir(target);
        return all;
    }
    let _ = taken_away(temp);
    Ok(())
}
#[derive(Default)]
struct Laid {
    files: Vec<(PathBuf, PathBuf, u64)>,
    folders: Vec<(PathBuf, PathBuf, fs::Metadata)>,
}
fn round_of(files: &[(PathBuf, PathBuf, u64)]) -> usize {
    const FILES: usize = 1000;
    const BYTES: u64 = 256 << 20;
    let mut before = 0_u64;
    let fits = files.iter().take(FILES).take_while(|(_, _, size)| {
        let goes = before < BYTES;
        before = before.saturating_add(*size);
        goes
    });
    fits.count()
}
fn copy_all(source: &Path, target: &Path, links: Links, watch: Watch) -> Result<(), String> {
    let mut laid = Laid::default();
    lay_out(source, target, links, &mut laid)?;
    let watch = Mutex::new(watch);
    let mut left = laid.files.as_slice();
    while !left.is_empty() {
        let (round, later) = left.split_at(round_of(left));
        left = later;
        let unflushed = each_at_once(round, |(source, target, _)| {
            copied(source, target, &mut |file, more| (watch.held())(file, more))
                .map(|kind| (source, target, kind))
                .map_err(|error| cannot("copy", source, &error))
        })?;
        each_at_once(&unflushed, |(source, target, kind)| {
            let goes = (watch.held())(source, 0);
            let done =
                if goes { finished(target, kind) } else { Err(io::ErrorKind::Interrupted.into()) };
            done.map_err(|error| cannot("copy", source, &error))
        })?;
    }
    for (source, target, kind) in laid.folders.iter().rev() {
        #[cfg(unix)]
        beside_copied(source, target);
        match links {
            Links::Followed => settled_in(target),
            Links::Kept => finished(target, kind),
        }
        .map_err(|error| cannot("copy", source, &error))?;
    }
    Ok(())
}
fn lay_out(source: &Path, target: &Path, links: Links, laid: &mut Laid) -> Result<(), String> {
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
            return relinked(source, target, points);
        }
    }
    if !kind.is_dir() {
        laid.files.push((source.to_owned(), target.to_owned(), kind.len()));
        return Ok(());
    }
    folder_like(source, target).map_err(|error| cannot("copy", source, &error))?;
    laid.folders.push((source.to_owned(), target.to_owned(), kind));
    for entry in things_in(source).map_err(|error| cannot("read", source, &error))? {
        lay_out(&entry.path(), &target.join(entry.file_name()), links, laid)?;
    }
    Ok(())
}
fn finished(file: &Path, kind: &fs::Metadata) -> io::Result<()> {
    if kind.is_dir() {
        settled_in(file)?;
        if let (Ok(open), Ok(modified)) = (opened_folder(file), kind.modified()) {
            let _ = open.set_modified(modified);
        }
        let _ = fs::set_permissions(file, kind.permissions());
        return Ok(());
    }
    #[cfg(windows)]
    writable(file, &fs::symlink_metadata(file)?)?;
    let file = raw::opening().read(true).write(cfg!(windows)).open(file)?;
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
    #[cfg(unix)]
    beside_copied(source, target);
    linked.map_err(|error| cannot("copy", source, &error))
}
pub fn remove_empty(folder: impl AsRef<Path>) -> io::Result<()> {
    raw::remove_dir(folder.as_ref())
}
pub fn delete(path: impl AsRef<Path>) -> io::Result<()> {
    let path = path.as_ref();
    if !fs::symlink_metadata(path)?.is_dir() {
        taken_away(path)?;
        return settled(path);
    }
    let aside = temp_beside(path).map_err(io::Error::other)?.with_extension(GONE);
    let name = aside.file_name().unwrap_or_default().to_owned();
    DELETING.held().push(name.clone());
    let data = DATA.get();
    if let Some(data) = data {
        noted(data, |going| going.push(aside.clone()));
    }
    let done = rename_new(path, &aside).and_then(|()| {
        if cfg!(windows) {
            let _ = opened_up(&aside);
        }
        raw::remove_dir_all(&aside).inspect_err(|_| drop(rename_new(&aside, path)))
    });
    DELETING.held().retain(|one| *one != name);
    if let Some(data) = data {
        ended(data, &aside);
    }
    done
}
static DELETING: Mutex<Vec<OsString>> = Mutex::new(Vec::new());
static GOING: Kept<Vec<PathBuf>> = Kept::new("going.json", |_, _| Vec::new());
static DATA: OnceLock<PathBuf> = OnceLock::new();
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
    if is_gone(aside) && aside.parent().is_some_and(Path::is_dir) {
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
    let _ = opened_up(path);
    if kind.is_dir() {
        return raw::remove_dir_all(path);
    }
    match raw::remove_file(path) {
        Err(error) if kind.is_symlink() => raw::remove_dir(path).map_err(|_| error),
        done => done,
    }
}
fn opened_up(path: &Path) -> io::Result<()> {
    let kind = fs::symlink_metadata(path)?;
    if kind.is_symlink() {
        return Ok(());
    }
    writable(path, &kind)?;
    if kind.is_dir() {
        for one in entries_of(path)? {
            opened_up(&one.path())?;
        }
    }
    Ok(())
}
#[cfg(unix)]
fn writable(path: &Path, kind: &fs::Metadata) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt as _;

    if kind.is_dir() {
        fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}
#[cfg(windows)]
fn writable(path: &Path, kind: &fs::Metadata) -> io::Result<()> {
    let mut open = kind.permissions();
    #[allow(clippy::permissions_set_readonly_false)]
    open.set_readonly(false);
    fs::set_permissions(path, open)
}
#[cfg(all(any(test, feature = "testing"), windows))]
pub fn unreadable(path: &Path) -> Unreadable {
    use std::os::windows::fs::OpenOptionsExt as _;

    let opened = raw::opening().read(true).share_mode(0).open(path);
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
        beside, copy_kept, copy_kept_by, copy_whole, copy_whole_by, every, finished_delete,
        into_itself, move_whole, named, opened_folder, rename_new, renamed_into_claim,
        renamed_unless_taken, settled, unreadable, UNFLUSHED,
    };
    use crate::paths::link_to;
    use crate::Held as _;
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
        let dir = tempfile::tempdir().expect("a folder");
        opened_folder(dir.path()).and_then(|folder| folder.sync_all()).expect("synced");
        let broken = if cfg!(windows) { 1117 } else { 5 };
        for (name, code, done) in [("strange", 22, true), ("broken", broken, false)] {
            let folder = dir.path().join(name);
            fs::create_dir(&folder).expect("a folder");
            UNFLUSHED.held().push((folder.clone(), code));
            assert_eq!(settled(&folder.join("a.md")).is_ok(), done, "{name}");
        }
    }
    fn trip(dir: &Path) -> std::path::PathBuf {
        let trip = dir.join("Trip");
        fs::create_dir_all(trip.join("assets")).expect("the folders");
        crate::paths::put(trip.join("Trip.md"), "# Trip").expect("a note");
        crate::paths::put(trip.join("assets").join("map.png"), "map").expect("a picture");
        tag(&trip.join("Trip.md"), "red");
        tag(&trip.join("assets"), "blue");
        trip
    }
    const DOWNLOADED: &str = if cfg!(windows) {
        "Zone.Identifier"
    } else if cfg!(target_vendor = "apple") {
        "com.apple.quarantine"
    } else {
        "user.xdg.origin.url"
    };
    fn tag(at: &Path, colour: &str) {
        store(at, if cfg!(windows) { "tag" } else { "user.tag" }, colour);
    }
    fn store(at: &Path, name: &str, what: &str) {
        #[cfg(unix)]
        xattr::set(at, name, what.as_bytes()).expect("stored with it");
        #[cfg(windows)]
        crate::paths::put(format!("{}:{name}", at.display()), what).expect("stored with it");
    }
    fn tags(at: &Path) -> Vec<u64> {
        beside(at).expect("what is stored with it").into_values().collect()
    }
    fn whole_trip(at: &Path) {
        assert_eq!((tags(&at.join("Trip.md")), tags(&at.join("assets"))), (vec![3], vec![4]));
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
            let copied = copy_kept_by(from, &target, &mut |_, _| {
                assert!(comes || !target.exists(), "half a copy had the name");
                !comes || crate::paths::put(&target, "theirs").is_ok()
            });
            assert_eq!(copied.is_err(), comes, "{copied:?}");
            assert_eq!(comes, fs::read_to_string(&target).is_ok_and(|kept| kept == "theirs"));
            let beside = fs::read_dir(into.path()).expect("the folder").count();
            assert_eq!(beside, 1, "a piece was left");
        }
    }
    #[test]
    fn a_copy_stopped_while_it_is_flushed_leaves_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (source, target) = (dir.path().join("Many"), dir.path().join("Copy"));
        fs::create_dir_all(&source).expect("its folder");
        for at in 0..40 {
            crate::paths::put(source.join(format!("{at}.md")), "words").expect("a note");
        }
        let (mut told, mut whole) = (0, 0);
        let copied = copy_kept_by(&source, &target, &mut |_, more| {
            told += more;
            whole += u32::from(told == 200);
            whole < 20
        });
        assert!(copied.is_err(), "asked {whole} times after all bytes");
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 1, "a piece was left");
    }
    #[test]
    fn a_copy_of_many_files_is_whole_and_tells_each_byte_once() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (source, target) = (dir.path().join("Many"), dir.path().join("Copy"));
        let name = |at: usize| Path::new(&format!("{}", at % 7)).join(format!("{at}.md"));
        for at in 0..60 {
            let file = source.join(name(at));
            fs::create_dir_all(file.parent().expect("a folder")).expect("its folder");
            crate::paths::put(file, "a".repeat(at)).expect("a note");
        }
        let mut told = 0;
        copy_whole_by(&source, &target, &mut |_, more| {
            told += more;
            true
        })
        .expect("copied");
        assert_eq!(told, (0..60).sum::<u64>());
        for at in 0..60 {
            let kept = fs::read_to_string(target.join(name(at))).expect("the note");
            assert_eq!(kept, "a".repeat(at));
        }
    }
    #[test]
    fn a_folder_is_copied_though_another_program_reads_in_the_copy() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (source, target) = (trip(dir.path()), dir.path().join("Copy"));
        let mut read = Vec::new();
        copy_kept_by(&source, &target, &mut |_, _| {
            for beside in fs::read_dir(dir.path()).expect("the folder").flatten() {
                read.extend(fs::File::open(beside.path().join("Trip.md")).ok());
            }
            true
        })
        .expect("copied");
        assert!(!read.is_empty());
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
    fn a_folder_taken_away_and_not_put_back_keeps_its_copy_across_disks() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (source, target) = (trip(dir.path()), dir.path().join("Moved"));
        let mut across = across();
        let refused = moved_by(&source, &target, "move", |from, to| {
            across(from, to)?;
            Err(io::Error::other("the disk failed"))
        });
        assert!(refused.is_err_and(|said| said.contains("the disk failed")));
        assert!(!source.exists());
        whole_trip(&target);
        assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 2, "one of the two went");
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
    fn a_disk_that_cannot_keep_what_the_user_stored_with_a_file_gets_no_move_and_says_why() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = trip(dir.path());
        let page = source.join("Trip.md");
        store(&page, DOWNLOADED, "https://orden.so");
        let bare = |from: &Path, to: &Path| {
            crate::paths::put(to, fs::read(from).expect("words")).map_err(|error| error.to_string())
        };
        let target = dir.path().join("Moved.md");
        let refused = super::moved_by(&page, &target, "move", across(), bare);
        assert!(refused.is_err_and(|said| said.contains("tag")));
        whole_trip(&source);
        assert!(!target.exists(), "the copy stayed");
        crate::kept::delete_own_file(&page).expect("the tagged one");
        crate::paths::put(&page, "# Trip").expect("one without a tag");
        store(&page, DOWNLOADED, "https://orden.so");
        super::moved_by(&page, &target, "move", across(), bare).expect("only its origin is lost");
        assert!(!page.exists() && target.exists());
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
        let refused = super::delete(dir.path().join("Trip"));
        may(0o700).expect("all may go again");
        assert!(refused.is_err());
        whole_trip(&dir.path().join("Trip"));
        super::delete(dir.path().join("Trip")).expect("deleted");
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
