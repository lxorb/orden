use std::ffi::OsStr;
use std::path::{Path, PathBuf};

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
#[derive(Debug, PartialEq, Eq)]
enum Held {
    None,
    Ours,
    Older,
    Theirs,
}
pub struct Entry {
    pub program: Program,
    pub tool: Tool,
    pub folder: PathBuf,
    pub orden: PathBuf,
    pub home: Option<PathBuf>,
}
fn args<'a>(tool: Tool, what: &'a str, rest: &[&'a OsStr]) -> Vec<&'a OsStr> {
    let own = match (what, tool) {
        ("get", _) | (_, Tool::Codex) => vec!["mcp", what, NAME],
        _ => vec!["mcp", what, "--scope", "user", NAME],
    };
    own.into_iter().map(OsStr::new).chain(rest.iter().copied()).collect()
}
impl Entry {
    fn mcp(&self, what: &str, rest: &[&OsStr]) -> Option<String> {
        let args = args(self.tool, what, rest);
        let mut command = super::command(&self.program, &args, &self.folder, None);
        if let Some(home) = &self.home {
            command
                .env("HOME", home)
                .env("USERPROFILE", home)
                .env("CLAUDE_CONFIG_DIR", home.join(".claude"))
                .env("CODEX_HOME", home.join(".codex"));
        }
        let said = run_to_end(command, TELLING).ok()?;
        (said.ended.code == Some(0)).then_some(said.out)
    }
    fn held(&self) -> Held {
        let Some(said) = self.mcp("get", &[]) else {
            return Held::None;
        };
        let older = |command| crate::mcp::program::older_copy(command, &self.orden);
        match crate::mcp::program::command_in(&said) {
            _ if said.contains(self.orden.to_string_lossy().as_ref()) => Held::Ours,
            Some(command) if older(command) => Held::Older,
            _ => Held::Theirs,
        }
    }
    fn add(&self) {
        self.mcp("add", &[OsStr::new("--"), self.orden.as_os_str(), OsStr::new("mcp")]);
    }
    pub fn carry_over(&self) {
        if self.held() == Held::Older {
            self.mcp("remove", &[]);
            self.add();
        }
    }
    pub fn enroll(&self) {
        self.carry_over();
        if self.held() == Held::None {
            self.add();
        }
    }
    pub fn unenroll(&self) {
        if matches!(self.held(), Held::Ours | Held::Older) {
            self.mcp("remove", &[]);
        }
    }
}
fn each(app: &AppHandle, act: fn(&Entry)) {
    let (Ok(folder), Ok(orden)) = (super::workroom(app), crate::mcp::program::program()) else {
        return;
    };
    orden_base::lane::aside(move || {
        for tool in [Tool::ClaudeCode, Tool::Codex] {
            if let Some(program) = tool.find() {
                let (folder, orden) = (folder.clone(), orden.clone());
                act(&Entry { program, tool, folder, orden, home: test_home() });
            }
        }
    });
}
pub fn keep_enrolled(app: &AppHandle) {
    let app = app.clone();
    orden_base::lane::aside(move || {
        if offered(&app) {
            each(&app, if is_on(&app) { Entry::enroll } else { Entry::carry_over });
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
        each(app, if on { Entry::enroll } else { Entry::unenroll });
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_program_is_added_the_way_it_adds_a_server_itself() {
        for (tool, what, rest, line) in [
            (Tool::ClaudeCode, "add", &["--", "x"][..], "mcp add --scope user orden -- x"),
            (Tool::Codex, "add", &["--", "x"], "mcp add orden -- x"),
            (Tool::ClaudeCode, "remove", &[], "mcp remove --scope user orden"),
            (Tool::Codex, "remove", &[], "mcp remove orden"),
            (Tool::ClaudeCode, "get", &[], "mcp get orden"),
            (Tool::Codex, "get", &[], "mcp get orden"),
        ] {
            let rest: Vec<&OsStr> = rest.iter().map(OsStr::new).collect();
            assert_eq!(args(tool, what, &rest).join(OsStr::new(" ")), OsStr::new(line));
        }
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
