use orden_web_engine::NativeWindow;

#[cfg(target_os = "linux")]
mod x11;
#[cfg(target_os = "linux")]
pub use x11::{bare, desktop_scale, float, frame, hide, move_resize, window_id};

#[cfg(not(target_os = "linux"))]
mod no_x11 {
    pub fn window_id(_window: &tauri::Window<orden_base::Engine>) -> Option<u32> {
        None
    }
    pub fn float(_window: u32) {}
    pub fn bare(_window: u32) {}
    pub fn hide(_window: u32) {}
    pub fn frame(_window: u32, _scale: f64) -> Result<(), String> {
        Ok(())
    }
    pub fn desktop_scale() -> Option<f64> {
        None
    }
}
#[cfg(not(target_os = "linux"))]
pub use no_x11::{bare, desktop_scale, float, frame, hide, window_id};

pub fn page_id(webview: &tauri::webview::PlatformWebview) -> Option<NativeWindow> {
    crate::engine::engine().ok().and_then(|engine| (engine.page_id)(webview))
}
pub fn x11_page(webview: &tauri::webview::PlatformWebview) -> Option<u32> {
    page_id(webview).and_then(NativeWindow::as_x11)
}
