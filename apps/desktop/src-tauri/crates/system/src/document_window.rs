use tauri::Window;

#[tauri::command]
pub fn show_document(
    window: Window,
    title: String,
    edited: bool,
    path: Option<String>,
) -> Result<(), String> {
    window
        .set_title(&title)
        .map_err(|error| format!("the window could not be retitled: {error}"))?;
    #[cfg(target_os = "macos")]
    mark_document(&window, edited, path.unwrap_or_default())?;
    #[cfg(not(target_os = "macos"))]
    let _ = (edited, path);
    Ok(())
}
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
fn mark_document(window: &Window, edited: bool, path: String) -> Result<(), String> {
    use objc2_app_kit::NSWindow;
    use tauri::Manager as _;

    let on = window.clone();
    window
        .run_on_main_thread(move || {
            let Ok(handle) = on.ns_window() else { return };
            if let Some(shown) = unsafe { handle.cast::<NSWindow>().as_ref() } {
                shown.setDocumentEdited(edited);
                shown.setRepresentedFilename(&objc2_foundation::NSString::from_str(&path));
            }
        })
        .map_err(|error| format!("the window could not be marked: {error}"))
}
