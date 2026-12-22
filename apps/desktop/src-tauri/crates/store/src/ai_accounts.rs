use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager};

const EVENT: &str = "orden://ai-accounts";
const MOST_BYTES: usize = 256 * 1024;
static ACCOUNTS: orden_base::kept::Kept<Map<String, Value>> =
    orden_base::kept::Kept::new("accounts.json", |_, _| Map::new());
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
    let folder = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("could not find the app's data folder: {error}"))?;
    Ok(folder.join("ai"))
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
    stamped(&ACCOUNTS.read(root)?)
}
pub fn write(root: &Path, text: &str, over: &str) -> Result<String, String> {
    if text.len() > MOST_BYTES {
        return Err("too many accounts to keep".into());
    }
    let next: Map<String, Value> =
        serde_json::from_str(text).map_err(|_| "that is not the accounts".to_owned())?;
    ACCOUNTS.update(root, |accounts| {
        if stamped(accounts)?.stamp != over {
            return Err("stale".into());
        }
        *accounts = next;
        Ok(stamped(accounts)?.stamp)
    })
}
#[cfg(desktop)]
pub fn has_own_home(root: &Path, id: &str, kind: &str) -> Result<bool, String> {
    if !matches!(kind, "claude-code" | "codex" | "gemini-cli") {
        return Ok(false);
    }
    let kept = ACCOUNTS.read(root)?;
    if kept.is_empty() {
        return Ok(false);
    }
    let account = kept
        .get("accounts")
        .and_then(Value::as_array)
        .and_then(|all| all.iter().find(|one| one.get("id").and_then(Value::as_str) == Some(id)));
    match account {
        None => Err(format!("{id} is not an account")),
        Some(one) => Ok(one.get("kind").and_then(Value::as_str) == Some(kind)
            && one.get("own").and_then(Value::as_bool) == Some(true)),
    }
}
#[cfg(desktop)]
pub fn home_dir(root: &Path, id: &str) -> Result<PathBuf, String> {
    let fits = !id.is_empty()
        && id.len() <= 64
        && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
    if fits {
        Ok(root.join("homes").join(id))
    } else {
        Err(format!("{id} is not an account"))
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
    use std::fs;

    #[test]
    fn a_damaged_accounts_file_reads_as_none_kept_and_lies_beside_the_next_one() {
        let root = folder("damaged");
        fs::create_dir_all(&root).expect("made");
        fs::write(root.join("accounts.json"), r#"{"accounts":[{"#).expect("cut short");
        assert_eq!(read(&root).expect("read"), Kept { text: None, stamp: String::new() });
        write(&root, r#"{"accounts":[]}"#, "").expect("written over nothing");
        let copy = fs::read_to_string(root.join("accounts.unread.json")).expect("the copy");
        assert_eq!(copy, r#"{"accounts":[{"#);
        let _ = fs::remove_dir_all(&root);
    }
    fn folder(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("orden-ai-accounts-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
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
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn a_write_over_a_text_that_changed_since_is_refused() {
        let root = folder("stale");
        let first = write(&root, r#"{"a":1}"#, "").expect("first");
        write(&root, r#"{"a":2}"#, &first).expect("second");
        assert_eq!(write(&root, r#"{"a":3}"#, &first), Err("stale".to_owned()));
        assert_eq!(write(&root, r#"{"a":4}"#, ""), Err("stale".to_owned()));
        assert_eq!(read(&root).expect("read").text.as_deref(), Some(r#"{"a":2}"#));
        let _ = fs::remove_dir_all(&root);
    }
    #[cfg(desktop)]
    #[test]
    fn only_a_second_sign_in_to_that_program_has_a_home_of_its_own() {
        let root = folder("homes");
        let text = r#"{"accounts":[
            {"id":"claude-code","kind":"claude-code","name":"","model":""},
            {"id":"claude-code-2","kind":"claude-code","name":"","model":"","own":true},
            {"id":"anthropic","kind":"anthropic","name":"","model":"","own":true}
        ]}"#;
        write(&root, text, "").expect("written");
        assert_eq!(has_own_home(&root, "claude-code", "claude-code"), Ok(false));
        assert_eq!(has_own_home(&root, "claude-code-2", "claude-code"), Ok(true));
        assert_eq!(has_own_home(&root, "claude-code-2", "codex"), Ok(false));
        assert_eq!(has_own_home(&root, "anthropic", "anthropic"), Ok(false));
        assert!(has_own_home(&root, "nobody", "claude-code").is_err());
        let _ = fs::remove_dir_all(&root);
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
