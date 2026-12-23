#![cfg(not(any(target_os = "android", target_os = "ios")))]
use std::fs;
use std::path::{Path, PathBuf};

use orden_extensions::extensions::library::{change, forget, read, unpack, Kept};
use orden_extensions::extensions::link::Store;
use orden_extensions::extensions::{own_pages_open, shown, Done, Gaps};
use serde_json::{json, Value};

const PASS: &str = "ghmbeldphafepmbegfdlkpapadhbakde";
fn kept(id: &str, store: Store, enabled: bool) -> Kept {
    Kept {
        id: id.to_owned(),
        store,
        version: "1.2.3".to_owned(),
        enabled,
        pinned: true,
        addon: None,
    }
}
fn write(root: &Path, list: &[Kept]) -> Result<(), String> {
    change(root, |kept| {
        *kept = list.to_vec();
        Ok(())
    })
}
fn unpacked(root: &Path, one: &Kept) -> PathBuf {
    let folder = one.folder(root);
    fs::create_dir_all(&folder).expect("a folder");
    orden_base::paths::put(
        folder.join("manifest.json"),
        r#"{"manifest_version": 3, "name": "Pass", "version": "1.2.3"}"#,
    )
    .expect("a manifest");
    folder
}
fn said(done: Done) -> Value {
    serde_json::to_value(done).expect("an answer")
}
#[test]
fn a_profile_with_no_library_has_no_extension() {
    let root = tempfile::tempdir().expect("a folder");
    assert_eq!(read(root.path()), Ok(Vec::new()));
}
#[test]
fn every_answer_to_an_install_has_the_shape_the_desktop_reads() {
    assert_eq!(
        said(Done::Asks { name: "Pass".to_owned(), asks: Gaps::default() }),
        json!({ "name": "Pass", "asks": { "said": [], "apis": [] } })
    );
    let root = tempfile::tempdir().expect("a folder");
    let one = kept(PASS, Store::Chrome, true);
    let folder = unpacked(root.path(), &one);
    let installed = said(Done::Installed(Box::new(shown(one, &folder))));
    assert_eq!(installed["id"], PASS);
    assert_eq!(installed["version"], "1.2.3");
    assert_eq!(installed["store"], "chrome");
    assert_eq!(installed["name"], "Pass");
    assert_eq!(installed.get("pending"), None);
    assert_eq!(installed.get("problem"), Some(&Value::Null));
    assert_eq!(installed.get("cannotRun"), Some(&Value::Null));
    assert!(installed["enabled"].is_boolean());
    assert!(installed["pinned"].is_boolean());
    assert!(installed.get("asks").is_none());
}
#[test]
fn a_store_file_that_is_not_a_signed_crx3_is_refused_with_why() {
    let root = tempfile::tempdir().expect("a folder");
    for (bytes, why) in [
        (&b""[..], "no CRX header"),
        (&b"PK\x03\x04 a plain zip"[..], "no CRX header"),
        (&b"Cr24\x02\0\0\0\0\0\0\0"[..], "not CRX3"),
        (&b"Cr24\x03\0\0\0\xff\xff\0\0"[..], "the header is cut short"),
        (&b"Cr24\x03\0\0\0\x02\0\0\0\x0a\xff"[..], "its header is broken"),
        (&b"Cr24\x03\0\0\0\0\0\0\0"[..], "no signed id"),
    ] {
        let refused = unpack(root.path(), Store::Chrome, PASS, bytes).expect_err(why);
        assert!(refused.starts_with("that extension's file is not one: "), "{refused}");
        assert!(refused.contains(why), "{refused}");
    }
    assert!(!root.path().join(PASS).exists());
}
#[test]
fn an_old_format_folder_on_disk_says_why_it_cannot_run() {
    let root = tempfile::tempdir().expect("a folder");
    let root = root.path();
    let old = kept(&"m".repeat(32), Store::Edge, true);
    let folder = unpacked(root, &old);
    orden_base::paths::put(
        folder.join("manifest.json"),
        r#"{"manifest_version": 2, "name": "uBlock Origin"}"#,
    )
    .expect("an old manifest");
    let row = serde_json::to_value(shown(old, &folder)).expect("a row");
    assert_eq!(row["cannotRun"], "It uses an old format this browser no longer runs");
}
#[test]
fn no_page_orden_opens_for_itself_is_left_open_for_a_site_to_be_offered() {
    assert!(own_pages_open().is_empty());
}
#[test]
fn a_removed_extension_leaves_neither_its_record_nor_its_folder_so_no_start_brings_it_back() {
    let root = tempfile::tempdir().expect("a folder");
    let root = root.path();
    let gone = kept(&"p".repeat(32), Store::Chrome, true);
    let stays = kept(&"o".repeat(32), Store::Firefox, true);
    unpacked(root, &gone);
    let stays_folder = unpacked(root, &stays);
    write(root, std::slice::from_ref(&stays)).expect("written");
    forget(root, &gone.id);
    assert_eq!(read(root), Ok(vec![stays]));
    assert!(!root.join(&gone.id).exists());
    assert!(stays_folder.is_dir());
}
