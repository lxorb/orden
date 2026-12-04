use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use orden_base::{Engine, Held as _};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{Manager as _, ResourceId, Webview};
use tauri_runtime_electron::wire::{MenuRole, MenuRow, SystemItem};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
enum ItemKind {
    Menu,
    MenuItem,
    Predefined,
    Submenu,
    Check,
}
#[derive(Deserialize)]
enum Predefined {
    Separator,
    Copy,
    Cut,
    Paste,
    SelectAll,
    Undo,
    Redo,
    Minimize,
    Maximize,
    Fullscreen,
    Hide,
    HideOthers,
    ShowAll,
    CloseWindow,
    Quit,
    About(#[allow(dead_code, reason = "the shell's About names itself")] serde_json::Value),
    Services,
    BringAllToFront,
}
impl From<Predefined> for SystemItem {
    fn from(said: Predefined) -> Self {
        match said {
            Predefined::Separator => Self::Separator,
            Predefined::Copy => Self::Copy,
            Predefined::Cut => Self::Cut,
            Predefined::Paste => Self::Paste,
            Predefined::SelectAll => Self::SelectAll,
            Predefined::Undo => Self::Undo,
            Predefined::Redo => Self::Redo,
            Predefined::Minimize => Self::Minimize,
            Predefined::Maximize => Self::Maximize,
            Predefined::Fullscreen => Self::Fullscreen,
            Predefined::Hide => Self::Hide,
            Predefined::HideOthers => Self::HideOthers,
            Predefined::ShowAll => Self::ShowAll,
            Predefined::CloseWindow => Self::CloseWindow,
            Predefined::Quit => Self::Quit,
            Predefined::About(_) => Self::About,
            Predefined::Services => Self::Services,
            Predefined::BringAllToFront => Self::BringAllToFront,
        }
    }
}
#[derive(Default, Deserialize)]
struct Options {
    id: Option<String>,
    text: Option<String>,
    enabled: Option<bool>,
    checked: Option<bool>,
    accelerator: Option<String>,
    item: Option<Predefined>,
    #[serde(default)]
    items: Vec<(ResourceId, ItemKind)>,
}
struct Kept {
    text: Option<String>,
    enabled: bool,
    checked: Option<bool>,
    accelerator: Option<String>,
    role: Option<MenuRole>,
    rows: Vec<Arc<Row>>,
}
struct Row {
    id: String,
    kind: ItemKind,
    item: Option<SystemItem>,
    chosen: Channel<String>,
    kept: Mutex<Kept>,
}
impl tauri::Resource for Row {}
impl Row {
    fn rows(&self) -> Vec<Arc<Self>> {
        self.kept.held().rows.clone()
    }
    fn said(&self) -> MenuRow {
        let rows = self.rows().iter().map(|row| row.said()).collect();
        let kept = self.kept.held();
        let text = kept.text.clone();
        match (self.kind, self.item) {
            (ItemKind::Predefined, Some(item)) => {
                MenuRow::System { id: self.id.clone(), item, text }
            }
            (ItemKind::Menu | ItemKind::Submenu, _) => MenuRow::Submenu {
                id: self.id.clone(),
                text: text.unwrap_or_default(),
                enabled: kept.enabled,
                rows,
                role: kept.role,
            },
            _ => MenuRow::Item {
                id: self.id.clone(),
                text: text.unwrap_or_default(),
                enabled: kept.enabled,
                checked: kept.checked,
                accelerator: kept.accelerator.clone(),
            },
        }
    }
    fn find(self: &Arc<Self>, id: &str) -> Option<Arc<Self>> {
        if self.id == id && self.kind != ItemKind::Menu {
            return Some(self.clone());
        }
        self.rows().iter().find_map(|row| row.find(id))
    }
}
#[derive(Default)]
struct Bar {
    shown: Option<Arc<Row>>,
    said: Vec<MenuRow>,
}
static MADE: AtomicU32 = AtomicU32::new(1);
static BAR: Mutex<Bar> = Mutex::new(Bar { shown: None, said: Vec::new() });
fn changed() -> Result<(), String> {
    let mut bar = BAR.held();
    let Some(MenuRow::Submenu { rows, .. }) = bar.shown.as_ref().map(|shown| shown.said()) else {
        return Ok(());
    };
    if rows == bar.said {
        return Ok(());
    }
    bar.said.clone_from(&rows);
    super::shell().and_then(|shell| shell.menu(rows)).map_err(|error| error.to_string())
}
pub(crate) fn picked(id: &str) {
    let found = BAR.held().shown.as_ref().and_then(|shown| shown.find(id));
    if let Some(row) = found {
        let _ = row.chosen.send(row.id.clone());
    }
}
fn row(webview: &Webview<Engine>, rid: ResourceId) -> Result<Arc<Row>, String> {
    webview.resources_table().get::<Row>(rid).map_err(|error| error.to_string())
}
fn rows(
    webview: &Webview<Engine>,
    items: &[(ResourceId, ItemKind)],
) -> Result<Vec<Arc<Row>>, String> {
    items.iter().map(|(rid, _)| row(webview, *rid)).collect()
}
fn with(
    webview: &Webview<Engine>,
    rid: ResourceId,
    change: impl FnOnce(&mut Kept),
) -> Result<(), String> {
    let row = row(webview, rid)?;
    change(&mut row.kept.held());
    changed()
}
#[tauri::command]
fn new(
    webview: Webview<Engine>,
    kind: ItemKind,
    options: Option<Options>,
    handler: Channel<String>,
) -> Result<(ResourceId, String), String> {
    let said = options.unwrap_or_default();
    if kind == ItemKind::Predefined && said.item.is_none() {
        return Err("a system item names which one it is".to_owned());
    }
    let inside = rows(&webview, &said.items)?;
    let mut table = webview.resources_table();
    let made = Row {
        id: said.id.unwrap_or_else(|| format!("row-{}", MADE.fetch_add(1, Ordering::Relaxed))),
        kind,
        item: said.item.map(SystemItem::from),
        chosen: handler,
        kept: Mutex::new(Kept {
            text: said.text,
            enabled: said.enabled.unwrap_or(true),
            checked: (kind == ItemKind::Check).then(|| said.checked.unwrap_or_default()),
            accelerator: said.accelerator,
            role: None,
            rows: inside,
        }),
    };
    let id = made.id.clone();
    Ok((table.add(made), id))
}
#[tauri::command]
fn append(
    webview: Webview<Engine>,
    rid: ResourceId,
    items: Vec<(ResourceId, ItemKind)>,
) -> Result<(), String> {
    let added = rows(&webview, &items)?;
    with(&webview, rid, |kept| kept.rows.extend(added))
}
#[tauri::command]
fn remove(
    webview: Webview<Engine>,
    rid: ResourceId,
    item: (ResourceId, ItemKind),
) -> Result<(), String> {
    let gone = row(&webview, item.0)?;
    with(&webview, rid, |kept| kept.rows.retain(|one| !Arc::ptr_eq(one, &gone)))
}
#[tauri::command]
fn set_text(webview: Webview<Engine>, rid: ResourceId, text: String) -> Result<(), String> {
    with(&webview, rid, |kept| kept.text = Some(text))
}
#[tauri::command]
fn set_enabled(webview: Webview<Engine>, rid: ResourceId, enabled: bool) -> Result<(), String> {
    with(&webview, rid, |kept| kept.enabled = enabled)
}
#[tauri::command]
fn set_checked(webview: Webview<Engine>, rid: ResourceId, checked: bool) -> Result<(), String> {
    with(&webview, rid, |kept| kept.checked = Some(checked))
}
#[tauri::command]
fn set_accelerator(
    webview: Webview<Engine>,
    rid: ResourceId,
    accelerator: Option<String>,
) -> Result<(), String> {
    with(&webview, rid, |kept| kept.accelerator = accelerator)
}
#[tauri::command]
fn set_as_app_menu(webview: Webview<Engine>, rid: ResourceId) -> Result<(), String> {
    let menu = row(&webview, rid)?;
    BAR.held().shown = Some(menu);
    changed()
}
#[tauri::command]
fn set_as_windows_menu_for_nsapp(webview: Webview<Engine>, rid: ResourceId) -> Result<(), String> {
    with(&webview, rid, |kept| kept.role = Some(MenuRole::Window))
}
#[tauri::command]
fn set_as_help_menu_for_nsapp(webview: Webview<Engine>, rid: ResourceId) -> Result<(), String> {
    with(&webview, rid, |kept| kept.role = Some(MenuRole::Help))
}
pub(crate) fn plugin() -> tauri::plugin::TauriPlugin<Engine> {
    tauri::plugin::Builder::new("menu")
        .invoke_handler(tauri::generate_handler![
            new,
            append,
            remove,
            set_text,
            set_enabled,
            set_checked,
            set_accelerator,
            set_as_app_menu,
            set_as_windows_menu_for_nsapp,
            set_as_help_menu_for_nsapp
        ])
        .build()
}
