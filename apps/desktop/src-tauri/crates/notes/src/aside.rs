use std::borrow::Cow;
use std::cell::Cell;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use orden_base::carry::rename_new;
use orden_base::lane::off_the_runtime;
use orden_base::paths::{cannot, first_spot, MAX_DEPTH};
use orden_base::trees::Trees;

use crate::space_watch::ignored;
use crate::tree::MAX_ENTRIES;

const KIND: &str = ".orden.aside";
const MOST_NAME: usize = 255;
static TAKES: AtomicU64 = AtomicU64::new(0);

pub fn aside_of(target: &Path) -> Result<PathBuf, String> {
    let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
        return Err(format!("{} has no folder to write into", target.display()));
    };
    let mark = format!(".{}-{}{KIND}", std::process::id(), TAKES.fetch_add(1, Ordering::Relaxed));
    let name = name.to_string_lossy();
    Ok(parent.join(format!(".{}{mark}", fitted(&name, MOST_NAME - 1 - mark.len()))))
}
fn fitted(name: &str, room: usize) -> Cow<'_, str> {
    if name.len() <= room {
        return Cow::Borrowed(name);
    }
    let ending = name.rfind('.').filter(|&dot| dot > 0 && name.len() - dot <= room / 2);
    let ending = ending.map_or("", |dot| &name[dot..]);
    let mut end = room - ending.len();
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    Cow::Owned(format!("{}{ending}", &name[..end]))
}
fn taken_from(aside: &str) -> Option<&str> {
    let (name, mark) = aside.strip_prefix('.')?.strip_suffix(KIND)?.rsplit_once('.')?;
    let (pid, take) = mark.split_once('-')?;
    let digits = |part: &str| !part.is_empty() && part.bytes().all(|one| one.is_ascii_digit());
    (digits(pid) && digits(take) && !matches!(name, "" | "." | "..")).then_some(name)
}
pub fn put_back(aside: &Path, target: &Path) -> Result<(), String> {
    let failed = Cell::new(None);
    let spot = first_spot(target, true, |one| match rename_new(aside, one) {
        Ok(()) => true,
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => false,
        Err(_) if fs::symlink_metadata(one).is_ok() => false,
        Err(error) => {
            failed.set(Some(error));
            true
        }
    });
    if let Some(error) = failed.into_inner() {
        eprintln!("orden: {}", cannot("put back", aside, &error));
        return Err(cannot("put back", target, &error));
    }
    if spot != target {
        eprintln!("orden: {} was put back as {}", target.display(), spot.display());
    }
    Ok(())
}
pub async fn restored_in(root: PathBuf, trees: Trees) -> Result<(), String> {
    restored_from(off_the_runtime(move || left_in(&root)).await, trees).await
}
pub fn left_in(root: &Path) -> Vec<PathBuf> {
    let (mut left, mut entries) = (Vec::new(), MAX_ENTRIES);
    asides_in(root, 0, &mut entries, &mut left);
    left
}
pub async fn restored_from(left: Vec<PathBuf>, trees: Trees) -> Result<(), String> {
    if left.is_empty() {
        return Ok(());
    }
    trees
        .held_off(move || {
            let mut all = Ok(());
            for aside in &left {
                all = all.and(restored(aside));
            }
            all
        })
        .await
}
fn asides_in(dir: &Path, depth: usize, entries: &mut usize, left: &mut Vec<PathBuf>) {
    let Ok(listed) = fs::read_dir(dir) else {
        return;
    };
    for entry in listed.filter_map(Result::ok) {
        let Some(rest) = entries.checked_sub(1) else {
            return;
        };
        *entries = rest;
        let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else {
            continue;
        };
        if kind.is_dir() {
            if depth + 1 < MAX_DEPTH && !ignored(&name) {
                asides_in(&entry.path(), depth + 1, entries, left);
            }
        } else if taken_from(&name).is_some() {
            left.push(entry.path());
        }
    }
}
fn restored(aside: &Path) -> Result<(), String> {
    let Some(name) = aside.file_name().and_then(OsStr::to_str).and_then(taken_from) else {
        return Ok(());
    };
    if fs::symlink_metadata(aside).is_err() {
        return Ok(());
    }
    put_back(aside, &aside.with_file_name(name))
}
