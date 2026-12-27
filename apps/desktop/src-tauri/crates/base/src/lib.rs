pub mod cache;
pub mod carry;
pub mod clock;
pub mod der;
#[cfg(desktop)]
pub mod family;
mod former_spaces;
pub mod gone;
pub mod handed;
pub mod kept;
pub mod labels;
pub mod lane;
pub use lane::{Held, Slow};
pub mod letters;
#[cfg(target_os = "linux")]
pub mod linux;
pub mod logs;
pub mod mark;
pub mod one_app;
pub mod outside;
pub mod paths;
pub mod pours;
#[cfg(desktop)]
pub mod printed;
#[cfg(desktop)]
pub mod program;
pub mod real;
#[cfg(desktop)]
pub mod rebased;
pub mod sent;
pub mod shown;
pub mod sought;
#[cfg(desktop)]
pub mod stat;
pub mod trace;
pub mod trees;
#[cfg(desktop)]
pub mod usage;
pub mod watched;
pub mod window;
pub mod wire;
pub mod words;

#[cfg(mobile)]
pub type Engine = tauri::Wry;
#[cfg(desktop)]
pub type Engine = tauri::DynRuntime;
pub fn screens(app: &tauri::AppHandle<Engine>) -> Vec<tauri::Monitor> {
    let mut screens = app.available_monitors().unwrap_or_default();
    if let Ok(Some(primary)) = app.primary_monitor() {
        screens.sort_by_key(|one| one.position() != primary.position());
    }
    screens
}
