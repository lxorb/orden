use std::cell::Cell;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::{DirBuilderExt as _, MetadataExt as _};
use std::path::{Path, PathBuf};

use orden_base::paths::{below, disk_of as disk};
use percent_encoding::{percent_encode, AsciiSet, NON_ALPHANUMERIC};

const LONGEST: usize = 200;
const STICKY: u32 = 0o1000;
const IN_A_PATH: &AsciiSet =
    &NON_ALPHANUMERIC.remove(b'/').remove(b'-').remove(b'_').remove(b'.').remove(b'~');

pub fn binned(path: &Path) -> Result<PathBuf, super::Stays> {
    let real = really(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let path = real.as_path();
    let mut why = "there is no trash".to_owned();
    for (bin, top) in bins(path) {
        let from = top.and_then(|top| below(top, path)).unwrap_or(path);
        match room_in(&bin, from) {
            Ok(spot) => {
                orden_base::carry::move_whole(path, &spot, "trash")
                    .inspect_err(|_| forget(&spot))?;
                return Ok(spot);
            }
            Err(error) => why = format!("{}: {error}", bin.display()),
        }
    }
    Err(format!("{}: {why}", path.display()).into())
}
fn really(path: &Path) -> io::Result<PathBuf> {
    let folder = fs::canonicalize(path.parent().unwrap_or(path))?;
    Ok(folder.join(path.file_name().unwrap_or_default()))
}
pub fn forget(spot: &Path) {
    let _ = fs::remove_file(note_of(spot));
}
fn note_of(spot: &Path) -> PathBuf {
    let mut name = spot.file_name().unwrap_or_default().to_owned();
    name.push(".trashinfo");
    spot.with_file_name("..").join("info").join(name)
}
fn bins(path: &Path) -> Vec<(PathBuf, Option<&Path>)> {
    let folder = path.parent().unwrap_or(path);
    let here = disk(folder);
    let home = dirs::data_dir().map(|data| (data.join("Trash"), None));
    if home.as_ref().is_some_and(|(home, _)| disk(home) == here) {
        return home.into_iter().collect();
    }
    let top = folder.ancestors().take_while(|one| disk(one) == here).last().unwrap_or(folder);
    let me = fs::metadata("/proc/self").map_or(0, |one| one.uid());
    let shared = top.join(".Trash");
    let is_shared = fs::symlink_metadata(&shared)
        .is_ok_and(|kind| kind.is_dir() && kind.mode() & STICKY != 0)
        .then(|| shared.join(me.to_string()));
    let there = is_shared.into_iter().chain([top.join(format!(".Trash-{me}"))]);
    there.map(|bin| (bin, Some(top))).chain(home).collect()
}
fn room_in(bin: &Path, path: &Path) -> io::Result<PathBuf> {
    for folder in ["info", "files"] {
        fs::DirBuilder::new().recursive(true).mode(0o700).create(bin.join(folder))?;
    }
    let mut name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    while name.len() > LONGEST {
        name.pop();
    }
    let failed = Cell::new(None);
    let spot = orden_base::paths::first_spot(&bin.join("files").join(name), false, |spot| {
        let noted = fs::symlink_metadata(spot).is_err().then(|| noted(&note_of(spot), path));
        match noted {
            Some(Err(error)) if error.kind() != io::ErrorKind::AlreadyExists => {
                failed.set(Some(error));
                true
            }
            noted => noted.is_some_and(|noted| noted.is_ok()),
        }
    });
    failed.into_inner().map_or(Ok(spot), Err)
}
fn noted(note: &Path, path: &Path) -> io::Result<()> {
    let from = percent_encode(path.as_os_str().as_bytes(), IN_A_PATH);
    let when = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S");
    let words = format!("[Trash Info]\nPath={from}\nDeletionDate={when}\n");
    let mut file = fs::File::create_new(note)?;
    io::Write::write_all(&mut file, words.as_bytes())
        .and_then(|()| file.sync_all())
        .inspect_err(|_| drop(fs::remove_file(note)))
}
