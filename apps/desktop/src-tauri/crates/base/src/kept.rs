use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{de::DeserializeOwned, Serialize};

use crate::paths::{cannot, first_spot, made, write_atomically, write_privately};
use crate::Held as _;

pub struct Word(&'static str);
impl Word {
    pub const fn new(file: &'static str) -> Self {
        Self(file)
    }
    pub fn at(&self, dir: &Path) -> PathBuf {
        dir.join(self.0)
    }
    pub fn read(&self, dir: &Path) -> Result<Option<String>, String> {
        let path = self.at(dir);
        match fs::read_to_string(&path) {
            Ok(said) => Ok(Some(said.trim().to_owned())),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(cannot("read", &path, &error)),
        }
    }
    pub fn is(&self, dir: &Path, word: &str) -> bool {
        self.read(dir).is_ok_and(|said| said.as_deref() == Some(word))
    }
    pub fn keep(&self, dir: &Path, word: &str) -> Result<(), String> {
        made(dir)?;
        write_atomically(&self.at(dir), word.as_bytes())
    }
}
pub enum Start<'a> {
    Missing,
    Broken(&'a Path),
}
pub struct Kept<T> {
    lock: Mutex<()>,
    file: &'static str,
    start: fn(Start, &Path) -> T,
}
impl<T: Serialize + DeserializeOwned> Kept<T> {
    pub const fn new(file: &'static str, start: fn(Start, &Path) -> T) -> Self {
        Self { lock: Mutex::new(()), file, start }
    }
    pub fn read(&self, dir: &Path) -> Result<T, String> {
        let _held = self.lock.held();
        self.load(dir)
    }
    pub fn update<R>(
        &self,
        dir: &Path,
        change: impl FnOnce(&mut T) -> Result<R, String>,
    ) -> Result<R, String> {
        let _held = self.lock.held();
        let mut kept = self.load(dir)?;
        let made = change(&mut kept)?;
        self.save(dir, &kept)?;
        Ok(made)
    }
    pub fn forget_copies(&self, dir: &Path) -> Result<(), String> {
        let _held = self.lock.held();
        let stem = Path::new(self.file).with_extension("unread");
        let ours = |one: &fs::DirEntry| {
            one.file_name().to_string_lossy().starts_with(&*stem.to_string_lossy())
        };
        let found = match fs::read_dir(dir) {
            Ok(found) => found,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(error) => return Err(cannot("read", dir, &error)),
        };
        found.flatten().filter(ours).map(|one| one.path()).try_for_each(|one| {
            fs::remove_file(&one).map_err(|error| cannot("delete", &one, &error))
        })
    }
    fn load(&self, dir: &Path) -> Result<T, String> {
        let path = dir.join(self.file);
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok((self.start)(Start::Missing, dir))
            }
            Err(error) => return Err(cannot("read", &path, &error)),
        };
        if let Ok(kept) = serde_json::from_slice(&bytes) {
            return Ok(kept);
        }
        if serde_json::from_slice::<serde_json::Value>(&bytes).is_ok() {
            return Err(cannot("read", &path, &"it is not in a form this version knows"));
        }
        self.begun_again(dir, &path, &bytes)
    }
    fn begun_again(&self, dir: &Path, path: &Path, broken: &[u8]) -> Result<T, String> {
        let free = |one: &Path| fs::symlink_metadata(one).is_err();
        let aside = first_spot(&path.with_extension("unread.json"), true, free);
        let kept = (self.start)(Start::Broken(&aside), dir);
        write_privately(&aside, broken)?;
        if let Err(error) = self.save(dir, &kept) {
            if fs::read(path).is_ok_and(|now| now == broken) {
                let _ = fs::remove_file(&aside);
            }
            return Err(error);
        }
        crate::logs::note(
            "warn",
            &format!(
                "{} is damaged, so it is kept as {} and begun again",
                path.display(),
                aside.display()
            ),
        );
        Ok(kept)
    }
    fn save(&self, dir: &Path, kept: &T) -> Result<(), String> {
        made(dir)?;
        let path = dir.join(self.file);
        let text = serde_json::to_vec(kept).map_err(|error| cannot("write", &path, &error))?;
        if serde_json::from_slice::<T>(&text).is_err() {
            return Err(cannot("write", &path, &"it could not be read again"));
        }
        write_privately(&path, &text)
    }
}
