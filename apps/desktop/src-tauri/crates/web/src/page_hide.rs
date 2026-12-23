fn on_its_window(view: &tauri::Webview, act: fn(u32)) {
    let _ = view.with_webview(move |platform| {
        if let Some(page) = crate::host::x11_page(&platform) {
            act(page);
        }
    });
}
pub fn out_of_sight(view: &tauri::Webview) {
    on_its_window(view, crate::host::hide);
}
pub fn no_ground(view: &tauri::Webview) {
    on_its_window(view, crate::host::bare);
}
