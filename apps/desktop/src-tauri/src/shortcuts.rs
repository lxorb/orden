use tauri::AppHandle;

#[tauri::command(async)]
pub fn shortcuts_offered() -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::siri::offered()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}
#[tauri::command]
pub async fn open_shortcuts() -> Result<(), String> {
    orden_base::lane::off_the_runtime(|| -> Result<(), String> {
        #[cfg(target_os = "macos")]
        {
            orden_base::outside::command("/usr/bin/open")
                .args(["-b", "com.apple.shortcuts"])
                .spawn()
                .map(orden_base::printed::left_running)
                .map_err(|error| format!("could not open Shortcuts: {error}"))
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err("there is no Shortcuts app here".to_owned())
        }
    })
    .await
}
#[tauri::command(async)]
pub fn shortcuts_added(app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    #[cfg(target_os = "macos")]
    {
        crate::siri::added(&app)?
            .into_iter()
            .map(|one| serde_json::to_value(one).map_err(|error| error.to_string()))
            .collect()
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("there is no Shortcuts app here".to_owned())
    }
}
#[tauri::command(async)]
pub fn shortcuts_added_taken(app: AppHandle, id: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        crate::siri::taken(&app, &id)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err(format!("{id} is not a task Shortcuts added"))
    }
}
#[tauri::command(async)]
pub fn shortcuts_left_inbox(app: AppHandle) -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        crate::siri::left_inbox(&app).map(|path| path.to_string_lossy().into_owned())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}
