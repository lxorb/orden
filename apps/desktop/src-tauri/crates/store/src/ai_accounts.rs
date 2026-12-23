use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use orden_base::kept;
use orden_base::paths::{cannot, write_privately};
use orden_base::Held as _;
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter};

const EVENT: &str = "orden://ai-accounts";
const MOST_BYTES: usize = 256 * 1024;
const SHELF: &str = "shelf.json";
static ACCOUNTS: kept::Kept<Map<String, Value>> = kept::Kept::new(SHELF, |_, _| Map::new());
static BRINGING: Mutex<()> = Mutex::new(());
fn accounts(root: &Path) -> Result<&'static kept::Kept<Map<String, Value>>, String> {
    let (shelf, earlier) = (root.join(SHELF), root.join("accounts.json"));
    let _held = BRINGING.held();
    if !shelf.try_exists().map_err(|error| cannot("read", &shelf, &error))? {
        match fs::read(&earlier) {
            Ok(text) => write_privately(&shelf, &text)?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(cannot("read", &earlier, &error)),
        }
    }
    Ok(&ACCOUNTS)
}
pub(crate) fn ours(webview: &tauri::Webview) -> Result<(), String> {
    let label = webview.label();
    #[cfg(desktop)]
    let own = orden_base::labels::is_document_window(label);
    #[cfg(mobile)]
    let own = true;
    if own && label == webview.window().label() {
        Ok(())
    } else {
        Err("only Orden's own window may ask that".into())
    }
}
pub fn root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(orden_base::paths::data_dir(app)?.join("ai"))
}
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Kept {
    text: Option<String>,
    stamp: String,
}
fn stamped(accounts: &Map<String, Value>) -> Result<Kept, String> {
    if accounts.is_empty() {
        return Ok(Kept { text: None, stamp: String::new() });
    }
    let text = serde_json::to_string(accounts).map_err(|error| error.to_string())?;
    let stamp = format!("{:016x}", orden_base::paths::fnv1a(text.as_bytes()));
    Ok(Kept { text: Some(text), stamp })
}
pub fn read(root: &Path) -> Result<Kept, String> {
    stamped(&accounts(root)?.read(root)?)
}
pub fn write(root: &Path, text: &str, over: &str) -> Result<String, String> {
    if text.len() > MOST_BYTES {
        return Err("too many accounts to keep".into());
    }
    let next: Map<String, Value> =
        serde_json::from_str(text).map_err(|_| "that is not the accounts".to_owned())?;
    accounts(root)?.update(root, |accounts| {
        if stamped(accounts)?.stamp != over {
            return Err("stale".into());
        }
        *accounts = next;
        Ok(stamped(accounts)?.stamp)
    })
}
#[cfg(desktop)]
pub fn home_dir(root: &Path, name: &str) -> Result<PathBuf, String> {
    if orden_base::words::is_id(name, 64) {
        Ok(root.join("homes").join(name))
    } else {
        Err(format!("{name} is not a sign-in"))
    }
}
#[tauri::command(async)]
pub fn ai_accounts_read(webview: tauri::Webview, app: AppHandle) -> Result<Kept, String> {
    ours(&webview)?;
    read(&root(&app)?)
}
#[tauri::command(async)]
pub fn ai_accounts_write(
    webview: tauri::Webview,
    app: AppHandle,
    text: String,
    stamp: String,
) -> Result<String, String> {
    ours(&webview)?;
    let written = write(&root(&app)?, &text, &stamp)?;
    let _ = app.emit(EVENT, &written);
    Ok(written)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_accounts_file_reads_as_none_kept_and_lies_beside_the_next_one() {
        let root = folder("damaged");
        fs::create_dir_all(&root).expect("made");
        orden_base::paths::put(root.join("accounts.json"), r#"{"accounts":[{"#).expect("cut short");
        assert_eq!(read(&root).expect("read"), Kept { text: None, stamp: String::new() });
        write(&root, r#"{"accounts":[]}"#, "").expect("written over nothing");
        let copy = fs::read_to_string(root.join("shelf.unread.json")).expect("the copy");
        assert_eq!(copy, r#"{"accounts":[{"#);
        let _ = orden_base::carry::delete(&root);
    }
    #[test]
    fn what_an_earlier_version_kept_is_taken_over_once_and_stays_as_it_left_it() {
        let root = folder("earlier");
        fs::create_dir_all(&root).expect("made");
        let earlier = root.join("accounts.json");
        orden_base::paths::put(&earlier, r#"{"a":1}"#).expect("the earlier version");
        let kept = read(&root).expect("read");
        assert_eq!(kept.text.as_deref(), Some(r#"{"a":1}"#));
        write(&root, r#"{"a":2}"#, &kept.stamp).expect("written over it");
        assert_eq!(fs::read_to_string(&earlier).expect("left"), r#"{"a":1}"#);
        orden_base::paths::put(&earlier, r#"{"a":3}"#).expect("the earlier version again");
        assert_eq!(read(&root).expect("read").text.as_deref(), Some(r#"{"a":2}"#));
        let _ = orden_base::carry::delete(&root);
    }
    fn folder(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("orden-ai-accounts-{name}-{}", std::process::id()));
        let _ = orden_base::carry::delete(&dir);
        dir
    }
    #[test]
    fn nothing_kept_reads_as_no_text_and_the_empty_stamp() {
        let root = folder("none");
        assert_eq!(read(&root).expect("read"), Kept { text: None, stamp: String::new() });
    }
    #[test]
    fn a_write_reads_back_with_its_stamp() {
        let root = folder("round");
        let stamp = write(&root, r#"{"accounts":[]}"#, "").expect("written");
        let kept = read(&root).expect("read");
        assert_eq!(kept.text.as_deref(), Some(r#"{"accounts":[]}"#));
        assert_eq!(kept.stamp, stamp);
        assert_eq!(stamp.len(), 16);
        let _ = orden_base::carry::delete(&root);
    }
    #[test]
    fn a_write_over_a_text_that_changed_since_is_refused() {
        let root = folder("stale");
        let first = write(&root, r#"{"a":1}"#, "").expect("first");
        write(&root, r#"{"a":2}"#, &first).expect("second");
        assert_eq!(write(&root, r#"{"a":3}"#, &first), Err("stale".to_owned()));
        assert_eq!(write(&root, r#"{"a":4}"#, ""), Err("stale".to_owned()));
        assert_eq!(read(&root).expect("read").text.as_deref(), Some(r#"{"a":2}"#));
        let _ = orden_base::carry::delete(&root);
    }
    #[cfg(desktop)]
    #[test]
    fn a_home_is_always_a_folder_under_the_homes() {
        let root = PathBuf::from("ai");
        assert_eq!(home_dir(&root, "codex-2"), Ok(root.join("homes").join("codex-2")));
        for bad in ["", "..", "../x", "a/b", "a\\b", "C:", &"x".repeat(65)] {
            assert!(home_dir(&root, bad).is_err(), "{bad:?}");
        }
    }
    #[test]
    fn only_an_object_is_kept() {
        let root = folder("shape");
        for text in ["[]", "nonsense", "\"x\"", ""] {
            assert!(write(&root, text, "").is_err(), "{text:?}");
        }
        assert!(write(&root, &format!("{{\"a\":\"{}\"}}", "x".repeat(MOST_BYTES)), "").is_err());
        assert_eq!(read(&root).expect("read").text, None);
    }
}
