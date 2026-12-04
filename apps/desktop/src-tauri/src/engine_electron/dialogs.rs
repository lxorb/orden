use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{Manager as _, Window};
use tauri_plugin_dialog as _;
use tauri_runtime_electron::wire::{Filter, Pick, Picking};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenOptions {
    title: Option<String>,
    #[serde(default)]
    filters: Vec<Filter>,
    #[serde(default)]
    multiple: bool,
    #[serde(default)]
    directory: bool,
    default_path: Option<String>,
    can_create_directories: Option<bool>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveOptions {
    title: Option<String>,
    #[serde(default)]
    filters: Vec<Filter>,
    default_path: Option<String>,
    can_create_directories: Option<bool>,
}
#[derive(Serialize)]
#[serde(untagged)]
enum Opened {
    Many(Option<Vec<PathBuf>>),
    One(Option<PathBuf>),
}
async fn picked(window: &Window, pick: Pick) -> Result<Option<Vec<PathBuf>>, String> {
    let label = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || super::shell()?.pick(&label, pick))
        .await
        .map_err(|error| error.to_string())?
        .map(|paths| paths.map(|paths| paths.into_iter().map(PathBuf::from).collect()))
        .map_err(|error| error.to_string())
}
#[tauri::command]
async fn open(window: Window, options: OpenOptions) -> Result<Opened, String> {
    let picking = match (options.directory, options.multiple) {
        (true, true) => Picking::Folders,
        (true, false) => Picking::Folder,
        (false, true) => Picking::Files,
        (false, false) => Picking::File,
    };
    let pick = Pick {
        picking,
        title: options.title,
        default_path: options.default_path,
        filters: options.filters,
        create_directories: options.can_create_directories.unwrap_or(true),
    };
    let paths = picked(&window, pick).await?;
    let scopes = window.state::<tauri::scope::Scopes>();
    for path in paths.iter().flatten() {
        if options.directory {
            scopes.allow_directory(path, true)
        } else {
            scopes.allow_file(path)
        }
        .map_err(|error| error.to_string())?;
    }
    Ok(if options.multiple {
        Opened::Many(paths)
    } else {
        Opened::One(paths.and_then(|paths| paths.into_iter().next()))
    })
}
#[tauri::command]
async fn save(window: Window, options: SaveOptions) -> Result<Option<PathBuf>, String> {
    let pick = Pick {
        picking: Picking::Save,
        title: options.title,
        default_path: options.default_path,
        filters: options.filters,
        create_directories: options.can_create_directories.unwrap_or(true),
    };
    let path = picked(&window, pick).await?.and_then(|paths| paths.into_iter().next());
    if let Some(path) = &path {
        window
            .state::<tauri::scope::Scopes>()
            .allow_file(path)
            .map_err(|error| error.to_string())?;
    }
    Ok(path)
}
pub(crate) fn plugin() -> tauri::plugin::TauriPlugin<orden_base::Engine> {
    tauri::plugin::Builder::new("dialog")
        .invoke_handler(tauri::generate_handler![open, save])
        .build()
}
