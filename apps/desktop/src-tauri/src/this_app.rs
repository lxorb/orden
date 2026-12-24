use orden_system::{app_place, package_manager, usage_held};

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThisApp {
    manager: Option<&'static str>,
    stuck: bool,
    sandbox_blocked: bool,
    usage_held: bool,
}
#[tauri::command(async)]
pub fn this_app() -> ThisApp {
    ThisApp {
        manager: package_manager::install_manager(),
        stuck: app_place::app_stuck(),
        sandbox_blocked: crate::engine::sandbox::sandbox_blocked(),
        usage_held: usage_held::usage_held(),
    }
}
