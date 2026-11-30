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
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::AppHandle;

    use orden_base::paths::{config_dir, made, write_atomically};

    const FILE: &str = "window-frame";
    const SYSTEM: &str = "system";
    const ORDEN: &str = "orden";
    static CHOSEN: AtomicBool = AtomicBool::new(false);
    pub fn system() -> bool {
        CHOSEN.load(Ordering::Relaxed)
    }
    pub fn read(app: &AppHandle) {
        CHOSEN.store(config_dir(app).is_ok_and(|dir| kept(&dir)), Ordering::Relaxed);
    }
    pub fn wear(app: &AppHandle, system: bool) -> Result<bool, String> {
        keep(&config_dir(app)?, system)?;
        CHOSEN.store(system, Ordering::Relaxed);
        let windows = orden_base::labels::document_windows(app);
        let mut worn = system;
        for window in &windows {
            window
                .set_decorations(system)
                .map_err(|error| format!("the frame could not be changed: {error}"))?;
            if window.is_decorated().map_err(|error| format!("the frame is unknown: {error}"))?
                != system
            {
                worn = !system;
            }
        }
        if let Some(front) = windows.iter().find(|one| one.is_focused().unwrap_or(false)) {
            orden_placement::placement::raised(front);
        }
        Ok(worn)
    }
    fn kept(dir: &Path) -> bool {
        std::fs::read_to_string(dir.join(FILE)).is_ok_and(|said| said.trim() == SYSTEM)
    }
    fn keep(dir: &Path, system: bool) -> Result<(), String> {
        made(dir)?;
        write_atomically(&dir.join(FILE), if system { SYSTEM } else { ORDEN }.as_bytes())
    }
    #[cfg(test)]
    mod tests {
        use super::{keep, kept, FILE};

        #[test]
        fn the_frame_is_orden_s_until_the_system_s_is_kept() {
            let dir = tempfile::tempdir().expect("a folder");
            assert!(!kept(dir.path()));
            keep(dir.path(), true).expect("kept");
            assert!(kept(dir.path()));
            keep(dir.path(), false).expect("kept");
            assert!(!kept(dir.path()));
        }
        #[test]
        fn a_word_nobody_wrote_is_orden_s_frame() {
            let dir = tempfile::tempdir().expect("a folder");
            std::fs::write(dir.path().join(FILE), "systemd\n").expect("written");
            assert!(!kept(dir.path()));
            std::fs::write(dir.path().join(FILE), " system\n").expect("written");
            assert!(kept(dir.path()));
        }
        #[test]
        fn a_choice_is_kept_in_a_folder_not_made_yet() {
            let dir = tempfile::tempdir().expect("a folder");
            let deeper = dir.path().join("not").join("yet");
            keep(&deeper, true).expect("kept");
            assert!(kept(&deeper));
        }
    }
}
