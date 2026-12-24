use orden_base::Held as _;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter as _, Manager as _, Webview};

const SCRIPT: &str = include_str!("kept.js");
const EMPTY: &str = "/* kept */ { values: {}, gone: [] }";
pub(crate) const FOLDER: &str = "kept";
const REFUSED: &str = "orden://kept-refused";
const ON_DISK_WITHIN: Duration = Duration::from_secs(2);
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Said {
    Value(String),
    Gone,
}
#[derive(Default)]
struct Owed(Mutex<BTreeMap<String, Said>>);
static OWED: Owed = Owed(Mutex::new(BTreeMap::new()));
static READ: Mutex<Option<Kept>> = Mutex::new(None);
impl Owed {
    fn owe(&self, key: String, said: Said) {
        self.0.held().insert(key, said);
    }
    fn landed(&self, folder: &Path) -> Result<(), String> {
        let due = self.0.held().clone();
        let mut landed = Ok(());
        for (key, said) in &due {
            if let Err(error) = write_down(folder, key, said) {
                landed = Err(error);
                continue;
            }
            let mut owed = self.0.held();
            if owed.get(key) == Some(said) {
                owed.remove(key);
            }
        }
        landed
    }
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
type Told = Box<dyn FnOnce(Result<(), String>) + Send>;
fn settle(app: &AppHandle, told: Told) {
    static LANE: OnceLock<Sender<(AppHandle, Told)>> = OnceLock::new();
    let lane = LANE.get_or_init(|| {
        orden_base::lane::lane(|(app, told): (AppHandle, Told)| {
            told(kept_folder(&app).and_then(|folder| OWED.landed(&folder)));
        })
    });
    let _ = lane.send((app.clone(), told));
}
fn owe(webview: Webview, key: String, said: Said) {
    OWED.owe(key, said);
    let app = webview.app_handle().clone();
    let told = move |landed: Result<(), String>| {
        if let Err(error) = landed {
            orden_base::logs::say(webview.app_handle(), "warn", &format!("kept: {error}"));
            let _ = webview.emit_to(webview.label(), REFUSED, ());
        }
    };
    settle(&app, Box::new(told));
}
pub fn settled(app: &AppHandle) -> Option<bool> {
    let (told, heard) = channel();
    let told = move |landed: Result<(), String>| {
        let _ = told.send(landed.is_ok());
    };
    settle(app, Box::new(told));
    heard.recv_timeout(ON_DISK_WITHIN).ok()
}
#[tauri::command(async)]
pub fn kept_refused(app: AppHandle) -> bool {
    settled(&app) == Some(false)
}
#[tauri::command]
pub fn kept_write(webview: Webview, key: String, value: String) {
    owe(webview, key, Said::Value(value));
}
#[tauri::command]
pub fn kept_forget(webview: Webview, key: String) {
    owe(webview, key, Said::Gone);
}
pub(crate) fn keep_unless_said(folder: &Path, key: &str, value: String) -> Result<(), String> {
    if key.is_empty() || kept_file(folder, key).exists() {
        return Ok(());
    }
    write_down(folder, key, &Said::Value(value))
}
#[cfg(test)]
pub(crate) fn forget_now(folder: &Path, key: &str) -> Result<(), String> {
    write_down(folder, key, &Said::Gone)
}
#[derive(Serialize, Default, Debug, PartialEq, Eq)]
pub(crate) struct Kept {
    pub(crate) values: BTreeMap<String, String>,
    gone: Vec<String>,
}
pub(crate) fn read_back(folder: &Path) -> Kept {
    let mut kept = Kept::default();
    let Ok(entries) = std::fs::read_dir(folder) else {
        return kept;
    };
    for entry in entries.flatten() {
        let Some(key) = entry.file_name().to_str().and_then(kept_key) else {
            continue;
        };
        let Ok(text) = std::fs::read(entry.path()) else {
            continue;
        };
        match serde_json::from_slice::<Said>(&text) {
            Ok(Said::Value(value)) => {
                kept.values.insert(key, value);
            }
            Ok(Said::Gone) => kept.gone.push(key),
            Err(_) => {}
        }
    }
    kept
}
pub fn read_kept(app: &AppHandle) {
    let kept = kept_folder(app).map(|folder| read_back(&folder)).unwrap_or_default();
    *READ.held() = Some(kept);
}
pub fn kept_script() -> String {
    kept_script_of(READ.held().take().unwrap_or_default())
}
pub(crate) fn kept_script_of(kept: Kept) -> String {
    let json = serde_json::to_string(&kept)
        .unwrap_or_else(|_| r#"{"values":{},"gone":[]}"#.to_string())
        .replace('<', "\\u003c");
    SCRIPT.replace(EMPTY, &json)
}
#[cfg(test)]
mod tests {
    use super::{kept_file, kept_key, read_back, write_down, Owed, Said, EMPTY, SCRIPT};
    use orden_base::Held as _;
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
        let kept = read_back(folder);
        assert_eq!(kept.values.get("orden:font").map(String::as_str), Some("Lato"));
        assert_eq!(kept.values.get("orden:draft").map(String::as_str), Some("words"));
        assert_eq!(kept.gone, vec!["orden:old".to_string()]);
    }
    #[test]
    fn what_the_disk_refused_is_owed_until_it_is_written() {
        let home = tempfile::tempdir().expect("a folder");
        let folder = home.path().join("kept");
        let full = kept_file(&folder, "orden:font");
        std::fs::create_dir_all(&full).expect("a folder in its place");

        let owed = Owed::default();
        owed.owe("orden:font".into(), Said::Value("Lato".into()));
        assert!(owed.landed(&folder).is_err());

        std::fs::remove_dir(&full).expect("room again");
        owed.owe("orden:size".into(), Said::Value("12".into()));
        assert_eq!(owed.landed(&folder), Ok(()));
        let kept = read_back(&folder);
        assert_eq!(kept.values.get("orden:font").map(String::as_str), Some("Lato"));
        assert_eq!(kept.values.get("orden:size").map(String::as_str), Some("12"));
        assert!(owed.0.held().is_empty());
    }
    #[test]
    fn the_script_puts_back_and_follows() {
        assert!(SCRIPT.contains(EMPTY));
        assert!(SCRIPT.contains("'kept_write'"));
        assert!(SCRIPT.contains("'kept_forget'"));
        assert!(SCRIPT.contains("sessionStorage"));
    }
}
