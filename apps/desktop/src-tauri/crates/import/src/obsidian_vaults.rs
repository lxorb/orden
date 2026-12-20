use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use serde::Serialize;
use std::collections::VecDeque;
use std::fs;
use std::path::{Component, Path, PathBuf};

use orden_base::clock;
use orden_base::paths::{folded, inside, MAX_DEPTH};

#[derive(Serialize, Debug, PartialEq)]
pub struct Vault {
    pub name: String,
    pub path: String,
}
#[derive(Serialize, Debug, PartialEq)]
pub struct VaultFile {
    pub path: String,
    pub size: u64,
    pub modified: u64,
    pub created: u64,
}
const MOST_FILES: usize = 200_000;
const SETTINGS: &str = ".obsidian";
#[tauri::command(async)]
pub fn obsidian_vaults() -> Vec<Vault> {
    listed()
        .into_iter()
        .filter(|path| path.is_dir())
        .map(|path| Vault {
            name: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            path: path.to_string_lossy().into_owned(),
        })
        .collect()
}
#[tauri::command(async)]
pub fn obsidian_vault_files(vault: String) -> Result<Vec<VaultFile>, String> {
    let root = known(&vault, &listed())?;
    Ok(files_of(&root))
}
#[tauri::command(async)]
pub fn read_obsidian_file(vault: String, path: String) -> Result<String, String> {
    let root = known(&vault, &listed())?;
    let file = file_in(&root, &path)?;
    let bytes = fs::read(&file).map_err(|error| format!("{path} could not be read: {error}"))?;
    Ok(BASE64.encode(bytes))
}
fn listed() -> Vec<PathBuf> {
    listed_in(&config_files())
}
fn listed_in(configs: &[PathBuf]) -> Vec<PathBuf> {
    let mut found: Vec<(i64, PathBuf)> = Vec::new();
    for config in configs {
        let Ok(text) = fs::read_to_string(config) else {
            continue;
        };
        for (when, vault) in dated_in(&text) {
            match found.iter_mut().find(|(_, one)| *one == vault) {
                Some(held) => held.0 = held.0.max(when),
                None => found.push((when, vault)),
            }
        }
    }
    found.sort_by_key(|(when, _)| std::cmp::Reverse(*when));
    found.into_iter().map(|(_, path)| path).collect()
}
fn config_files() -> Vec<PathBuf> {
    let mut found = Vec::new();
    if let Some(config) = dirs::config_dir() {
        found.push(config.join("obsidian").join("obsidian.json"));
    }
    #[cfg(target_os = "linux")]
    if let Some(home) = dirs::home_dir() {
        found.push(home.join(".var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json"));
        found.push(home.join("snap/obsidian/current/.config/obsidian/obsidian.json"));
    }
    found
}
#[cfg(test)]
fn vaults_in(text: &str) -> Vec<PathBuf> {
    dated_in(text).into_iter().map(|(_, path)| path).collect()
}
fn dated_in(text: &str) -> Vec<(i64, PathBuf)> {
    let Ok(said) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let Some(vaults) = said.get("vaults").and_then(|one| one.as_object()) else {
        return Vec::new();
    };
    let mut found: Vec<(i64, PathBuf)> = vaults
        .values()
        .filter_map(|vault| {
            let path = vault.get("path")?.as_str()?;
            let when = vault.get("ts").and_then(serde_json::Value::as_i64).unwrap_or(0);
            Some((when, PathBuf::from(path)))
        })
        .collect();
    found.sort_by_key(|(when, _)| std::cmp::Reverse(*when));
    found
}
fn known(vault: &str, listed: &[PathBuf]) -> Result<PathBuf, String> {
    let asked = folded(Path::new(vault));
    listed
        .iter()
        .find(|one| inside(one, &asked) && inside(&asked, one))
        .cloned()
        .ok_or_else(|| format!("{vault} is not a vault Obsidian lists"))
}
fn file_in(root: &Path, path: &str) -> Result<PathBuf, String> {
    let asked = Path::new(path);
    let plain = asked.components().all(|part| matches!(part, Component::Normal(_)));
    if !plain {
        return Err(format!("{path} is not a file inside the vault"));
    }
    let file = root.join(asked);
    let real = fs::canonicalize(&file).map_err(|error| format!("{path}: {error}"))?;
    let real_root = fs::canonicalize(root).map_err(|error| format!("the vault: {error}"))?;
    if !inside(&real_root, &real) || !real.is_file() {
        return Err(format!("{path} is not a file inside the vault"));
    }
    Ok(real)
}
fn files_of(root: &Path) -> Vec<VaultFile> {
    let mut found = Vec::new();
    let mut folders = VecDeque::from([(root.to_path_buf(), 0)]);
    let mut hidden = VecDeque::new();
    while let Some((folder, depth)) = folders.pop_front().or_else(|| hidden.pop_front()) {
        if depth > MAX_DEPTH || found.len() >= MOST_FILES {
            continue;
        }
        for inner in read_into(root, &folder, &mut found) {
            let later =
                inner.file_name().is_some_and(|name| name.to_string_lossy().starts_with('.'))
                    && !inner.ends_with(SETTINGS);
            let queue = if later { &mut hidden } else { &mut folders };
            queue.push_back((inner, depth + 1));
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}
fn read_into(root: &Path, folder: &Path, found: &mut Vec<VaultFile>) -> Vec<PathBuf> {
    let mut folders = Vec::new();
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        let Some(relative) = relative(root, &path) else {
            continue;
        };
        if kind.is_dir() {
            if !left(&relative) {
                folders.push(path);
            }
        } else if kind.is_file() {
            let data = entry.metadata().ok();
            found.push(VaultFile {
                path: relative,
                size: data.as_ref().map_or(0, fs::Metadata::len),
                modified: clock::of(data.as_ref().and_then(|one| one.modified().ok())),
                created: clock::of(data.as_ref().and_then(|one| one.created().ok())),
            });
            if found.len() >= MOST_FILES {
                break;
            }
        }
    }
    folders
}
fn relative(root: &Path, path: &Path) -> Option<String> {
    let rest = path.strip_prefix(root).ok()?;
    let parts: Option<Vec<&str>> =
        rest.components().map(|part| part.as_os_str().to_str()).collect();
    Some(parts?.join("/"))
}
fn left(folder: &str) -> bool {
    let name = folder.rsplit('/').next().unwrap_or(folder);
    matches!(name, ".git" | ".trash" | "node_modules")
        || (name == SETTINGS && folder != SETTINGS)
        || folder.strip_prefix(SETTINGS).is_some_and(|rest| rest.starts_with('/'))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_comes_newest_first() {
        let text = r#"{"vaults":{
            "a1":{"path":"/home/me/Old","ts":100},
            "b2":{"path":"/home/me/Work","ts":300,"open":true},
            "c3":{"path":"/home/me/Uni","ts":200}
        }}"#;
        assert_eq!(
            vaults_in(text),
            vec![
                PathBuf::from("/home/me/Work"),
                PathBuf::from("/home/me/Uni"),
                PathBuf::from("/home/me/Old"),
            ]
        );
    }
    #[test]
    fn a_file_obsidian_could_not_read_lists_nothing() {
        assert!(vaults_in("not json").is_empty());
        assert!(vaults_in(r#"{"other":1}"#).is_empty());
    }
    #[test]
    fn every_list_obsidian_keeps_is_read_each_vault_once() {
        let here = tempfile::tempdir().expect("a folder");
        let native = here.path().join("native.json");
        let flatpak = here.path().join("flatpak.json");
        fs::write(
            &native,
            r#"{"vaults":{"a":{"path":"/gone/Old","ts":1},"b":{"path":"/home/me/Work","ts":2}}}"#,
        )
        .expect("the native list");
        fs::write(
            &flatpak,
            r#"{"vaults":{"c":{"path":"/home/me/Notes","ts":3},"d":{"path":"/home/me/Work","ts":2}}}"#,
        )
        .expect("the Flatpak's list");
        assert_eq!(
            listed_in(&[native, here.path().join("missing.json"), flatpak]),
            vec![
                PathBuf::from("/home/me/Notes"),
                PathBuf::from("/home/me/Work"),
                PathBuf::from("/gone/Old"),
            ]
        );
    }
    #[test]
    fn vaults_from_every_list_come_newest_first() {
        let here = tempfile::tempdir().expect("a folder");
        let native = here.path().join("native.json");
        let flatpak = here.path().join("flatpak.json");
        fs::write(
            &native,
            r#"{"vaults":{"a":{"path":"/home/me/Old","ts":1700000000000},"b":{"path":"/home/me/Work","ts":1600000000000}}}"#,
        )
        .expect("the native list");
        fs::write(
            &flatpak,
            r#"{"vaults":{"c":{"path":"/home/me/Notes","ts":1790000000000},"d":{"path":"/home/me/Work","ts":1800000000000}}}"#,
        )
        .expect("the Flatpak's list");
        assert_eq!(
            listed_in(&[native, flatpak]),
            vec![
                PathBuf::from("/home/me/Work"),
                PathBuf::from("/home/me/Notes"),
                PathBuf::from("/home/me/Old"),
            ]
        );
    }
    #[cfg(unix)]
    #[test]
    fn a_name_that_is_not_utf8_is_not_listed_as_one_nobody_can_read() {
        use std::os::unix::ffi::OsStrExt;

        let here = tempfile::tempdir().expect("a folder");
        let vault = here.path();
        if fs::write(vault.join(std::ffi::OsStr::from_bytes(b"Caf\xe9.md")), "# Cafe").is_err() {
            return;
        }
        fs::write(vault.join("Read me.md"), "x").expect("a note");
        let files = files_of(vault);
        let paths: Vec<&str> = files.iter().map(|one| one.path.as_str()).collect();
        assert_eq!(paths, vec!["Read me.md"]);
        for file in &files {
            assert!(file_in(vault, &file.path).is_ok());
        }
    }
    #[test]
    fn only_a_listed_vault_is_read() {
        let listed = vec![PathBuf::from("/home/me/Work")];
        assert!(known("/home/me/Work", &listed).is_ok());
        assert!(known("/home/me/Work/../Work", &listed).is_ok());
        assert!(known("/home/me", &listed).is_err());
        assert!(known("/home/me/Work/Inner", &listed).is_err());
        assert!(known("/etc", &listed).is_err());
    }
    #[test]
    fn a_file_is_read_only_from_inside_the_vault() {
        let here = tempfile::tempdir().expect("a folder");
        let vault = here.path().join("Vault");
        fs::create_dir_all(vault.join("Notes")).expect("folders");
        fs::write(vault.join("Notes/A.md"), "# A").expect("a note");
        fs::write(here.path().join("secret.txt"), "no").expect("a file beside it");
        assert!(file_in(&vault, "Notes/A.md").is_ok());
        assert!(file_in(&vault, "../secret.txt").is_err());
        assert!(file_in(&vault, "/etc/passwd").is_err());
        assert!(file_in(&vault, "Notes").is_err());
        assert!(file_in(&vault, "Missing.md").is_err());
    }
    #[cfg(unix)]
    #[test]
    fn a_link_out_of_the_vault_is_neither_listed_nor_read() {
        let here = tempfile::tempdir().expect("a folder");
        let vault = here.path().join("Vault");
        let away = here.path().join("Away");
        fs::create_dir_all(vault.join("Bilder")).expect("folders");
        fs::create_dir_all(&away).expect("a folder beside it");
        fs::write(vault.join("Bilder/kept.png"), "png").expect("a picture");
        fs::write(away.join("secret.png"), "no").expect("a file beside it");
        std::os::unix::fs::symlink(away.join("secret.png"), vault.join("Bilder/secret.png"))
            .expect("a file link");
        std::os::unix::fs::symlink(&away, vault.join("Away")).expect("a folder link");
        let listed: Vec<String> = files_of(&vault).into_iter().map(|one| one.path).collect();
        assert_eq!(listed, vec!["Bilder/kept.png".to_string()]);
        assert!(file_in(&vault, "Bilder/kept.png").is_ok());
        assert!(file_in(&vault, "Bilder/secret.png").is_err());
        assert!(file_in(&vault, "Away/secret.png").is_err());
    }
    #[test]
    fn the_walk_leaves_the_big_folders_apps_keep_and_lists_the_rest_for_the_import_to_judge() {
        let here = tempfile::tempdir().expect("a folder");
        let vault = here.path();
        for folder in [
            ".obsidian/plugins/dataview",
            ".obsidian/themes/Minimal",
            ".obsidian/snippets",
            "Old vault/.obsidian",
            ".git",
            ".trash",
            ".attachments",
            "Projects/node_modules/x",
            "Projects/Sub",
        ] {
            fs::create_dir_all(vault.join(folder)).expect("a folder");
        }
        for file in [
            ".obsidian/app.json",
            ".obsidian/templates.json",
            ".obsidian/workspace.json",
            ".obsidian/workspace-mobile.json",
            ".obsidian/workspaces.json",
            ".obsidian/.DS_Store",
            ".obsidian/._app.json",
            ".obsidian/snippets/.DS_Store",
            ".obsidian/snippets/wide.css",
            ".obsidian/plugins/dataview/main.js",
            ".obsidian/themes/Minimal/theme.css",
            "Old vault/.obsidian/app.json",
            "Old vault/Note.md",
            ".git/HEAD",
            ".trash/Old.md",
            ".DS_Store",
            ".attachments/cat.png",
            "Projects/node_modules/x/index.js",
            "Projects/Sub/Plan.md",
            "Read me.md",
        ] {
            fs::write(vault.join(file), "x").expect("a file");
        }
        let paths: Vec<String> = files_of(vault).into_iter().map(|one| one.path).collect();
        assert_eq!(
            paths,
            vec![
                ".DS_Store",
                ".attachments/cat.png",
                ".obsidian/.DS_Store",
                ".obsidian/._app.json",
                ".obsidian/app.json",
                ".obsidian/templates.json",
                ".obsidian/workspace-mobile.json",
                ".obsidian/workspace.json",
                ".obsidian/workspaces.json",
                "Old vault/Note.md",
                "Projects/Sub/Plan.md",
                "Read me.md",
            ]
        );
    }
    #[test]
    fn a_note_icloud_took_off_this_mac_is_listed_by_its_placeholder() {
        let here = tempfile::tempdir().expect("a folder");
        let vault = here.path();
        fs::write(vault.join(".Plan.md.icloud"), "bplist00").expect("a placeholder");
        fs::write(vault.join("Home.md"), "# Home").expect("a note");
        let paths: Vec<String> = files_of(vault).into_iter().map(|one| one.path).collect();
        assert_eq!(paths, vec![".Plan.md.icloud", "Home.md"]);
    }
    #[test]
    fn a_file_is_listed_with_when_it_was_last_written() {
        let here = tempfile::tempdir().expect("a folder");
        let note = here.path().join("Old.md");
        fs::write(&note, "# Old").expect("a note");
        let then = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_600_000_000);
        fs::File::options()
            .write(true)
            .open(&note)
            .and_then(|file| file.set_modified(then))
            .expect("an old time");
        let listed = files_of(here.path());
        assert_eq!(listed[0].modified, 1_600_000_000_000);
        assert!(listed[0].created > 0);
    }
}
