use std::path::Path;
use std::sync::OnceLock;

use orden_base::kept::Word;

pub const SCRIPT: &str = include_str!("gpu.js");
static SEEN: OnceLock<String> = OnceLock::new();
static CHOICE: Word = Word::new("gpu.txt");
pub const OFF: [&str; 2] = ["--disable-gpu", "--disable-gpu-compositing"];
static ACCELERATED: OnceLock<bool> = OnceLock::new();
pub fn accelerated(config: &Path) -> bool {
    *ACCELERATED.get_or_init(|| chosen(config))
}
fn chosen(config: &Path) -> bool {
    !CHOICE.is(config, "off")
}
#[derive(serde::Serialize)]
pub struct Drawing {
    on: bool,
    line: Option<String>,
}
#[tauri::command(async)]
pub fn gpu_drawing(app: tauri::AppHandle<orden_base::Engine>) -> Result<Drawing, String> {
    Ok(Drawing { on: chosen(&orden_base::paths::config_dir(&app)?), line: SEEN.get().cloned() })
}
#[tauri::command(async)]
pub fn gpu_choose(app: tauri::AppHandle<orden_base::Engine>, on: bool) -> Result<(), String> {
    CHOICE.keep(&orden_base::paths::config_dir(&app)?, if on { "on" } else { "off" })
}
fn software(renderer: &str) -> bool {
    let renderer = renderer.to_lowercase();
    ["swiftshader", "llvmpipe", "softpipe", "lavapipe", "software", "basic render driver"]
        .iter()
        .any(|one| renderer.contains(one))
}
fn said(renderer: Option<&str>) -> String {
    match renderer.filter(|one| !one.trim().is_empty()) {
        Some(one) if software(one) => format!("software ({one})"),
        Some(one) => format!("hardware ({one})"),
        None => "software (no WebGL)".to_owned(),
    }
}
#[tauri::command(async)]
pub fn gpu_seen(app: tauri::AppHandle<orden_base::Engine>, renderer: Option<String>) {
    let seen = said(renderer.as_deref());
    let line = format!("gpu: {seen}");
    if SEEN.set(seen).is_ok() {
        orden_base::logs::say(&app, "info", &line);
    }
}
#[cfg(test)]
mod tests {
    use super::{chosen, said, software, CHOICE, SCRIPT};

    #[test]
    fn what_draws_is_said_as_the_log_says_it() {
        assert_eq!(said(None), "software (no WebGL)");
        assert_eq!(said(Some(" ")), "software (no WebGL)");
        assert_eq!(said(Some("llvmpipe")), "software (llvmpipe)");
        assert_eq!(said(Some("Radeon")), "hardware (Radeon)");
    }
    #[test]
    fn only_off_in_the_file_turns_hardware_acceleration_off() {
        let config = tempfile::tempdir().unwrap();
        assert!(chosen(config.path()), "no file is on");
        CHOICE.keep(config.path(), "off").unwrap();
        assert!(!chosen(config.path()));
        CHOICE.keep(config.path(), "on").unwrap();
        assert!(chosen(config.path()));
        CHOICE.keep(config.path(), "").unwrap();
        assert!(chosen(config.path()), "half a file is on");
    }
    #[test]
    fn a_software_renderer_is_told_from_a_card() {
        for (renderer, by_hand) in [
            ("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)))", true),
            ("ANGLE (Mesa, llvmpipe (LLVM 19.1.7, 256 bits), OpenGL 4.5)", true),
            ("ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11)", true),
            ("ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-85 GPU Direct3D11, D3D11)", false),
            ("ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)", false),
            ("ANGLE (AMD, AMD Radeon RX 6600 (radeonsi, LLVM 19.1.7), OpenGL 4.6)", false),
        ] {
            assert_eq!(software(renderer), by_hand, "{renderer}");
        }
    }
    #[test]
    fn the_script_asks_by_the_command_s_name() {
        assert!(SCRIPT.contains("'gpu_seen'"));
    }
}
