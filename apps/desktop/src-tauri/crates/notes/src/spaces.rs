use serde::Serialize;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use crate::notes::{looked_in, move_entry, respelled, stamp_of, there_or_unsure, Look};
use crate::space_watch::KEPT;
use crate::tree::{read_tree, Entry, TreeOptions};
use orden_base::letters::within;
use orden_base::paths::{self, is_reserved, judged_space, same_entry};
use orden_base::trees::trees_of;

pub(crate) const FROM: &str = ".from";
pub(crate) const RETIRED: &str = ".retired";
pub(crate) const CONVERTING: &str = ".converting";
const MAX_NAME: usize = 64;
const MOST_NAME_BYTES: usize = 200;
#[derive(Serialize)]
pub struct Space {
    name: String,
    path: String,
}
#[tauri::command(async)]
pub fn spaces_root(app: AppHandle) -> Result<String, String> {
    Ok(paths::spaces_root(&app)?.to_string_lossy().to_string())
}
#[tauri::command(async)]
pub fn list_spaces(app: AppHandle) -> Result<Vec<Space>, String> {
    listed(&paths::spaces_root(&app)?)
}
pub(crate) fn listed(dir: &Path) -> Result<Vec<Space>, String> {
    let mut spaces: Vec<Space> =
        orden_base::real::space_roots(dir)?.iter().map(|path| space_at(path)).collect();
    spaces.sort_by_key(|space| space.name.to_lowercase());
    Ok(spaces)
}
#[derive(Serialize)]
pub struct KeptSpace {
    folder: Entry,
    converting: bool,
    from: Look,
}
#[derive(Serialize)]
pub struct KeptSpaces {
    folders: Vec<KeptSpace>,
    retired: Look,
}
#[tauri::command]
pub async fn kept_spaces(app: AppHandle) -> Result<KeptSpaces, String> {
    orden_base::lane::off_the_runtime(move || kept(&app)).await
}
pub(crate) fn kept(app: &AppHandle) -> Result<KeptSpaces, String> {
    let home = paths::spaces_root(app)?.join(KEPT);
    let options = TreeOptions { every: true, ..TreeOptions::default() };
    let tree = read_tree(app.clone(), home.to_string_lossy().into(), Some(options));
    kept_in(&home, tree, |path| {
        looked_in(app, &path.to_string_lossy()).unwrap_or(Look::Unread { token: None })
    })
}
fn kept_in(
    home: &Path,
    tree: Result<Entry, String>,
    look: impl Fn(PathBuf) -> Look,
) -> Result<KeptSpaces, String> {
    let children = match tree {
        Ok(tree) if tree.unlisted => return Err(format!("{} could not be read", home.display())),
        Ok(tree) => tree.children,
        Err(error) if there_or_unsure(home) => return Err(error),
        Err(_) => Vec::new(),
    };
    let folders = children.into_iter().filter(|one| one.is_dir).map(|folder| {
        let at = Path::new(&folder.path);
        let converting = !matches!(stamp_of(&at.join(CONVERTING)), Ok(None));
        let from = look(at.join(FROM));
        KeptSpace { folder, converting, from }
    });
    Ok(KeptSpaces { folders: folders.collect(), retired: look(home.join(RETIRED)) })
}
#[tauri::command(async)]
pub fn create_space(app: AppHandle, name: String) -> Result<Space, String> {
    created(&paths::spaces_root(&app)?, &name)
}
pub(crate) fn created(dir: &Path, name: &str) -> Result<Space, String> {
    let wanted = folder_name(name).ok_or("that name cannot be used for a folder")?;
    paths::claimed(&dir.join(wanted), None, |_| false).map(|path| space_at(&path))
}
#[tauri::command]
pub async fn space_from(
    app: AppHandle,
    name: String,
    held: Vec<String>,
    from: String,
) -> Result<Space, String> {
    let (dir, source) = (paths::spaces_dir(&app)?, paths::chosen(&app, &from)?);
    let place = trees_of(&app, &[dir.join(&name)]);
    place.held_off(move || brought(&source, &dir, &name, &held)).await
}
fn brought(source: &Path, dir: &Path, name: &str, held: &[String]) -> Result<Space, String> {
    if !source.is_dir() {
        return Err(format!("{} is not a folder", source.display()));
    }
    let own = dir.join(KEPT);
    if paths::lies_in(&own, source) || paths::lies_in(source, &own) {
        return Err(format!(
            "{} holds Orden's own files, so it cannot be chosen",
            source.display()
        ));
    }
    let wanted = dir.join(folder_name(name).ok_or("that name cannot be used for a folder")?);
    let is_held = |one: &Path| {
        let name = space_at(one).name.to_lowercase();
        held.iter().any(|held| held.to_lowercase() == name)
    };
    let target = paths::first_spot(&wanted, false, |one| {
        !is_held(one)
            && (paths::same_path(source, one)
                || !paths::taken(one, false)
                || orden_base::carry::remove_empty(one).is_ok())
    });
    if !paths::same_path(source, &target) {
        orden_base::carry::copy_whole(source, &target)?;
    }
    Ok(space_at(&target))
}
#[tauri::command]
pub async fn rename_space(app: AppHandle, from: String, name: String) -> Result<Space, String> {
    let wanted = folder_name(&name).ok_or("that name cannot be used for a folder")?;
    let to = Path::new(&from).with_file_name(&wanted).to_string_lossy().into_owned();
    trees_of(&app, &[&from, &to])
        .held_off(move || -> Result<Space, String> {
            renamed(&paths::spaces_dir(&app)?, &from, &wanted)
        })
        .await
}
pub(crate) fn renamed(base: &Path, from: &str, wanted: &str) -> Result<Space, String> {
    let half = paths::judged_half_space(base, from);
    let is_half = half.is_ok();
    let source = judged_space(base, from).or(half)?;
    if !source.is_dir() {
        return Err(format!("{from} is not a space"));
    }
    let mut target = source.with_file_name(wanted);
    if is_half {
        target = paths::first_spot(&target, false, |one| !there_or_unsure(one));
    }
    if source != target {
        let respelling = respelled(&source, &target, same_entry);
        if !respelling && target.exists() {
            return Err("a space with that name already exists".into());
        }
        move_entry(&source, &target, respelling)?;
        crate::trash::folder_moved(base, &source, &target);
    }
    Ok(space_at(&target))
}
fn space_at(path: &Path) -> Space {
    Space {
        name: path.file_name().map(OsStr::to_string_lossy).unwrap_or_default().into_owned(),
        path: path.to_string_lossy().to_string(),
    }
}
pub(crate) fn folder_name(input: &str) -> Option<String> {
    let refused = |one: char| one.is_control() || r#"<>:"/\|?*"#.contains(one);
    let at_the_ends = |one: char| one == '.' || one.is_whitespace();
    let words: Vec<_> = input
        .split(|one: char| refused(one) || one.is_whitespace())
        .filter(|word| !word.is_empty())
        .collect();
    let whole = words.join(" ");
    let short: String = whole.trim_matches(at_the_ends).chars().take(MAX_NAME).collect();
    let name = within(&short, MOST_NAME_BYTES).trim_matches(at_the_ends);
    if is_reserved(name) {
        return Some(format!("{name} space"));
    }
    (!name.is_empty()).then(|| name.to_owned())
}
#[cfg(test)]
mod tests {
    use super::{brought, folder_name, kept_in, renamed};
    use crate::notes::looked;
    use crate::tree::{tree_at, TreeOptions};
    use orden_base::paths::put;
    use std::collections::BTreeMap;
    use std::fs;
    use std::path::Path;

    #[test]
    fn a_folder_chosen_for_a_space_is_copied_beside_what_is_there_or_is_the_space_s_own() {
        let dir = tempfile::tempdir().expect("a folder");
        let (place, chosen) = (dir.path().join("Work"), dir.path().join("else/Mine"));
        let own = dir.path().join(".orden/Plans");
        fs::create_dir_all(&own).expect("a space kept there");
        fs::create_dir_all(chosen.join("In")).expect("the chosen folder");
        put(chosen.join("In/a.md"), b"one").expect("a note in it");
        let held = ["work 2".to_owned()];
        let into = |from: &Path| brought(from, dir.path(), "Work", &held).map(|space| space.name);
        for refused in [&dir.path().join("none"), &own, dir.path()] {
            assert!(into(refused).is_err());
        }
        fs::create_dir(&place).expect("an empty folder in its place");
        assert_eq!(into(&chosen), Ok("Work".to_owned()));
        assert_eq!(into(&chosen), Ok("Work 3".to_owned()));
        assert_eq!(into(&place), Ok("Work".to_owned()));
        for at in ["Work/In/a.md", "Work 3/In/a.md", "else/Mine/In/a.md"] {
            assert_eq!(fs::read(dir.path().join(at)).expect("the note"), b"one");
        }
    }
    #[test]
    fn the_spaces_kept_are_told_whole_and_a_home_that_will_not_read_is_never_none() {
        let dir = tempfile::tempdir().expect("a folder");
        let home = dir.path().join(".orden");
        let told = |tree| kept_in(&home, tree, |path| looked(&path));
        let read = || {
            let options = TreeOptions { every: true, ..TreeOptions::default() };
            tree_at(&home, &home, &options, 100)
        };
        let none = serde_json::to_value(told(read()).expect("no home yet")).expect("said");
        assert_eq!(none, serde_json::json!({ "folders": [], "retired": { "kind": "gone" } }));
        for name in ["Half", "Plans", ".work"] {
            fs::create_dir_all(home.join(name)).expect("made");
        }
        for (at, words) in [
            ("Plans/Plans", ""),
            ("Plans/.from", "/old\n"),
            ("Half/.converting", ""),
            (".retired", "/gone\n"),
        ] {
            put(home.join(at), words).expect("written");
        }
        let said = serde_json::to_value(told(read()).expect("read")).expect("said");
        assert_eq!(said["retired"]["text"], "/gone\n");
        let [half, plans] = said["folders"].as_array().expect("a list").as_slice() else {
            panic!("two spaces, not {said}");
        };
        assert_eq!((&half["converting"], &half["from"]["kind"]), (&true.into(), &"gone".into()));
        assert_eq!(
            (&plans["converting"], &plans["from"]["text"]),
            (&false.into(), &"/old\n".into())
        );
        assert_eq!(plans["folder"]["children"][0]["name"], "Plans");
        assert!(told(Err("in use".into())).is_err());
    }

    #[test]
    fn only_a_real_half_copy_directly_beside_the_spaces_becomes_one() {
        let dir = tempfile::tempdir().expect("a folder");
        let base = dir.path();
        for at in ["Work/.a.orden.tmp", ".orden/.a.orden.tmp", ".trash", ".a", "Out"] {
            fs::create_dir_all(base.join(at)).expect("made");
        }
        put(base.join(".file.orden.tmp"), "x").expect("written");
        #[cfg(unix)]
        std::os::unix::fs::symlink(base.join("Out"), base.join(".link.orden.tmp")).expect("a link");
        let goes = |from: &str| renamed(base, &base.join(from).to_string_lossy(), "Vault").is_ok();
        for from in [
            "Work/.a.orden.tmp",
            ".orden/.a.orden.tmp",
            ".orden",
            ".trash",
            ".a",
            ".file.orden.tmp",
            ".link.orden.tmp",
            "Work/../../.a.orden.tmp",
        ] {
            assert!(!goes(from), "{from}");
        }
        fs::create_dir_all(base.join(".a.orden.tmp/In")).expect("made");
        put(base.join(".a.orden.tmp/In/a.md"), "one").expect("written");
        assert!(goes(".a.orden.tmp"));
        assert_eq!(fs::read_to_string(base.join("Vault/In/a.md")).expect("read"), "one");
    }

    #[test]
    fn a_space_is_called_what_the_table_the_browser_is_held_to_says() {
        #[derive(serde::Deserialize)]
        struct Rules {
            names: BTreeMap<String, Option<String>>,
        }
        let table = include_str!("../../../../src/lib/web-backend/test/rules.json");
        for (asked, called) in serde_json::from_str::<Rules>(table).expect("the table").names {
            assert_eq!(folder_name(&asked), called, "{asked:?}");
        }
    }
}
