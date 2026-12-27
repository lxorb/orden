use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

pub(crate) const FOLDER: &str = "kept";
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Said {
    Value(String),
    Gone,
}
fn kept_file(folder: &Path, key: &str) -> PathBuf {
    folder.join(orden_base::words::hex(key.as_bytes()))
}
fn kept_key(name: &str) -> Option<String> {
    if !name.len().is_multiple_of(2) || name.is_empty() {
        return None;
    }
    let bytes: Option<Vec<u8>> = (0..name.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(name.get(at..at + 2)?, 16).ok())
        .collect();
    String::from_utf8(bytes?).ok()
}
fn write_down(folder: &Path, key: &str, said: &Said) -> Result<(), String> {
    orden_base::paths::made(folder)?;
    let bytes = serde_json::to_vec(said).map_err(|error| error.to_string())?;
    orden_base::paths::write_atomically(&kept_file(folder, key), &bytes)
}
fn kept_folder(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(orden_base::paths::config_dir(app)?.join(FOLDER))
}
pub(crate) fn keep_unless_said(folder: &Path, key: &str, value: String) -> Result<(), String> {
    if key.is_empty() {
        return Ok(());
    }
    let file = kept_file(folder, key);
    match orden_base::paths::if_there(&file, std::fs::symlink_metadata(&file)) {
        Ok(Some(_)) => Ok(()),
        Ok(None) => write_down(folder, key, &Said::Value(value)),
        Err(error) => Err(orden_base::paths::cannot("read", &file, &error)),
    }
}
#[cfg(test)]
pub(crate) fn forget_now(folder: &Path, key: &str) -> Result<(), String> {
    write_down(folder, key, &Said::Gone)
}
#[derive(Serialize, Default, Debug, PartialEq, Eq)]
pub struct Kept {
    pub(crate) values: BTreeMap<String, String>,
    gone: Vec<String>,
    written: BTreeMap<String, u64>,
}
pub(crate) fn read_back(folder: &Path) -> std::io::Result<Kept> {
    let mut kept = Kept::default();
    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        let Some(key) = entry.file_name().to_str().and_then(kept_key) else {
            continue;
        };
        let written = orden_base::clock::at(entry.metadata()?.modified()?);
        kept.written.insert(key.clone(), written);
        match serde_json::from_slice::<Said>(&std::fs::read(entry.path())?) {
            Ok(Said::Value(value)) => {
                kept.values.insert(key, value);
            }
            Ok(Said::Gone) => kept.gone.push(key),
            Err(_) => orden_base::logs::note("warn", &format!("kept: {key} is broken, left out")),
        }
    }
    Ok(kept)
}
fn left(folder: &Path) -> Result<Option<Kept>, String> {
    orden_base::paths::if_there(folder, read_back(folder)).map_err(|error| error.to_string())
}
pub(crate) fn taken(config: &Path) -> Result<(), String> {
    crate::old_engine::carried(config)?;
    orden_base::carry::delete(config.join(FOLDER)).map_err(|error| error.to_string())
}
#[tauri::command(async)]
pub fn kept_left(app: AppHandle) -> Result<Option<Kept>, String> {
    left(&kept_folder(&app)?)
}
#[tauri::command(async)]
pub fn kept_taken(app: AppHandle) -> Result<(), String> {
    taken(&orden_base::paths::config_dir(&app)?)
}
#[cfg(test)]
mod tests {
    use super::{kept_file, kept_key, left, read_back, write_down, Said};
    use std::path::Path;

    #[test]
    fn a_key_is_a_file_name_and_back() {
        let folder = Path::new("/kept");
        for key in ["orden:session", "orden:font/ui", "ü ✓", ""] {
            let file = kept_file(folder, key);
            let name = file.file_name().and_then(|one| one.to_str()).unwrap_or_default();
            if key.is_empty() {
                assert_eq!(kept_key(name), None);
            } else {
                assert_eq!(kept_key(name).as_deref(), Some(key));
            }
        }
        assert_eq!(kept_key("zz"), None);
        assert_eq!(kept_key("abc"), None);
    }
    #[test]
    fn what_was_written_and_taken_away_is_read_back() {
        let folder = tempfile::tempdir().expect("a folder");
        let folder = folder.path();
        for (key, said) in [
            ("orden:font", Said::Value("Inter".into())),
            ("orden:draft", Said::Value("words".into())),
            ("orden:old", Said::Gone),
            ("orden:font", Said::Value("Lato".into())),
        ] {
            write_down(folder, key, &said).expect("written");
        }
        let kept = read_back(folder).expect("read");
        assert_eq!(kept.values.get("orden:font").map(String::as_str), Some("Lato"));
        assert_eq!(kept.values.get("orden:draft").map(String::as_str), Some("words"));
        assert_eq!(kept.gone, vec!["orden:old".to_string()]);
        let file = std::fs::File::options()
            .write(true)
            .open(kept_file(folder, "orden:old"))
            .expect("opened");
        file.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(1)).expect("set");
        let again = read_back(folder).expect("read").written;
        assert_eq!(again.get("orden:old"), Some(&1000));
        assert_eq!(again.get("orden:font"), kept.written.get("orden:font"));
    }
    #[test]
    fn a_copy_that_cannot_be_read_is_told_from_one_that_is_not_there() {
        let folder = tempfile::tempdir().expect("a folder");
        let copy = folder.path().join("kept");
        assert_eq!(left(&copy), Ok(None));
        write_down(&copy, "orden:font", &Said::Value("Lato".into())).expect("written");
        orden_base::paths::put(kept_file(&copy, "orden:size"), b"{").expect("put");
        let kept = left(&copy).expect("read").expect("a copy");
        assert!(kept.values.keys().eq(["orden:font"]));
        assert!(kept.gone.is_empty() && kept.written.contains_key("orden:size"));
        std::fs::create_dir(kept_file(&copy, "orden:unread")).expect("a folder");
        assert!(left(&copy).is_err());
    }
}
