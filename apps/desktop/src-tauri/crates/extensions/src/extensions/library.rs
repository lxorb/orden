use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use orden_base::carry::rename_new;
use orden_base::kept::Start;
use orden_base::real::{plain, real_spelling};
use serde::{Deserialize, Deserializer, Serialize};

use super::firefox::{self, Gaps};
use super::link::Store;
use super::{crx, manifest, unzip};

const LIST: &str = "library.json";
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    #[serde(deserialize_with = "an_id")]
    pub id: String,
    pub store: Store,
    #[serde(deserialize_with = "a_version")]
    pub version: String,
    pub enabled: bool,
    pub pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub addon: Option<String>,
}
fn an_id<'de, D: Deserializer<'de>>(said: D) -> Result<String, D::Error> {
    fitting(said, super::link::is_id)
}
fn a_version<'de, D: Deserializer<'de>>(said: D) -> Result<String, D::Error> {
    fitting(said, plain_version)
}
fn fitting<'de, D: Deserializer<'de>>(said: D, fits: fn(&str) -> bool) -> Result<String, D::Error> {
    let text = String::deserialize(said)?;
    if fits(&text) {
        Ok(text)
    } else {
        Err(serde::de::Error::custom("that is not an extension's"))
    }
}
static LIBRARY: orden_base::kept::Kept<Vec<Kept>> =
    orden_base::kept::Kept::new(LIST, from_the_folders);
static MADE_AGAIN: AtomicBool = AtomicBool::new(false);
fn from_the_folders(start: Start, root: &Path) -> Vec<Kept> {
    let list = found(root);
    if matches!(start, Start::Broken(_)) || !list.is_empty() {
        MADE_AGAIN.store(true, Ordering::SeqCst);
    }
    list
}
pub fn made_again() -> bool {
    MADE_AGAIN.load(Ordering::SeqCst)
}
fn place(root: &Path, on: bool) -> PathBuf {
    if on {
        root.to_path_buf()
    } else {
        root.join("off")
    }
}
impl Kept {
    pub fn folder(&self, root: &Path) -> PathBuf {
        place(root, self.enabled).join(&self.id).join(&self.version)
    }
}
pub fn read(root: &Path) -> Result<Vec<Kept>, String> {
    LIBRARY.read(root)
}
pub fn change<R>(
    root: &Path,
    change: impl FnOnce(&mut Vec<Kept>) -> Result<R, String>,
) -> Result<R, String> {
    LIBRARY.update(root, |list| {
        let made = change(list)?;
        settled(root, list);
        Ok(made)
    })
}
pub fn settle(root: &Path) {
    if let Ok(list) = read(root) {
        settled(root, &list);
    }
}
fn settled(root: &Path, list: &[Kept]) {
    for one in list {
        if let Some(from) = home_of(&place(root, !one.enabled), &one.id) {
            if let Err(error) = moved(&from, &place(root, one.enabled), one) {
                let said = orden_base::paths::cannot("move", &from, &error);
                orden_base::logs::note("warn", &format!("extensions: {said}"));
            }
        }
    }
}
fn moved(from: &Path, to: &Path, one: &Kept) -> std::io::Result<()> {
    let home = to.join(&one.id);
    if home.join(&one.version).join("manifest.json").is_file() {
        return fs::remove_dir_all(from);
    }
    fs::create_dir_all(to)?;
    let _ = fs::remove_dir_all(&home);
    rename_new(from, &home)
}
pub fn key(path: &Path) -> String {
    orden_base::paths::path_key(&real_spelling(path).unwrap_or_else(|| plain(path)))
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
    let on = change(root, |list| Ok(!list.iter().any(|one| one.id == id && !one.enabled)))?;
    let place = place(root, on);
    let home = place.join(id);
    if home_of(&place, id).is_none() {
        orden_base::paths::made(&place)?;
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
    if manifest::fault(&target).is_none() {
        let _ = fs::remove_dir_all(&making);
    } else {
        let _ = fs::remove_dir_all(&target);
        rename_new(&making, &target).map_err(|error| error.to_string())?;
    }
    Ok(version)
}
fn home_of(place: &Path, id: &str) -> Option<PathBuf> {
    let home = place.join(id);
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
pub fn forget(root: &Path, id: &str) {
    for home in [true, false].into_iter().filter_map(|on| home_of(&place(root, on), id)) {
        cleared(&home, None, &[]);
    }
}
pub fn tidy(root: &Path) {
    tidy_keeping(root, Some(&[]));
}
pub fn tidy_keeping(root: &Path, held: Option<&[PathBuf]>) {
    let (Ok(list), Some(held)) = (read(root), held) else {
        return;
    };
    let held: Vec<String> = held.iter().map(|one| key(one)).collect();
    for (id, home, _) in homes(root) {
        let current = list.iter().find(|one| one.id == id).map(|one| one.version.as_str());
        cleared(&home, current, &held);
    }
}
fn homes(root: &Path) -> Vec<(String, PathBuf, bool)> {
    let inside = |on: bool| {
        let place = place(root, on);
        let ids = fs::read_dir(&place).into_iter().flatten().flatten();
        ids.filter_map(move |entry| {
            let id = entry.file_name().to_string_lossy().to_string();
            home_of(&place, &id).map(|home| (id, home, on))
        })
    };
    inside(false).chain(inside(true)).collect()
}
fn found(root: &Path) -> Vec<Kept> {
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
    let mut list: Vec<Kept> = homes(root)
        .into_iter()
        .filter_map(|(id, home, enabled)| {
            let version = newest(&home)?;
            let store = store_of(&home.join(&version));
            Some(Kept { id, store, version, enabled, pinned: false, addon: None })
        })
        .collect();
    list.sort_by(|one, other| one.id.cmp(&other.id));
    list.dedup_by(|one, other| one.id == other.id);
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
    one.store == Store::Firefox || one.folder(root).join("manifest.json").is_file()
}
#[cfg(test)]
mod amo_tests {
    use sha2::{Digest as _, Sha256};

    use super::super::amo::{checked, Listing};
    use super::super::crx;
    use super::super::firefox::{chromium_version, id_and_key};
    use super::super::unzip::tests::zip;
    use super::{read, tidy, unpack, unpack_checked, unpack_firefox, Kept, Store};

    fn write(root: &std::path::Path, list: &[Kept]) -> Result<(), String> {
        super::change(root, |kept| {
            *kept = list.to_vec();
            Ok(())
        })
    }
    fn folder_of(place: &std::path::Path, id: &str, version: &str) -> std::path::PathBuf {
        place.join(id).join(version)
    }
    #[test]
    fn one_that_is_off_has_no_folder_where_the_engine_looks_and_gets_it_back_once_it_is_on() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let archive = |version: &str| {
            let manifest =
                format!(r#"{{"manifest_version": 3, "name": "x", "version": "{version}"}}"#);
            crx::tests::crx(&zip(&[("manifest.json", manifest.as_bytes())]))
        };
        let unpacked = |version: &str| {
            let (bytes, id) = archive(version);
            unpack_checked(root, &crx::checked(&bytes, &id, None).expect("checked"))
        };
        let id = archive("1.0").1;
        let one = |version: &str, enabled: bool| Kept {
            id: id.clone(),
            store: Store::Chrome,
            version: version.to_owned(),
            enabled,
            pinned: true,
            addon: None,
        };
        let there = |one: &Kept| one.folder(root).join("manifest.json").is_file();
        let looked_at = root.join(&id);
        unpacked("1.0").expect("installed");
        write(root, &[one("1.0", true)]).expect("written");
        assert!(there(&one("1.0", true)) && looked_at.is_dir());
        write(root, &[one("1.0", false)]).expect("turned off");
        assert!(there(&one("1.0", false)) && !looked_at.exists());
        unpacked("1.1").expect("updated while it is off");
        write(root, &[one("1.1", false)]).expect("written");
        tidy(root);
        assert!(there(&one("1.1", false)) && !there(&one("1.0", false)) && !looked_at.exists());
        orden_base::paths::put(root.join(super::LIST), "[{").expect("cut short");
        assert_eq!(read(root), Ok(vec![Kept { pinned: false, ..one("1.1", false) }]));
        write(root, &[one("1.1", true)]).expect("turned on");
        assert!(there(&one("1.1", true)) && !there(&one("1.1", false)));
        for on in [false, true] {
            let list = serde_json::to_string(&[one("1.1", on)]).expect("a list");
            orden_base::paths::put(root.join(super::LIST), list).expect("kept, and then stopped");
            super::settle(root);
            assert!(there(&one("1.1", on)) && !there(&one("1.1", !on)), "{on}");
        }
        let twice = one("1.1", false).folder(root);
        std::fs::create_dir_all(&twice).expect("a folder");
        orden_base::paths::put(twice.join("manifest.json"), "{}").expect("a manifest");
        super::settle(root);
        assert!(there(&one("1.1", true)) && !twice.exists());
        write(root, &[one("1.1", false)]).expect("turned off");
        super::forget(root, &id);
        assert!(!looked_at.exists() && !there(&one("1.1", false)));
    }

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
        let hash = orden_base::words::hex(&Sha256::digest(&bytes));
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
    fn a_store_file_unpacks_under_its_own_id_with_its_key() {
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
    }
    #[test]
    fn one_whose_files_are_incomplete_is_whole_again_once_it_is_installed_again() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let manifest =
            br#"{"manifest_version": 3, "name": "x", "version": "1.0", "icons": {"16": "a.png"}}"#;
        let (bytes, id) =
            crx::tests::crx(&zip(&[("manifest.json", manifest.as_slice()), ("a.png", b"a")]));
        let picture = folder_of(root, &id, "1.0").join("a.png");
        for _ in 0..2 {
            let checked = crx::checked(&bytes, &id, None).expect("checked");
            assert_eq!(unpack_checked(root, &checked), Ok("1.0".to_owned()));
            std::fs::remove_file(&picture).expect("a picture to lose");
        }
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
        let entry = |id: &str, version: &str| {
            format!(
                r#"[{{"id":"{id}","store":"chrome","version":"{version}","enabled":true,"pinned":true}}]"#
            )
        };
        for other in ["{}".to_owned(), entry(&id, "1.0-beta"), entry("../x", "1.0")] {
            orden_base::paths::put(root.join(super::LIST), &other)
                .expect("a library it cannot take");
            assert!(read(root).is_err(), "{other}");
            tidy(root);
            assert!(folder_of(root, &id, "1.0").is_dir(), "{other}");
            assert_eq!(std::fs::read_to_string(root.join(super::LIST)).expect("kept"), other);
        }
    }
    #[test]
    fn a_broken_library_is_kept_aside_and_made_again_from_the_folders_so_none_goes() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let made = |id: &str, version: &str, manifest: &str| {
            let folder = folder_of(root, id, version);
            std::fs::create_dir_all(&folder).expect("a folder");
            orden_base::paths::put(folder.join("manifest.json"), manifest).expect("a manifest");
            folder
        };
        let plain = r#"{"manifest_version": 3, "version": "1"}"#;
        let (chrome, edge, firefox) = ("a".repeat(32), "b".repeat(32), "c".repeat(32));
        made(&chrome, "1.9", plain);
        made(&chrome, "1.10", plain);
        std::fs::create_dir_all(folder_of(root, &chrome, "2.0")).expect("a half unpacked folder");
        made(
            &format!("off/{edge}"),
            "3.0",
            r#"{"update_url": "https://edge.microsoft.com/extensionwebstorebase/v1/crx"}"#,
        );
        let converted = made(&firefox, "4.0", plain);
        std::fs::create_dir_all(converted.join("orden")).expect("the layer");
        orden_base::paths::put(converted.join("orden/host.js"), "").expect("the host");
        let earlier = root.join("library.unread.json");
        orden_base::paths::put(&earlier, "an earlier one").expect("set aside before");
        orden_base::paths::put(root.join(super::LIST), "[{\"id\": ").expect("half written");
        read(root).expect("made again");
        assert!(super::made_again());
        let aside = root.join("library.unread 2.json");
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
            assert!(kept.folder(root).join("manifest.json").is_file());
        }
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
        orden_base::paths::put(folder.join("manifest.json"), "{}").expect("a manifest");
        orden_base::paths::put(root.join(super::LIST), "[{\"id\": ").expect("half written");
        let mode = |mode: u32| {
            std::fs::set_permissions(root, std::fs::Permissions::from_mode(mode)).expect("mode");
        };
        mode(0o555);
        let read_then = read(root);
        tidy(root);
        mode(0o755);
        assert!(read_then.is_err(), "{read_then:?}");
        assert_eq!(std::fs::read_to_string(root.join(super::LIST)).expect("kept"), "[{\"id\": ");
        assert!(folder.join("manifest.json").is_file());
    }
    #[test]
    fn a_removed_extension_s_every_version_goes_with_it() {
        let root = tempfile::tempdir().expect("a folder");
        let root = root.path();
        let id = "a".repeat(32);
        for version in ["1.0", "1.1"] {
            std::fs::create_dir_all(folder_of(root, &id, version)).expect("a folder");
        }
        super::forget(root, &id);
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
            orden_base::paths::put(elsewhere.join(version).join("manifest.json"), "{}")
                .expect("a file");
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
        super::forget(&root, &id);
        write(&root, &[]).expect("written");
        tidy(&root);
        let checked = crx::checked(&bytes, &id, None).expect("checked");
        assert!(unpack_checked(&root, &checked).is_err());
        assert!(super::found(&root).is_empty());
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
