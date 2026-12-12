use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;
use std::sync::{Mutex, PoisonError};

pub const FILE: &str = "app.lock";
pub const STARTING: &str = "app-starting.lock";
pub enum Claim {
    Ours(DataFolder),
    Guest,
}
pub enum DataFolder {
    Held(Holder),
    Unheld(Unheld),
}
pub struct Holder {
    _held: File,
    starting: Mutex<Option<File>>,
}
#[derive(Debug)]
pub enum Unheld {
    NoFolder,
    Broken(io::Error),
}
impl DataFolder {
    pub fn ready(&self) {
        if let Self::Held(holder) = self {
            holder.starting.lock().unwrap_or_else(PoisonError::into_inner).take();
        }
    }
    pub fn unheld(&self) -> Option<String> {
        match self {
            Self::Held(_) => None,
            Self::Unheld(Unheld::NoFolder) => {
                Some("the system names no folder for the app's data".to_owned())
            }
            Self::Unheld(Unheld::Broken(error)) => {
                Some(format!("the data folder could not be locked: {error}"))
            }
        }
    }
}
pub fn claim(data: Option<&Path>, wait: bool) -> Claim {
    let Some(data) = data else {
        return Claim::Ours(DataFolder::Unheld(Unheld::NoFolder));
    };
    match claimed(data, wait) {
        Ok(Some(holder)) => Claim::Ours(DataFolder::Held(holder)),
        Ok(None) => Claim::Guest,
        Err(error) => Claim::Ours(DataFolder::Unheld(Unheld::Broken(error))),
    }
}
fn claimed(data: &Path, wait: bool) -> io::Result<Option<Holder>> {
    std::fs::create_dir_all(data)?;
    let starting = opened(&data.join(STARTING))?;
    locked(&starting)?;
    let held = opened(&data.join(FILE))?;
    if wait {
        locked(&held)?;
    } else {
        match held.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => return Ok(None),
            Err(TryLockError::Error(error)) => return Err(error),
        }
    }
    Ok(Some(Holder { _held: held, starting: Mutex::new(Some(starting)) }))
}
fn opened(path: &Path) -> io::Result<File> {
    OpenOptions::new().read(true).write(true).create(true).truncate(false).open(path)
}
fn locked(file: &File) -> io::Result<()> {
    loop {
        match file.lock() {
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            done => return done,
        }
    }
}
