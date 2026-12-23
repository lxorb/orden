#![cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod address;
pub mod app_icon;
pub mod app_place;
pub mod appearance;
#[cfg(target_os = "windows")]
pub mod com;
pub mod default_browser;
mod device;
pub mod document_window;
pub mod fonts;
#[cfg(any(target_os = "linux", test))]
mod former_desktop;
#[cfg(windows)]
mod former_prog_ids;
#[cfg(target_os = "linux")]
pub mod front_x;
pub mod full_screen;
pub mod gpu;
pub mod ground;
#[cfg(any(target_os = "linux", test))]
mod icon_theme;
mod icons;
pub mod kinds;
#[cfg(target_os = "macos")]
pub mod lights;
pub mod link_preview;
pub mod menu_bar;
pub mod package_manager;
#[cfg(target_os = "linux")]
pub mod packagekit;
pub mod presence;
pub mod region;
#[cfg(target_os = "windows")]
pub mod shell_menu;
pub mod system_update;
pub mod time_sense;
pub mod touchpad;
pub mod updates;
pub mod usage_held;
#[cfg(any(windows, test))]
mod win_apps;
