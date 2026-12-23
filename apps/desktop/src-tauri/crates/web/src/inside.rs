use orden_base::kept::Word;
use orden_base::paths::config_dir;
use std::path::Path;
use std::sync::OnceLock;

pub static CHOICE: Word = Word::new("pages-inside");
static AT_LAUNCH: OnceLock<bool> = OnceLock::new();
pub fn wanted(config: &Path) -> bool {
    *AT_LAUNCH.get_or_init(|| CHOICE.is(config, "1"))
}
#[tauri::command(async)]
pub fn web_inside(app: tauri::AppHandle<orden_base::Engine>) -> bool {
    config_dir(&app).is_ok_and(|config| CHOICE.is(&config, "1"))
}
#[tauri::command(async)]
pub fn web_inside_choose(
    app: tauri::AppHandle<orden_base::Engine>,
    on: bool,
) -> Result<(), String> {
    CHOICE.keep(&config_dir(&app)?, if on { "1" } else { "0" })
}
