use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use orden_base::gone::is_gone;
use orden_base::logs::log_file;
use orden_base::paths::{
    cannot, config_dir, folded, made, made_new, same_path, write_atomically, CUSTOM_CSS_FILE,
    SCRATCHPAD_FILE, SNIPPETS_FILE,
};

const CUSTOM_CSS: &str = "/* Loaded after the active theme. Anything here wins. */\n";
const SNIPPETS: &str = "{\n  \"todo\": \"- [ ] \",\n  \"note\": \"> [!NOTE]\\n> \"\n}\n";
const MOST_BYTES: usize = 64 * 1024;
fn file_of(dir: &Path, id: &str) -> Result<PathBuf, String> {
    let plain = |one: char| one.is_ascii_lowercase() || one.is_ascii_digit();
    if id.len() > 39 || !id.starts_with(plain) || !id.chars().all(|one| plain(one) || one == '-') {
        return Err(format!("{id} is not a theme id"));
    }
    Ok(dir.join(format!("{id}.css")))
}
#[derive(Serialize)]
pub struct ThemeFile {
    id: String,
    name: String,
    path: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OwnPlace {
    Themes,
    CustomCss,
    Snippets,
    Scratchpad,
    Log,
}
#[tauri::command(async)]
pub fn own_place(app: AppHandle, which: OwnPlace) -> Result<String, String> {
    let place = match which {
        OwnPlace::Themes => themes_root(&app),
        OwnPlace::CustomCss => started(&app, CUSTOM_CSS_FILE, CUSTOM_CSS),
        OwnPlace::Snippets => started(&app, SNIPPETS_FILE, SNIPPETS),
        OwnPlace::Scratchpad => started(&app, SCRATCHPAD_FILE, ""),
        OwnPlace::Log => log_file(&app),
    }?;
    Ok(place.to_string_lossy().to_string())
}
#[tauri::command(async)]
pub fn list_themes(app: AppHandle) -> Result<Vec<ThemeFile>, String> {
    listed(&themes_root(&app)?)
}
pub(crate) fn listed(dir: &Path) -> Result<Vec<ThemeFile>, String> {
    let mut themes = Vec::new();
    let entries = fs::read_dir(dir).map_err(|error| cannot("read", dir, &error))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !is_css(&path) {
            continue;
        }
        let stem = path.file_stem().and_then(OsStr::to_str).unwrap_or("theme").to_string();
        themes.push(ThemeFile {
            id: format!("file:{stem}"),
            name: humanise(&stem),
            path: path.to_string_lossy().to_string(),
        });
    }
    themes.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(themes)
}
#[tauri::command(async)]
pub fn read_theme(app: AppHandle, path: String) -> Result<String, String> {
    words_of(&themes_root(&app)?, &path)
}
pub(crate) fn words_of(dir: &Path, path: &str) -> Result<String, String> {
    let target = folded(Path::new(path));
    if !is_a_theme(dir, &target) {
        return Err(format!("{path} is not one of Orden's own stylesheets"));
    }
    fs::read_to_string(&target).map_err(|error| cannot("read", &target, &error))
}
fn is_a_theme(dir: &Path, target: &Path) -> bool {
    target.parent().is_some_and(|parent| same_path(dir, parent)) && is_css(target)
}
#[tauri::command(async)]
pub fn write_theme(app: AppHandle, id: String, css: String) -> Result<String, String> {
    written(&themes_root(&app)?, &id, &css)
}
pub(crate) fn written(dir: &Path, id: &str, css: &str) -> Result<String, String> {
    let target = file_of(dir, id)?;
    if css.len() > MOST_BYTES {
        return Err("that stylesheet is larger than a theme".into());
    }
    write_atomically(&target, css.as_bytes())?;
    Ok(target.to_string_lossy().to_string())
}
#[tauri::command(async)]
pub fn remove_theme(app: AppHandle, id: String) -> Result<(), String> {
    removed(&themes_root(&app)?, &id)
}
pub(crate) fn removed(dir: &Path, id: &str) -> Result<(), String> {
    let path = file_of(dir, id)?;
    orden_base::kept::delete_own_file(&path).map_err(|error| cannot("remove", &path, &error))
}
fn started(app: &AppHandle, name: &str, content: &str) -> Result<PathBuf, String> {
    let path = settings_dir(app)?.join(name);
    if is_gone(&path) {
        made_new(&path, content.as_bytes())?;
    }
    Ok(path)
}
#[tauri::command(async)]
pub fn read_custom_css(app: AppHandle) -> String {
    kept(&app, CUSTOM_CSS_FILE).unwrap_or_default()
}
#[tauri::command(async)]
pub fn read_snippets(app: AppHandle) -> String {
    kept(&app, SNIPPETS_FILE).unwrap_or_else(|| "{}".into())
}
fn kept(app: &AppHandle, name: &str) -> Option<String> {
    fs::read_to_string(settings_dir(app).ok()?.join(name)).ok()
}
fn settings_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = config_dir(app)?;
    made(&dir)?;
    Ok(dir)
}
fn themes_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = settings_dir(app)?.join("themes");
    made(&dir)?;
    Ok(dir)
}
fn is_css(path: &Path) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .is_some_and(|extension| extension.eq_ignore_ascii_case("css"))
}
fn humanise(stem: &str) -> String {
    let spaced = stem.replace(['-', '_'], " ");
    let mut letters = spaced.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().collect::<String>() + letters.as_str(),
        None => spaced,
    }
}
#[cfg(test)]
mod tests {
    use super::{humanise, is_a_theme, is_css};
    use std::path::{Path, PathBuf};

    fn path(parts: &[&str]) -> PathBuf {
        parts.iter().collect()
    }
    #[test]
    fn only_a_stylesheet_in_the_themes_folder_is_a_theme() {
        let settings = path(&["AppData", "so.orden.Orden"]);
        let themes = settings.join("themes");
        assert!(is_a_theme(&themes, &themes.join("warm-paper.css")));
        assert!(is_a_theme(&themes, &themes.join("Night Owl.CSS")));
        assert!(!is_a_theme(&themes, &settings.join("custom.css")));
        assert!(!is_a_theme(
            &themes,
            &settings.join("history").join("0123456789abcdef").join("1.css")
        ));
        assert!(!is_a_theme(&themes, &themes.join("deep").join("a.css")));
        assert!(!is_a_theme(&themes, &themes.join("snippets.json")));
        assert!(!is_a_theme(&themes, &themes.join("origin.txt")));
        assert!(!is_a_theme(&themes, &themes));
    }
    #[test]
    fn labels_a_theme_the_way_typora_does() {
        assert_eq!(humanise("solarized_light"), "Solarized light");
        assert_eq!(humanise(""), "");
        assert_eq!(humanise("über-thema"), "Über thema");
        assert!(is_css(Path::new("a/b.css")));
        assert!(is_css(Path::new("a/b.CSS")));
        assert!(!is_css(Path::new("a/b.scss")));
        assert!(!is_css(Path::new("a/b")));
    }
}
