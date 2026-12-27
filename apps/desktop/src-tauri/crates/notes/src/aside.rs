use std::cell::Cell;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use orden_base::carry::{rename_unsettled, settled};
use orden_base::gone::no_such_name;
use orden_base::lane::off_the_runtime;
use orden_base::letters::within;
use orden_base::paths::{cannot, first_spot, MAX_DEPTH};
use orden_base::trees::Trees;
use sha2::{Digest as _, Sha256};

use crate::space_watch::ignored;
use crate::tree::MAX_ENTRIES;

const KIND: &str = ".orden-aside";
const FORMER: &str = ".orden.aside";
const MOST_NAME: usize = 255;

pub fn aside_of(target: &Path) -> Result<PathBuf, String> {
    let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
        return Err(format!("{} has no folder to write into", target.display()));
    };
    let name = fitted(&name.to_string_lossy(), MOST_NAME - 1 - KIND.len());
    Ok(parent.join(format!(".{name}{KIND}")))
}
fn fitted(name: &str, room: usize) -> String {
    if name.len() <= room {
        return name.to_owned();
    }
    let ending = name.rfind('.').filter(|&dot| dot > 0 && name.len() - dot <= room / 2);
    let ending = ending.and_then(|dot| name.get(dot..)).unwrap_or_default();
    let hash = format!("{:x}", Sha256::digest(name));
    let ending = format!("-{}{ending}", within(&hash, 16));
    format!("{}{ending}", within(name, room - ending.len()))
}
pub fn taken_from(aside: &str) -> Option<&str> {
    let aside = aside.strip_prefix('.')?;
    let name = aside.strip_suffix(KIND).or_else(|| {
        let (name, mark) = aside.strip_suffix(FORMER)?.rsplit_once('.')?;
        let (pid, take) = mark.split_once('-')?;
        let digits = |part: &str| !part.is_empty() && part.bytes().all(|one| one.is_ascii_digit());
        (digits(pid) && digits(take)).then_some(name)
    })?;
    (!matches!(name, "" | "." | "..")).then_some(name)
}
pub fn put_back(aside: &Path, target: &Path) -> Result<(), String> {
    let failed = Cell::new(None);
    let spot = first_spot(target, true, |one| match rename_unsettled(aside, one) {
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
    settled(&spot).map_err(|error| cannot("put back", target, &error))
}
pub fn kept_aside(target: &Path) -> bool {
    aside_of(target).is_ok_and(|aside| match fs::symlink_metadata(aside) {
        Ok(meta) => !meta.is_dir(),
        Err(error) => !no_such_name(&error),
    })
}
pub fn back_at(target: &Path) -> Result<(), String> {
    if kept_aside(target) {
        put_back(&aside_of(target)?, target)?;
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
