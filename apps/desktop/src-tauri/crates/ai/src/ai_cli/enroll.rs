use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::run::run_to_end;
use super::{Tool, TELLING};
use orden_base::kept::{Kept, Start};
use orden_base::paths::config_dir;
use orden_base::program::Program;

const SHIPPED: &str = "so.orden.Orden";
const NAME: &str = "orden";
const TEST_HOME: &str = "ORDEN_ENROLL_HOME";
#[derive(Debug, Serialize, Deserialize)]
struct Switch {
    #[serde(default)]
    off: bool,
}
static SWITCH: Kept<Switch> =
    Kept::new("enroll.json", |start, _| Switch { off: matches!(start, Start::Broken(_)) });
fn is_on_in(dir: &Path) -> bool {
    SWITCH.read(dir).is_ok_and(|kept| !kept.off)
}
fn is_on(app: &AppHandle) -> bool {
    config_dir(app).is_ok_and(|dir| is_on_in(&dir))
}
fn test_home() -> Option<PathBuf> {
    std::env::var_os(TEST_HOME).filter(|one| !one.is_empty()).map(PathBuf::from)
}
fn offered(app: &AppHandle) -> bool {
    test_home().is_some()
        || (!cfg!(debug_assertions)
            && app.config().identifier == SHIPPED
            && orden_placement::placement::away().is_none()
            && !orden_system::app_place::app_stuck())
}
fn get_args(name: &str) -> Vec<OsString> {
    ["mcp", "get", name].map(OsString::from).to_vec()
}
fn add_args(tool: Tool, orden: &Path) -> Vec<OsString> {
    let mut args: Vec<OsString> = match tool {
        Tool::ClaudeCode | Tool::Gemini => vec!["mcp", "add", "--scope", "user", NAME, "--"],
        Tool::Codex => vec!["mcp", "add", NAME, "--"],
    }
    .into_iter()
    .map(OsString::from)
    .collect();
    args.extend([orden.as_os_str().to_owned(), OsString::from("mcp")]);
    args
}
fn remove_args(tool: Tool, name: &str) -> Vec<OsString> {
    match tool {
        Tool::ClaudeCode | Tool::Gemini => vec!["mcp", "remove", "--scope", "user", name],
        Tool::Codex => vec!["mcp", "remove", name],
    }
    .into_iter()
    .map(OsString::from)
    .collect()
}
fn homed(program: &Program, args: &[OsString], folder: &Path, home: Option<&Path>) -> Command {
    let mut command = super::command(program, args, folder, None);
    if let Some(home) = home {
        command
            .env("HOME", home)
            .env("USERPROFILE", home)
            .env("CLAUDE_CONFIG_DIR", home.join(".claude"))
            .env("CODEX_HOME", home.join(".codex"));
    }
    command
}
fn entry(program: &Program, name: &str, folder: &Path, home: Option<&Path>) -> Option<String> {
    let said = run_to_end(homed(program, &get_args(name), folder, home), TELLING).ok()?;
    (said.ended.code == Some(0)).then_some(said.out)
}
#[derive(Debug, PartialEq, Eq)]
enum Held {
    None,
    Ours,
    Older,
    Theirs,
}
fn held(program: &Program, name: &str, folder: &Path, orden: &Path, home: Option<&Path>) -> Held {
    match entry(program, name, folder, home) {
        None => Held::None,
        Some(said) if said.contains(orden.to_string_lossy().as_ref()) => Held::Ours,
        Some(said)
            if crate::mcp::program::command_in(&said)
                .is_some_and(|command| crate::mcp::program::older_copy(command, orden)) =>
        {
            Held::Older
        }
        Some(_) => Held::Theirs,
    }
}
fn remove(program: &Program, tool: Tool, name: &str, folder: &Path, home: Option<&Path>) {
    let _ = run_to_end(homed(program, &remove_args(tool, name), folder, home), TELLING);
}
fn add(program: &Program, tool: Tool, folder: &Path, orden: &Path, home: Option<&Path>) {
    let _ = run_to_end(homed(program, &add_args(tool, orden), folder, home), TELLING);
}
pub fn carry_over(program: &Program, tool: Tool, folder: &Path, orden: &Path, home: Option<&Path>) {
    if held(program, NAME, folder, orden, home) == Held::Older {
        remove(program, tool, NAME, folder, home);
        add(program, tool, folder, orden, home);
    }
}
pub fn enroll(program: &Program, tool: Tool, folder: &Path, orden: &Path, home: Option<&Path>) {
    carry_over(program, tool, folder, orden, home);
    if entry(program, NAME, folder, home).is_none() {
        add(program, tool, folder, orden, home);
    }
}
pub fn unenroll(program: &Program, tool: Tool, folder: &Path, orden: &Path, home: Option<&Path>) {
    if matches!(held(program, NAME, folder, orden, home), Held::Ours | Held::Older) {
        remove(program, tool, NAME, folder, home);
    }
}
fn each(app: &AppHandle, act: fn(&Program, Tool, &Path, &Path, Option<&Path>)) {
    let Ok(folder) = super::workroom(app) else {
        return;
    };
    let Ok(orden) = crate::mcp::program::program() else {
        return;
    };
    orden_base::lane::aside(move || {
        let home = test_home();
        for tool in [Tool::ClaudeCode, Tool::Codex] {
            if let Some(found) = tool.find() {
                act(&found, tool, &folder, &orden, home.as_deref());
            }
        }
    });
}
pub fn keep_enrolled(app: &AppHandle) {
    let app = app.clone();
    orden_base::lane::aside(move || {
        if offered(&app) {
            each(&app, if is_on(&app) { enroll } else { carry_over });
        }
    });
}
#[derive(Serialize)]
pub struct Standing {
    offered: bool,
    on: bool,
}
pub fn standing(app: &AppHandle) -> Standing {
    Standing { offered: offered(app), on: is_on(app) }
}
pub fn turned(app: &AppHandle, on: bool) -> Result<(), String> {
    SWITCH.update(&config_dir(app)?, |kept| {
        kept.off = !on;
        Ok(())
    })?;
    if offered(app) {
        each(app, if on { enroll } else { unenroll });
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_program_is_added_the_way_it_adds_a_server_itself() {
        let orden = Path::new("C:/Orden/orden.exe");
        let line = |args: Vec<OsString>| {
            args.iter().map(|one| one.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" ")
        };
        assert_eq!(
            line(add_args(Tool::ClaudeCode, orden)),
            "mcp add --scope user orden -- C:/Orden/orden.exe mcp"
        );
        assert_eq!(line(add_args(Tool::Codex, orden)), "mcp add orden -- C:/Orden/orden.exe mcp");
        assert_eq!(line(remove_args(Tool::ClaudeCode, NAME)), "mcp remove --scope user orden");
        assert_eq!(line(remove_args(Tool::Codex, NAME)), "mcp remove orden");
        assert_eq!(line(get_args(NAME)), "mcp get orden");
    }
    #[test]
    fn the_switch_is_on_unless_turned_off_or_not_known_to_be_on() {
        let dir = tempfile::tempdir().expect("a folder");
        assert!(is_on_in(dir.path()));
        for (text, on) in [
            ("{}", true),
            (r#"{"off":false}"#, true),
            (r#"{"off":true}"#, false),
            (r#"{"off":"later"}"#, false),
            (r#"{"off":tr"#, false),
        ] {
            orden_base::paths::put(dir.path().join("enroll.json"), text).expect("written");
            assert_eq!(is_on_in(dir.path()), on, "{text}");
        }
        assert!(!is_on_in(dir.path()), "and it stays off");
    }
}
