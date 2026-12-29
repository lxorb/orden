use tauri::AppHandle;

pub fn own_frame<R: tauri::Runtime, M: tauri::Manager<R>>(
    builder: tauri::WebviewWindowBuilder<'_, R, M>,
) -> tauri::WebviewWindowBuilder<'_, R, M> {
    #[cfg(target_os = "macos")]
    let builder =
        builder.decorations(true).title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    #[cfg(windows)]
    let builder = builder.decorations(false);
    #[cfg(not(any(target_os = "macos", windows)))]
    let builder = builder.decorations(chosen::system());
    builder
}
pub fn read_chosen(app: &AppHandle) {
    #[cfg(any(target_os = "macos", windows))]
    let _ = app;
    #[cfg(not(any(target_os = "macos", windows)))]
    chosen::read(app);
}
#[tauri::command(async)]
pub fn set_frame(app: AppHandle, system: bool) -> Result<bool, String> {
    #[cfg(any(target_os = "macos", windows))]
    {
        let _ = (app, system);
        Ok(false)
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    chosen::wear(&app, system)
}
#[cfg(not(any(target_os = "macos", windows)))]
mod chosen {
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::AppHandle;

    use orden_base::kept::Word;
    use orden_base::paths::config_dir;

    static FRAME: Word = Word::new("window-frame");
    const SYSTEM: &str = "system";
    static CHOSEN: AtomicBool = AtomicBool::new(false);
    pub fn system() -> bool {
        CHOSEN.load(Ordering::Relaxed)
    }
    pub fn read(app: &AppHandle) {
        CHOSEN.store(config_dir(app).is_ok_and(|dir| FRAME.is(&dir, SYSTEM)), Ordering::Relaxed);
    }
    pub fn wear(app: &AppHandle, system: bool) -> Result<bool, String> {
        FRAME.keep(&config_dir(app)?, if system { SYSTEM } else { "orden" })?;
        CHOSEN.store(system, Ordering::Relaxed);
        let framed = |window: &tauri::Window| {
            window.is_decorated().map_err(|error| format!("the frame is unknown: {error}"))
        };
        let mut worn = system;
        let mut front = None;
        for window in orden_base::labels::document_windows(app) {
            if framed(&window)? == system {
                continue;
            }
            window
                .set_decorations(system)
                .map_err(|error| format!("the frame could not be changed: {error}"))?;
            if framed(&window)? != system {
                worn = !system;
            }
            if orden_base::labels::in_front(&window) {
                front = Some(window);
            }
        }
        if let Some(front) = front {
            orden_placement::placement::raised(&front);
        }
        Ok(worn)
    }
}
