use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;
use std::sync::{Mutex, PoisonError};

pub const FILE: &str = "app.lock";
pub const STARTING: &str = "app-starting.lock";
pub const READY: &str = "app-ready.lock";
pub const LEAVING: &str = "app-leaving.lock";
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
    ready: File,
    leave: File,
    now: Mutex<Readiness>,
}
enum Readiness {
    Starting { _lock: File },
    Ready,
    Leaving,
}
#[derive(Debug)]
pub enum Unheld {
    NoFolder,
    Broken(io::Error),
}
impl DataFolder {
    pub fn ready(&self) -> io::Result<()> {
        let Self::Held(holder) = self else {
            return Ok(());
        };
        let mut now = holder.now.lock().unwrap_or_else(PoisonError::into_inner);
        if matches!(*now, Readiness::Starting { .. }) {
            locked(&holder.ready)?;
            *now = Readiness::Ready;
        }
        Ok(())
    }
    pub fn leaving(&self) {
        let Self::Held(holder) = self else {
            return;
        };
        let mut now = holder.now.lock().unwrap_or_else(PoisonError::into_inner);
        if !matches!(*now, Readiness::Ready) || locked(&holder.leave).is_err() {
            return;
        }
        if holder.ready.unlock().is_ok() {
            *now = Readiness::Leaving;
        } else {
            let _ = holder.leave.unlock();
        }
    }
    pub fn back(&self) -> io::Result<()> {
        let Self::Held(holder) = self else {
            return Ok(());
        };
        let mut now = holder.now.lock().unwrap_or_else(PoisonError::into_inner);
        if matches!(*now, Readiness::Leaving) {
            locked(&holder.ready)?;
            *now = Readiness::Ready;
            holder.leave.unlock()?;
        }
        Ok(())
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
    let ready = opened(&data.join(READY))?;
    let leave = opened(&data.join(LEAVING))?;
    if !tried(&held)? {
        let before = if wait { Beside::Ending } else { beside(data, &held, &ready, &leave)? };
        match before {
            Beside::Ready => return Ok(None),
            Beside::Gone => {}
            Beside::Ending => {
                waiting(data);
                locked(&held)?;
            }
        }
    }
    Ok(Some(Holder {
        _held: held,
        ready,
        leave,
        now: Mutex::new(Readiness::Starting { _lock: starting }),
    }))
}
enum Beside {
    Ready,
    Gone,
    Ending,
}
fn beside(data: &Path, held: &File, ready: &File, leave: &File) -> io::Result<Beside> {
    loop {
        if !tried(ready)? {
            return Ok(Beside::Ready);
        }
        ready.unlock()?;
        if tried(leave)? {
            leave.unlock()?;
            return Ok(Beside::Ending);
        }
        waiting(data);
        locked(leave)?;
        leave.unlock()?;
        if tried(held)? {
            return Ok(Beside::Gone);
        }
    }
}
fn waiting(data: &Path) {
    eprintln!("orden: waiting for the Orden before this one on {} to end", data.display());
}
fn tried(file: &File) -> io::Result<bool> {
    match file.try_lock() {
        Ok(()) => Ok(true),
        Err(TryLockError::WouldBlock) => Ok(false),
        Err(TryLockError::Error(error)) => Err(error),
    }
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
