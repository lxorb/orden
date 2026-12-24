use serde::Serialize;
use std::ffi::OsStr;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use tauri::AppHandle;

use crate::notes::{move_entry, respelled};
use crate::trash::folder_deleted;
use orden_base::letters::within;
use orden_base::paths::{self, a_space, cannot, is_reserved, judged_space, same_entry};
use orden_base::trees::trees_of;

const MAX_NAME: usize = 64;
const MOST_NAME_BYTES: usize = 200;
const MAX_TRIES: usize = 500;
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
#[tauri::command(async)]
pub fn create_space(app: AppHandle, name: String) -> Result<Space, String> {
    created(&paths::spaces_root(&app)?, &name)
}
pub(crate) fn created(dir: &Path, name: &str) -> Result<Space, String> {
    let wanted = folder_name(name).ok_or("that name cannot be used for a folder")?;
    let mut candidate = wanted.clone();
    for counter in 2..=MAX_TRIES {
        let path = dir.join(&candidate);
        match fs::create_dir(&path) {
            Ok(()) => return Ok(space_at(&path)),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                candidate = format!("{wanted} {counter}");
            }
            Err(error) => return Err(cannot("create", &path, &error)),
        }
    }
    Err(format!("there are already too many spaces called {wanted}"))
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
    let source = judged_space(base, from)?;
    let target = source.with_file_name(wanted);
    if !source.is_dir() {
        return Err(format!("{from} is not a space"));
    }
    if source != target {
        let respelling = respelled(&source, &target, same_entry);
        if !respelling && target.exists() {
            return Err("a space with that name already exists".into());
        }
        move_entry(&source, &target, respelling)?;
        crate::trash::space_renamed(base, &source, &target);
    }
    Ok(space_at(&target))
}
#[tauri::command]
pub async fn delete_space(app: AppHandle, path: String) -> Result<(), String> {
    let (trees, base) = (trees_of(&app, &[&path]), paths::spaces_dir(&app)?);
    folder_deleted(trees, base, move || a_space(&app, &path)).await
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
    use super::folder_name;
    use std::collections::BTreeMap;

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
