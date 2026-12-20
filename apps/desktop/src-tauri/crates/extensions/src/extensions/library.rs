use orden_base::Held as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use super::firefox::{self, Gaps};
use super::link::Store;
use super::{crx, manifest, unzip};

const LIST: &str = "library.json";
static RUNNING: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    pub id: String,
    pub store: Store,
    pub version: String,
    pub enabled: bool,
    pub pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub addon: Option<String>,
}
pub fn folder_of(root: &Path, id: &str, version: &str) -> PathBuf {
    root.join(id).join(version)
}
pub fn read(root: &Path) -> Result<Vec<Kept>, String> {
    let text = match fs::read_to_string(root.join(LIST)) {
        Ok(text) => text,
        Err(error)
            if error.kind() == std::io::ErrorKind::NotFound && found(root, &[]).is_empty() =>
        {
            return Ok(Vec::new())
        }
        Err(error) => return Err(format!("the library cannot be read: {error}")),
    };
    let list = serde_json::from_str::<Vec<Kept>>(&text)
        .map_err(|error| format!("the library cannot be read: {error}"))?;
    match list.iter().find_map(|kept| {
        if !super::link::is_id(&kept.id) {
            Some("that is not an extension")
        } else if !plain_version(&kept.version) {
            Some("that extension's version is not one")
        } else {
            None
        }
    }) {
        Some(why) => Err(format!("the library cannot be read: {why}")),
        None => Ok(list),
    }
}
pub fn key(path: &Path) -> String {
    let real = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let text = real.to_string_lossy();
    let text = text
        .strip_prefix(r"\\?\UNC\")
        .map(|rest| format!(r"\\{rest}"))
        .or_else(|| text.strip_prefix(r"\\?\").map(str::to_owned))
        .unwrap_or_else(|| text.to_string());
    orden_base::paths::path_key(Path::new(&text))
}
pub fn write(root: &Path, list: &[Kept]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(list).map_err(|error| error.to_string())?;
    orden_base::paths::write_atomically(&root.join(LIST), text.as_bytes())
}
pub fn plain_version(version: &str) -> bool {
    !version.is_empty()
        && version.len() <= 64
        && version.split('.').count() <= 4
        && version
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}
pub fn unpack(root: &Path, store: Store, id: &str, bytes: &[u8]) -> Result<String, String> {
    unpack_checked(root, &crx::checked(bytes, id, Some(store))?)
}
fn unpack_checked(root: &Path, checked: &crx::Checked<'_>) -> Result<String, String> {
    unpack_with(root, &checked.id, checked.zip, |folder| manifest::keyed(folder, &checked.key))
}
pub fn unpack_firefox(
    root: &Path,
    id: &str,
    zip: &[u8],
    guid: &str,
) -> Result<(String, Gaps), String> {
    let mut gaps = Gaps::default();
    let version = unpack_with(root, id, zip, |folder| {
        gaps = firefox::apply(folder, guid)?;
        Ok(())
    })?;
    Ok((version, gaps))
}
fn unpack_with(
    root: &Path,
    id: &str,
    zip: &[u8],
    finish: impl FnOnce(&Path) -> Result<(), String>,
) -> Result<String, String> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    if !root.join(LIST).exists() {
        write(root, &read(root)?)?;
    }
    let home = root.join(id);
    if home_of(root, id).is_none() {
        fs::create_dir(&home).map_err(|error| error.to_string())?;
    }
    let making = home.join(format!(
        ".unpacking-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    let _ = fs::remove_dir_all(&making);
    let made = (|| {
        unzip::unzip(zip, &making)?;
        finish(&making)?;
        if let Some(why) = manifest::fault(&making) {
            return Err(why);
        }
        let about = manifest::read(&making)?;
        if !plain_version(&about.version) {
            return Err("that extension's version is not one".to_string());
        }
        Ok(about.version)
    })();
    let version = match made {
        Ok(version) => version,
        Err(why) => {
            let _ = fs::remove_dir_all(&making);
            return Err(why);
        }
    };
    let target = home.join(&version);
    if target.join("manifest.json").is_file() {
        let _ = fs::remove_dir_all(&making);
    } else {
        let _ = fs::remove_dir_all(&target);
        fs::rename(&making, &target).map_err(|error| error.to_string())?;
    }
    Ok(version)
}
fn home_of(root: &Path, id: &str) -> Option<PathBuf> {
    let home = root.join(id);
    let real = fs::symlink_metadata(&home).is_ok_and(|about| about.is_dir());
    (super::link::is_id(id) && real).then_some(home)
}
fn cleared(home: &Path, current: Option<&str>, held: &[String]) {
    for version in fs::read_dir(home).into_iter().flatten().flatten() {
        let path = version.path();
        let kept =
            current == Some(&*version.file_name().to_string_lossy()) || held.contains(&key(&path));
        if !kept {
            let _ = fs::remove_dir_all(path);
        }
    }
    if current.is_none() {
        let _ = fs::remove_dir(home);
    }
}
pub fn prune(root: &Path, id: &str, keep: &str) {
    if let Some(home) = home_of(root, id) {
        cleared(&home, Some(keep), &[]);
    }
}
pub fn dropped(root: &Path, list: &[Kept], id: &str) -> Result<(), String> {
    let kept: Vec<Kept> = list.iter().filter(|one| one.id != id).cloned().collect();
    write(root, &kept)?;
    for folder in
        list.iter().filter(|one| one.id == id).map(|one| folder_of(root, &one.id, &one.version))
    {
        stopped(&folder);
    }
    forget(root, id, Some(&[]));
    Ok(())
}
pub fn forget(root: &Path, id: &str, held: Option<&[PathBuf]>) {
    if let (Some(home), Some(held)) = (home_of(root, id), held) {
        cleared(&home, None, &held.iter().map(|one| key(one)).collect::<Vec<_>>());
    }
}
pub fn tidy(root: &Path) {
    tidy_keeping(root, Some(&[]));
}
pub fn tidy_keeping(root: &Path, held: Option<&[PathBuf]>) {
    let (Ok(list), Some(held), Ok(entries)) = (read(root), held, fs::read_dir(root)) else {
        return;
    };
    let held: Vec<String> = held.iter().map(|one| key(one)).collect();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if let Some(home) = home_of(root, &name) {
            let current = list.iter().find(|one| one.id == name).map(|one| one.version.as_str());
            cleared(&home, current, &held);
        }
    }
}
#[derive(Debug, PartialEq, Eq)]
pub enum Healed {
    Read,
    Missing,
    Aside(PathBuf),
}
pub fn healed(root: &Path, on: &[String]) -> Result<Healed, String> {
    if read(root).is_ok() {
        return Ok(Healed::Read);
    }
    let aside = root.join(format!("{LIST}.broken"));
    let aside =
        orden_base::paths::first_spot(&aside, true, |one| fs::symlink_metadata(one).is_err());
    let done = match fs::rename(root.join(LIST), &aside) {
        Ok(()) => Healed::Aside(aside),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Healed::Missing,
        Err(error) => return Err(error.to_string()),
    };
    write(root, &found(root, on))?;
    Ok(done)
}
fn found(root: &Path, on: &[String]) -> Vec<Kept> {
    let newest = |home: &Path| {
        fs::read_dir(home)
            .ok()?
            .flatten()
            .map(|one| one.file_name().to_string_lossy().to_string())
            .filter(|version| {
                plain_version(version) && home.join(version).join("manifest.json").is_file()
            })
            .max_by_key(|version| {
                version
                    .split('.')
                    .map(|part| part.trim_start_matches('0'))
                    .map(|part| (part.len(), part.to_owned()))
                    .collect::<Vec<_>>()
            })
    };
    let mut list: Vec<Kept> = fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let id = entry.file_name().to_string_lossy().to_string();
            let version = newest(&home_of(root, &id)?)?;
            let store = store_of(&folder_of(root, &id, &version));
            let enabled = on.contains(&id);
            Some(Kept { id, store, version, enabled, pinned: false, addon: None })
        })
        .collect();
    list.sort_by(|one, other| one.id.cmp(&other.id));
    list
}
fn store_of(folder: &Path) -> Store {
    let update = fs::read_to_string(folder.join("manifest.json"))
        .ok()
        .and_then(|text| {
            serde_json::from_str::<serde_json::Value>(text.trim_start_matches('\u{feff}')).ok()
        })
        .and_then(|manifest| manifest["update_url"].as_str().map(str::to_owned))
        .unwrap_or_default();
    if firefox::converted(folder) {
        Store::Firefox
    } else if update.contains("edge.microsoft.com") {
        Store::Edge
    } else {
        Store::Chrome
    }
}
pub fn ours(root: &Path, one: &Kept) -> bool {
    one.store == Store::Firefox
        || folder_of(root, &one.id, &one.version).join("manifest.json").is_file()
}
pub fn loaded_folders(root: &Path) -> Vec<PathBuf> {
    let folders: Vec<PathBuf> = read(root)
        .unwrap_or_default()
        .into_iter()
        .filter(|one| one.enabled)
        .map(|one| folder_of(root, &one.id, &one.version))
        .filter(|folder| {
            manifest::fault(folder).is_none() && !folder.to_string_lossy().contains(',')
        })
        .collect();
    for folder in &folders {
        ran(folder);
    }
    folders
}
pub fn ran(folder: &Path) {
    let mut running = RUNNING.held();
    if !running.iter().any(|one| one == folder) {
        running.push(folder.to_path_buf());
    }
}
pub fn stopped(folder: &Path) {
    RUNNING.held().retain(|one| one != folder);
}
pub fn running(folder: &Path) -> bool {
    RUNNING.held().iter().any(|one| one == folder)
}
#[cfg(test)]
mod amo_tests {
    use sha2::{Digest as _, Sha256};

    use super::super::amo::{checked, Listing};
    use super::super::crx;
    use super::super::firefox::{chromium_version, id_and_key};
    use super::super::unzip::tests::zip;
    use super::{
        folder_of, loaded_folders, read, tidy, unpack, unpack_checked, unpack_firefox, write, Kept,
        Store,
    };

    fn xpi(version: &str) -> (Vec<u8>, Listing) {
        let manifest = format!(
            r#"{{"manifest_version": 2, "name": "Fixture", "version": "{version}",
                "browser_specific_settings": {{ "gecko": {{ "id": "fixture@example.com" }} }},
                "browser_action": {{ "default_popup": "popup.html" }},
                "background": {{ "scripts": ["bg.js"] }}}}"#
        );
        let bytes = zip(&[
            ("manifest.json", manifest.as_bytes()),
            ("popup.html", b"<html><head></head><body>hi</body></html>"),
            ("bg.js", b"browser.runtime.onInstalled.addListener(() => {})"),
            ("META-INF/cose.sig", b"signed"),
        ]);
        let hash = Sha256::digest(&bytes).iter().fold(String::new(), |mut out, byte| {
            use std::fmt::Write as _;
            let _ = write!(out, "{byte:02x}");
            out
        });
        let listing = Listing {
            guid: "fixture@example.com".into(),
            slug: "fixture".into(),
            version: version.into(),
            url: "https://addons.mozilla.org/firefox/downloads/file/1/fixture.xpi".into(),
            hash,
            size: bytes.len() as u64,
        };
        (bytes, listing)
    }
    #[test]
    fn an_amo_add_on_installs_from_its_file_and_updates() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let (bytes, listing) = xpi("1.0b1");
        checked(&bytes, &listing).expect("as AMO lists it");
        let mut other = listing.clone();
        other.hash = "0".repeat(64);
        assert!(checked(&bytes, &other).is_err());
        let (id, key) = id_and_key(&listing.guid);
        let (version, gaps) = unpack_firefox(root, &id, &bytes, &listing.guid).expect("unpacked");
        assert_eq!(version, chromium_version("1.0b1"));
        assert!(gaps.is_empty(), "{gaps:?}");
        let folder = folder_of(root, &id, &version);
        let manifest: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(folder.join("manifest.json")).expect("there"),
        )
        .expect("a manifest");
        assert_eq!(manifest["manifest_version"], 3);
        assert_eq!(manifest["key"], key);
        assert_eq!(manifest["version_name"], "1.0b1");
        assert_eq!(manifest["action"]["default_popup"], "popup.html");
        assert_eq!(manifest["background"]["service_worker"], "orden/host.js");
        assert!(folder.join("orden/background.html").is_file());
        let popup = std::fs::read_to_string(folder.join("popup.html")).expect("there");
        assert!(popup.contains("/orden/browser-polyfill.js"), "{popup}");
        let kept = Kept {
            id: id.clone(),
            store: Store::Firefox,
            version: version.clone(),
            enabled: true,
            pinned: true,
            addon: Some(listing.slug.clone()),
        };
        write(root, std::slice::from_ref(&kept)).expect("written");
        assert_eq!(read(root), Ok(vec![kept.clone()]));
        let (bytes, listing) = xpi("1.0");
        let (newer, _) = unpack_firefox(root, &id, &bytes, &listing.guid).expect("unpacked");
        assert_eq!(newer, "1.0");
        write(root, &[Kept { version: newer.clone(), ..kept }]).expect("written");
        tidy(root);
        assert!(folder_of(root, &id, &newer).is_dir());
        assert!(!folder.exists());
    }
    #[test]
    fn a_store_file_unpacks_under_its_own_id_with_its_key_and_loads_at_the_next_start() {
        use base64::Engine as _;

        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let archive = zip(&[
            ("manifest.json", br#"{"manifest_version": 3, "name": "Pass", "version": "1.2.3"}"#),
            ("popup.html", b"<html></html>"),
            ("_metadata/verified_contents.json", b"[]"),
        ]);
        let (bytes, id) = crx::tests::crx(&archive);
        assert!(unpack(root, Store::Chrome, &id, &bytes)
            .unwrap_err()
            .contains("the store did not sign it"));
        assert!(unpack(root, Store::Edge, &id, &bytes).is_err());
        assert!(unpack(root, Store::Chrome, &id, b"PK\x03\x04")
            .unwrap_err()
            .contains("no CRX header"));
        let checked = crx::checked(&bytes, &id, None).expect("checked");
        let version = unpack_checked(root, &checked).expect("unpacked");
        assert_eq!(version, "1.2.3");
        let folder = folder_of(root, &id, &version);
        let manifest: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(folder.join("manifest.json")).expect("there"),
        )
        .expect("a manifest");
        assert_eq!(manifest["key"], base64::engine::general_purpose::STANDARD.encode(&checked.key));
        assert_eq!(crx::id_of_key(&checked.key), id);
        assert!(folder.join("popup.html").is_file());
        assert!(!folder.join("_metadata").exists());
        let kept =
            Kept { id, store: Store::Chrome, version, enabled: true, pinned: true, addon: None };
        let pin = Kept { id: "a".repeat(32), ..kept.clone() };
        write(root, &[kept, pin]).expect("written");
        assert_eq!(loaded_folders(root), vec![folder]);
    }
    #[test]
    fn a_store_file_in_an_old_format_is_refused_and_nothing_is_kept() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let archive = zip(&[(
            "manifest.json",
            br#"{"manifest_version": 2, "name": "uBlock Origin", "version": "1.60.0"}"#,
        )]);
        let (bytes, id) = crx::tests::crx(&archive);
        let checked = crx::checked(&bytes, &id, None).expect("checked");
        assert_eq!(
            unpack_checked(root, &checked),
            Err("It uses an old format this browser no longer runs".to_owned())
        );
        assert!(std::fs::read_dir(root.join(&id)).expect("its home").next().is_none());
    }
    #[test]
    fn an_older_folder_a_web_data_still_loads_from_stays_until_none_does() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let id = "a".repeat(32);
        let kept = Kept {
            id: id.clone(),
            store: Store::Chrome,
            version: "1.1".to_owned(),
            enabled: true,
            pinned: true,
            addon: None,
        };
        write(root, std::slice::from_ref(&kept)).expect("written");
        for version in ["1.0", "1.1", "0.9"] {
            std::fs::create_dir_all(folder_of(root, &id, version)).expect("a folder");
        }
        super::tidy_keeping(root, Some(&[folder_of(root, &id, "1.0")]));
        assert!(folder_of(root, &id, "1.0").is_dir());
        assert!(folder_of(root, &id, "1.1").is_dir());
        assert!(!folder_of(root, &id, "0.9").exists());
        super::tidy_keeping(root, None);
        assert!(folder_of(root, &id, "1.0").is_dir());
        tidy(root);
        assert!(!folder_of(root, &id, "1.0").exists());
        assert!(folder_of(root, &id, "1.1").is_dir());
    }
    #[test]
    fn a_library_that_cannot_be_read_is_not_taken_for_an_empty_one() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        assert_eq!(read(root), Ok(Vec::new()));
        let id = "a".repeat(32);
        std::fs::create_dir_all(folder_of(root, &id, "1.0")).expect("a folder");
        for broken in ["[{\"id\": ", "not a list"] {
            std::fs::write(root.join(super::LIST), broken).expect("a broken library");
            assert!(read(root).is_err(), "{broken}");
            tidy(root);
            assert!(folder_of(root, &id, "1.0").is_dir(), "{broken}");
        }
    }
    #[test]
    fn a_broken_library_is_kept_aside_and_made_again_from_the_folders_so_none_goes() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let made = |id: &str, version: &str, manifest: &str| {
            let folder = folder_of(root, id, version);
            std::fs::create_dir_all(&folder).expect("a folder");
            std::fs::write(folder.join("manifest.json"), manifest).expect("a manifest");
            folder
        };
        let plain = r#"{"manifest_version": 3, "version": "1"}"#;
        let (chrome, edge, firefox) = ("a".repeat(32), "b".repeat(32), "c".repeat(32));
        made(&chrome, "1.9", plain);
        made(&chrome, "1.10", plain);
        std::fs::create_dir_all(folder_of(root, &chrome, "2.0")).expect("a half unpacked folder");
        made(
            &edge,
            "3.0",
            r#"{"update_url": "https://edge.microsoft.com/extensionwebstorebase/v1/crx"}"#,
        );
        let converted = made(&firefox, "4.0", plain);
        std::fs::create_dir_all(converted.join("orden")).expect("the layer");
        std::fs::write(converted.join("orden/host.js"), "").expect("the host");
        let earlier = root.join(format!("{}.broken", super::LIST));
        std::fs::write(&earlier, "an earlier one").expect("set aside before");
        std::fs::write(root.join(super::LIST), "[{\"id\": ").expect("half written");
        let on = [chrome.clone(), firefox.clone(), "d".repeat(32)];
        let super::Healed::Aside(aside) = super::healed(root, &on).expect("made again") else {
            panic!("not set aside");
        };
        assert_ne!(aside, earlier);
        assert_eq!(std::fs::read_to_string(&aside).expect("kept"), "[{\"id\": ");
        assert_eq!(std::fs::read_to_string(&earlier).expect("kept"), "an earlier one");
        let one = |id: &str, store: Store, version: &str, enabled: bool| Kept {
            id: id.to_owned(),
            store,
            version: version.to_owned(),
            enabled,
            pinned: false,
            addon: None,
        };
        let expected = vec![
            one(&chrome, Store::Chrome, "1.10", true),
            one(&edge, Store::Edge, "3.0", false),
            one(&firefox, Store::Firefox, "4.0", true),
        ];
        assert_eq!(read(root), Ok(expected.clone()));
        tidy(root);
        for kept in &expected {
            assert!(folder_of(root, &kept.id, &kept.version).join("manifest.json").is_file());
        }
        assert_eq!(super::healed(root, &[]), Ok(super::Healed::Read));
        assert_eq!(read(root), Ok(expected));
    }
    #[test]
    #[cfg(unix)]
    fn a_library_that_cannot_even_be_set_aside_stays_unread_and_keeps_every_folder() {
        use std::os::unix::fs::PermissionsExt as _;

        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let folder = folder_of(root, &"a".repeat(32), "1.0");
        std::fs::create_dir_all(&folder).expect("a folder");
        std::fs::write(folder.join("manifest.json"), "{}").expect("a manifest");
        std::fs::write(root.join(super::LIST), "[{\"id\": ").expect("half written");
        let mode = |mode: u32| {
            std::fs::set_permissions(root, std::fs::Permissions::from_mode(mode)).expect("mode");
        };
        mode(0o555);
        let healed = super::healed(root, &[]);
        let read_then = read(root);
        tidy(root);
        mode(0o755);
        assert!(healed.is_err(), "{healed:?}");
        assert!(read_then.is_err());
        assert_eq!(std::fs::read_to_string(root.join(super::LIST)).expect("kept"), "[{\"id\": ");
        assert!(folder.join("manifest.json").is_file());
    }
    #[test]
    fn a_removed_extension_s_folder_stays_while_a_web_data_still_loads_from_it() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let id = "a".repeat(32);
        for version in ["1.0", "1.1"] {
            std::fs::create_dir_all(folder_of(root, &id, version)).expect("a folder");
        }
        super::forget(root, &id, None);
        assert!(folder_of(root, &id, "1.0").is_dir() && folder_of(root, &id, "1.1").is_dir());
        super::forget(root, &id, Some(&[folder_of(root, &id, "1.1")]));
        assert!(!folder_of(root, &id, "1.0").exists());
        assert!(folder_of(root, &id, "1.1").is_dir());
        super::forget(root, &id, Some(&[]));
        assert!(!root.join(&id).exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_linked_extension_home_is_never_followed_into() {
        let home = tempfile::tempdir().expect("a folder");
        let root = home.path().join("root");
        let elsewhere = home.path().join("elsewhere");
        for version in ["0.9", "1.0"] {
            std::fs::create_dir_all(elsewhere.join(version)).expect("a folder");
            std::fs::write(elsewhere.join(version).join("manifest.json"), "{}").expect("a file");
        }
        std::fs::create_dir_all(&root).expect("a root");
        let archive = zip(&[(
            "manifest.json",
            br#"{"manifest_version": 3, "name": "Pass", "version": "0.9"}"#,
        )]);
        let (bytes, id) = crx::tests::crx(&archive);
        std::os::unix::fs::symlink(&elsewhere, root.join(&id)).expect("a link");
        let kept = Kept {
            id: id.clone(),
            store: Store::Chrome,
            version: "1.0".to_owned(),
            enabled: true,
            pinned: true,
            addon: None,
        };
        write(&root, std::slice::from_ref(&kept)).expect("written");
        tidy(&root);
        super::prune(&root, &id, "1.0");
        super::forget(&root, &id, Some(&[]));
        write(&root, &[]).expect("written");
        tidy(&root);
        let checked = crx::checked(&bytes, &id, None).expect("checked");
        assert!(unpack_checked(&root, &checked).is_err());
        assert!(super::found(&root, &[]).is_empty());
        for version in ["0.9", "1.0"] {
            assert!(elsewhere.join(version).join("manifest.json").is_file(), "{version}");
        }
    }
    #[test]
    fn a_folder_a_web_data_still_loads_from_stays_after_orden_lets_go_of_the_extension() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let id = "a".repeat(32);
        write(root, &[]).expect("written");
        std::fs::create_dir_all(folder_of(root, &id, "1.0")).expect("a folder");
        std::fs::create_dir_all(folder_of(root, &id, "0.9")).expect("a folder");
        super::tidy_keeping(root, Some(&[folder_of(root, &id, "1.0")]));
        assert!(folder_of(root, &id, "1.0").is_dir());
        assert!(!folder_of(root, &id, "0.9").exists());
        tidy(root);
        assert!(!root.join(&id).exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_a_web_data_loads_through_a_linked_home_is_known_as_the_same_folder() {
        let home = tempfile::tempdir().expect("a folder");
        let real = home.path().join("real");
        std::fs::create_dir_all(&real).expect("real");
        let link = home.path().join("link");
        std::os::unix::fs::symlink(&real, &link).expect("link");
        let id = "a".repeat(32);
        let kept = Kept {
            id: id.clone(),
            store: Store::Chrome,
            version: "1.1".to_owned(),
            enabled: true,
            pinned: true,
            addon: None,
        };
        write(&link, std::slice::from_ref(&kept)).expect("written");
        for version in ["1.0", "1.1"] {
            std::fs::create_dir_all(folder_of(&link, &id, version)).expect("a folder");
        }
        super::tidy_keeping(&link, Some(&[folder_of(&real, &id, "1.0")]));
        assert!(folder_of(&real, &id, "1.0").is_dir());
    }
}
