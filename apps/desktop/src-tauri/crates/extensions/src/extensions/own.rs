use std::path::{Path, PathBuf};

use orden_base::paths::{made, write_atomically};
use serde_json::json;
use sha2::{Digest, Sha256};

use super::chromium::{Wanted, VIEWS_ARE_ALLOY};
use super::firefox::id_and_key;

const GUID: &str = "orden downloads";
const WORKER: &str = "const quiet = () => chrome.downloads.setUiOptions({ enabled: false })
chrome.runtime.onInstalled.addListener(quiet)
chrome.runtime.onStartup.addListener(quiet)
quiet()
";
fn folder(library: &Path) -> PathBuf {
    library.join("own").join("downloads")
}
fn version(worker: &str) -> String {
    let said = Sha256::digest(worker);
    format!(
        "1.{}.{}",
        u16::from_be_bytes([said[0], said[1]]),
        u16::from_be_bytes([said[2], said[3]])
    )
}
fn files() -> [(&'static str, String); 2] {
    let manifest = json!({
        "manifest_version": 3,
        "name": "Orden's downloads",
        "version": version(WORKER),
        "key": id_and_key(GUID).1,
        "permissions": ["downloads", "downloads.ui"],
        "background": { "service_worker": "worker.js" }
    });
    [("worker.js", WORKER.to_owned()), ("manifest.json", manifest.to_string())]
}
pub fn written(library: &Path) -> Result<(), String> {
    if VIEWS_ARE_ALLOY {
        return Ok(());
    }
    let folder = folder(library);
    made(&folder)?;
    for (name, text) in files() {
        let file = folder.join(name);
        if std::fs::read_to_string(&file).ok().as_ref() != Some(&text) {
            write_atomically(&file, text.as_bytes())?;
        }
    }
    Ok(())
}
pub fn wanted(library: &Path) -> Option<Wanted> {
    let folder = Some(folder(library)).filter(|folder| super::manifest::runs(folder).is_ok())?;
    Some(Wanted { id: id_and_key(GUID).0, folder: Some(folder), on: true })
}
pub fn is(id: &str) -> bool {
    id == id_and_key(GUID).0
}
#[cfg(all(test, not(target_os = "macos")))]
mod tests {
    use super::{is, version, wanted, written, GUID, WORKER};
    use crate::extensions::{library, manifest};

    #[test]
    fn it_reaches_no_page_and_outlives_the_library_s_tidying() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        assert!(wanted(root).is_none());
        written(root).expect("written");
        library::tidy_keeping(root, Some(&[]));
        let mut every = crate::extensions::wanted(root).expect("what each web data keeps");
        let one = every.pop().expect("still there");
        assert!(every.is_empty());
        let folder = one.folder.expect("a folder");
        assert!(one.on && is(&one.id) && manifest::id(&folder) == Some(one.id));
        let about = manifest::fields(&folder).expect("a manifest");
        assert_eq!(about["permissions"], serde_json::json!(["downloads", "downloads.ui"]));
        for reaches in ["host_permissions", "content_scripts", "optional_host_permissions"] {
            assert!(about[reaches].is_null(), "{reaches}");
        }
        assert_eq!(library::read(root), Ok(Vec::new()));
    }
    #[test]
    fn another_worker_is_another_version_and_no_add_on_can_take_its_id() {
        assert_eq!(version(WORKER), version(WORKER));
        assert_ne!(version(WORKER), version(&format!("{WORKER}\n")));
        assert!(!GUID.contains(['@', '{']));
    }
}
