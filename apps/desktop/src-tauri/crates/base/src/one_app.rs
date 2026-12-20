use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;
use std::sync::{mpsc, Mutex, PoisonError};
use std::time::Duration;

pub const FILE: &str = "app.lock";
pub const STARTING: &str = "app-starting.lock";
pub const READY: &str = "app-ready.lock";
pub enum Claim {
    Ours(DataFolder),
    HandedOver,
    Guest,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turn {
    Start(Duration),
    Relaunch,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
    Taken,
    Unheard,
    Unasked,
}
pub enum DataFolder {
    Held(Holder),
    Unheld(Unheld),
}
pub struct Holder {
    _held: File,
    ready: Mutex<Option<File>>,
    starting: Mutex<Option<File>>,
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
        let mut starting = holder.starting.lock().unwrap_or_else(PoisonError::into_inner);
        if starting.is_none() {
            return Ok(());
        }
        if let Some(ready) = holder.ready.lock().unwrap_or_else(PoisonError::into_inner).as_ref() {
            locked(ready)?;
        }
        starting.take();
        Ok(())
    }
    pub fn leaving(&self) {
        if let Self::Held(holder) = self {
            if let Some(ready) = holder.ready.lock().unwrap_or_else(PoisonError::into_inner).take()
            {
                let _ = ready.unlock();
            }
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
pub fn claim(data: Option<&Path>, turn: Turn, ask: impl FnOnce() -> Answer) -> Claim {
    let Some(data) = data else {
        return Claim::Ours(DataFolder::Unheld(Unheld::NoFolder));
    };
    claimed(data, turn, ask)
        .unwrap_or_else(|error| Claim::Ours(DataFolder::Unheld(Unheld::Broken(error))))
}
fn claimed(data: &Path, turn: Turn, ask: impl FnOnce() -> Answer) -> io::Result<Claim> {
    std::fs::create_dir_all(data)?;
    let starting = opened(&data.join(STARTING))?;
    locked(&starting)?;
    let mut held = opened(&data.join(FILE))?;
    if !tried(&held)? {
        let within = match turn {
            Turn::Relaunch => None,
            Turn::Start(within) => {
                let ready = opened(&data.join(READY))?;
                if tried(&ready)? {
                    ready.unlock()?;
                } else {
                    match ask() {
                        Answer::Taken => return Ok(Claim::HandedOver),
                        Answer::Unasked => return Ok(Claim::Guest),
                        Answer::Unheard => {}
                    }
                }
                Some(within)
            }
        };
        eprintln!("orden: waiting for the Orden before this one on {} to end", data.display());
        let Some(ended) = awaited(held, within)? else {
            return Ok(Claim::Guest);
        };
        held = ended;
    }
    let ready = Mutex::new(Some(opened(&data.join(READY))?));
    Ok(Claim::Ours(DataFolder::Held(Holder {
        _held: held,
        ready,
        starting: Mutex::new(Some(starting)),
    })))
}
fn awaited(file: File, within: Option<Duration>) -> io::Result<Option<File>> {
    let Some(within) = within else {
        return locked(&file).map(|()| Some(file));
    };
    let (tell, heard) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tell.send(locked(&file).map(|()| file));
    });
    heard.recv_timeout(within).map_or(Ok(None), |got| got.map(Some))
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
