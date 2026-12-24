use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::AppHandle;

use super::Tool;

const CLAUDE_OVERRIDES: [&str; 3] =
    ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];
const CODEX_OVERRIDES: [&str; 2] = ["OPENAI_API_KEY", "CODEX_API_KEY"];
const GEMINI_OVERRIDES: [&str; 2] = ["GEMINI_API_KEY", "GOOGLE_API_KEY"];
#[cfg(not(target_os = "macos"))]
const CODEX_CONFIG: &str = "cli_auth_credentials_store = \"keyring\"\n";
#[cfg(target_os = "macos")]
const CODEX_CONFIG: &str = "cli_auth_credentials_store = \"file\"\n";
#[cfg_attr(not(any(test, target_os = "macos")), allow(dead_code))]
const CODEX_CONFIG_BEFORE: &str = "cli_auth_credentials_store = \"keyring\"\n";
#[cfg_attr(not(any(test, target_os = "macos")), allow(dead_code))]
fn config_now(held: Option<&str>, now: &str) -> Option<&'static str> {
    match held {
        None => Some(CODEX_CONFIG),
        Some(text) if text == CODEX_CONFIG_BEFORE && now != CODEX_CONFIG_BEFORE => {
            Some(CODEX_CONFIG)
        }
        Some(_) => None,
    }
}
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Home {
    tool: Tool,
    dir: PathBuf,
}
impl Home {
    pub fn variable(&self) -> &'static str {
        match self.tool {
            Tool::ClaudeCode => "CLAUDE_CONFIG_DIR",
            Tool::Codex => "CODEX_HOME",
            Tool::Gemini => "GEMINI_CLI_HOME",
        }
    }
    pub fn dir(&self) -> &Path {
        &self.dir
    }
    pub fn apply(&self, command: &mut Command) {
        let overrides: &[&str] = match self.tool {
            Tool::ClaudeCode => &CLAUDE_OVERRIDES,
            Tool::Codex => &CODEX_OVERRIDES,
            Tool::Gemini => &GEMINI_OVERRIDES,
        };
        for name in overrides {
            command.env_remove(name);
        }
        command.env(self.variable(), &self.dir);
    }
    fn config(&self) -> PathBuf {
        self.dir.join("config.toml")
    }
    fn config_owed(&self) -> Option<&'static str> {
        let held = || std::fs::read_to_string(self.config()).ok();
        (self.tool == Tool::Codex).then(|| config_now(held().as_deref(), CODEX_CONFIG)).flatten()
    }
    pub fn ready(&self) -> bool {
        self.dir.is_dir() && self.config_owed().is_none()
    }
    pub fn made(&self) -> Result<(), String> {
        orden_base::paths::made(&self.dir)?;
        match self.config_owed() {
            Some(text) => orden_base::paths::write_atomically(&self.config(), text.as_bytes()),
            None => Ok(()),
        }
    }
}
pub fn under(root: &Path, tool: Tool, name: &str) -> Result<Home, String> {
    Ok(Home { tool, dir: orden_store::ai_accounts::home_dir(root, name)? })
}
pub fn named(app: &AppHandle, tool: Tool, name: Option<&str>) -> Result<Option<Home>, String> {
    name.map(|name| under(&orden_store::ai_accounts::root(app)?, tool, name)).transpose()
}
pub fn of(app: &AppHandle, tool: Tool, name: Option<&str>) -> Result<Option<Home>, String> {
    let home = named(app, tool, name)?;
    if let Some(home) = &home {
        home.made()?;
    }
    Ok(home)
}
pub fn removed(home: &Home) -> Result<(), String> {
    orden_base::paths::unless_missing(orden_base::carry::delete(&home.dir))
        .map_err(|error| format!("could not remove that sign-in: {error}"))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_home_is_the_folder_of_the_name_it_is_given_and_goes_alone() {
        let dir = std::env::temp_dir().join(format!("orden-ai-homes-{}", std::process::id()));
        let _ = orden_base::carry::delete(&dir);
        let home = under(&dir, Tool::ClaudeCode, "1f0c").expect("a home");
        assert_eq!(home.dir(), dir.join("homes").join("1f0c"));
        assert_eq!(home.variable(), "CLAUDE_CONFIG_DIR");
        home.made().expect("made");
        let codex = under(&dir, Tool::Codex, "codex-2").expect("a home");
        std::fs::create_dir_all(codex.dir()).expect("half a home");
        assert!(!codex.ready());
        assert!(!codex.dir().join("config.toml").exists(), "a look writes nothing");
        codex.made().expect("made");
        assert!(codex.ready());
        let config = std::fs::read_to_string(codex.dir().join("config.toml")).expect("config");
        assert_eq!(config, CODEX_CONFIG);
        removed(&codex).expect("removed");
        removed(&codex).expect("removed again");
        assert!(!codex.dir().exists());
        assert!(home.dir().is_dir());
        assert!(under(&dir, Tool::Codex, "../accounts").is_err());
        let _ = orden_base::carry::delete(&dir);
    }
    #[test]
    fn a_codex_home_keeps_its_login_out_of_a_macs_keychain() {
        assert_eq!(config_now(None, CODEX_CONFIG), Some(CODEX_CONFIG));
        let file = "cli_auth_credentials_store = \"file\"\n";
        assert_eq!(config_now(Some(CODEX_CONFIG_BEFORE), file), Some(CODEX_CONFIG));
        assert_eq!(config_now(Some(CODEX_CONFIG_BEFORE), CODEX_CONFIG_BEFORE), None);
        assert_eq!(config_now(Some("model = \"o3\"\n"), file), None);
        #[cfg(target_os = "macos")]
        assert_eq!(CODEX_CONFIG, file);
    }
    #[test]
    fn a_program_is_started_with_its_home_and_no_key_from_the_shell() {
        let home =
            Home { tool: Tool::ClaudeCode, dir: PathBuf::from("homes").join("claude-code-2") };
        let mut command = Command::new("claude");
        command.env("ANTHROPIC_API_KEY", "from-the-shell");
        home.apply(&mut command);
        let envs: Vec<_> = command.get_envs().collect();
        assert!(envs
            .contains(&(std::ffi::OsStr::new("CLAUDE_CONFIG_DIR"), Some(home.dir().as_os_str()))));
        assert!(envs.contains(&(std::ffi::OsStr::new("ANTHROPIC_API_KEY"), None)));
        for name in CLAUDE_OVERRIDES {
            assert!(envs.contains(&(std::ffi::OsStr::new(name), None)), "{name}");
        }
    }
}
