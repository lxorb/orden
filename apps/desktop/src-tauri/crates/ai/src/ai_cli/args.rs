use std::collections::BTreeSet;
use std::path::Path;

use serde::Deserialize;
use serde_json::{json, Value};

use super::setup::{Place, Start};
pub use crate::ai_agent::Mode;
use crate::mcp::tools::table;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Tool {
    ClaudeCode,
    Codex,
    #[serde(rename = "gemini-cli")]
    Gemini,
}
impl Tool {
    pub fn command(self) -> &'static str {
        match self {
            Self::ClaudeCode => "claude",
            Self::Codex => "codex",
            Self::Gemini => "gemini",
        }
    }
    pub fn find(self) -> Option<orden_base::program::Program> {
        let outright = match self {
            Self::ClaudeCode => "ORDEN_AI_CLAUDE_CODE",
            Self::Codex => "ORDEN_AI_CODEX",
            Self::Gemini => "ORDEN_AI_GEMINI",
        };
        orden_base::program::find(self.command(), outright)
    }
}
pub const SYSTEM: &str = "You are the assistant inside Orden, a markdown notes app. \
The message starts with the app's instructions for this request; follow them exactly. \
You have no tools: answer in words only.";
const NAMES: &str = "What is in Orden you call notes, notebooks and pictures, never files.";
const REACH: &str = "The rest of this computer is in reach too: files reads any file and shows you pictures. Make the call: \
Orden asks the reader where it must, so never say you cannot reach something before a call was refused.";
pub const MATHS: &str = "Write all maths as TeX between dollars, even a lone symbol: $…$ inline \
and $$…$$ on lines of their own, never bare h_j, x₀ or ≤ in the text. Outside maths, write a \
subscript as H~2~O.";
pub fn session_system(mode: Option<Mode>) -> String {
    mode.map_or_else(|| SYSTEM.to_owned(), |mode| format!("{} {REACH} {MATHS}", own_words(mode)))
}
fn own_words(mode: Mode) -> String {
    let said = match mode {
        Mode::Approve => {
            "You are the reader's agent inside Orden, their notes app and web browser. \
Do what they ask with the Orden tools; the reader approves each change before it is made, so \
a call may wait for them. Name the note or page a claim comes from as a [[wikilink]] or its \
address. Change part of a note with edit_note rather than write_note, since they may be \
typing in it, and put a picture in with add_picture. Reply in the language of the request, in markdown, briefly."
        }
        Mode::Auto => {
            "You are the reader's agent inside Orden, their notes app and web browser. \
Do what they ask with the Orden tools: most changes are made at once and shown to them to keep \
or undo, and a call that sends, deletes or publishes may wait for their approval. Name the \
note or page a claim comes from as a [[wikilink]] or its address. Change part of a note with \
edit_note rather than write_note, since they may be typing in it, and put a picture in with \
add_picture. Reply in the language of the request, briefly, saying what you did."
        }
        Mode::Full => {
            "You are the reader's agent inside Orden, their notes app and web browser. \
Do what they ask with the Orden tools, without asking: every change you make is shown to them \
to keep or undo. Nothing is asked of them or handed back: sign in with what their password \
manager filled, and pay, send, delete or change a setting yourself where the task needs it, \
never browser_takeover. Name the note or page a claim comes from as a [[wikilink]] or its address. \
Change part of a note with edit_note rather than write_note, since they may be typing in it, \
and put a picture in with add_picture. Reply in the language of the request, briefly, saying what you did."
        }
    };
    format!("{said} {NAMES}")
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Effort {
    Off,
    Minimal,
    Low,
    Medium,
    High,
    Xhigh,
    Max,
}
impl Effort {
    pub fn word(self, tool: Tool) -> Result<&'static str, String> {
        Ok(match (self, tool) {
            (Self::Off | Self::Minimal, Tool::ClaudeCode) | (_, Tool::Gemini) => {
                return Err(format!("{} has no such effort", tool.command()))
            }
            (Self::Off, Tool::Codex) => "none",
            (Self::Minimal, Tool::Codex) => "minimal",
            (Self::Low, _) => "low",
            (Self::Medium, _) => "medium",
            (Self::High, _) => "high",
            (Self::Xhigh, _) => "xhigh",
            (Self::Max, _) => "max",
        })
    }
}
pub fn kept_out(without: &[String], only: Option<&[String]>) -> Vec<String> {
    let mut out = without.to_vec();
    if let Some(only) = only {
        let names = table().iter().map(|tool| &tool.name);
        out.extend(names.filter(|name| !only.contains(name) && !without.contains(name)).cloned());
    }
    out
}
pub fn left_of(without: &[String]) -> Vec<String> {
    table()
        .iter()
        .filter(|tool| without.contains(&tool.name))
        .map(|tool| tool.name.clone())
        .collect()
}
pub const SERVER: &str = "orden";
pub const TOKEN_VAR: &str = "ORDEN_MCP_TOKEN";
pub const KEPT_OUT_VAR: &str = crate::mcp::host::KEPT_OUT_VAR;
pub fn with_token(params: &mut Value, token: &str) {
    params["config"][format!("mcp_servers.{SERVER}.env")][TOKEN_VAR] = json!(token);
}
const TOOL_SECONDS: u64 = 600;
const CLAUDE_SEARCH: &str = "WebSearch";
const GEMINI_SEARCH: &str = "google_web_search";
pub const CLAUDE_WHOLE_ENV: (&str, &str) = ("MCP_TOOL_TIMEOUT", "600000");
pub const CLAUDE_SESSION_ENV: [(&str, &str); 2] =
    [("CLAUDE_CODE_DISABLE_CLAUDE_MDS", "1"), CLAUDE_WHOLE_ENV];
#[derive(Clone, Copy, Debug, Default)]
pub struct Shape<'a> {
    pub mode: Option<Mode>,
    pub model: Option<&'a str>,
    pub effort: Option<Effort>,
    pub without: &'a [String],
}
pub fn model_ok(model: &str) -> bool {
    !model.is_empty()
        && model.len() <= 100
        && !model.starts_with('-')
        && model.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b':' | b'[' | b']')
        })
}
pub fn checked_model(model: Option<&str>) -> Result<Option<&str>, String> {
    match model {
        Some(model) if !model_ok(model) => Err(format!("{model:?} is not a model name")),
        other => Ok(other),
    }
}
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Caps(BTreeSet<String>);
impl Caps {
    pub fn from_help(help: &str) -> Self {
        let words = help.split(|one: char| !(one.is_ascii_alphanumeric() || one == '-'));
        let flags = words.filter(|word| word.len() > 2 && word.starts_with("--"));
        let auto = help.contains("\"auto\"").then_some("auto");
        Self(flags.chain(auto).map(str::to_owned).collect())
    }
    pub fn whole(&self) -> bool {
        ["--input-format", "--setting-sources", "--append-system-prompt", "--settings"]
            .iter()
            .all(|one| self.has(one))
    }
    fn has(&self, flag: &str) -> bool {
        self.0.contains(flag)
    }
}
fn with(args: &mut Vec<String>, flag: &str, value: Option<&str>) {
    args.extend(value.into_iter().flat_map(|value| [flag, value]).map(str::to_owned));
}
fn searches(mode: Option<Mode>, without: &[String]) -> bool {
    mode.is_some() && left_of(without).is_empty()
}
fn claude_base(input: bool, partial: bool, own: &str) -> Vec<String> {
    let mut args = claude_stream(input, partial);
    args.extend(["--tools", own, "--strict-mcp-config"].map(str::to_owned).to_vec());
    args
}
fn claude_stream(input: bool, partial: bool) -> Vec<String> {
    let mut args = vec!["-p".to_owned()];
    if input {
        args.extend(["--input-format".to_owned(), "stream-json".to_owned()]);
    }
    args.extend(["--output-format", "stream-json", "--verbose"].map(str::to_owned).to_vec());
    if partial {
        args.push("--include-partial-messages".to_owned());
    }
    args
}
fn present(caps: &Caps, flags: &[&str]) -> Vec<String> {
    flags.iter().filter(|flag| caps.has(flag)).map(|flag| (*flag).to_owned()).collect()
}
pub fn ask(model: Option<&str>, caps: &Caps) -> Result<Vec<String>, String> {
    let model = checked_model(model)?;
    let mut args = claude_base(false, true, "");
    args.extend(["--system-prompt".to_owned(), SYSTEM.to_owned()]);
    args.extend(present(caps, &["--no-session-persistence", "--safe-mode"]));
    let nobody = caps.has("--permission-prompts").then_some("none");
    with(&mut args, "--permission-prompts", nobody);
    with(&mut args, "--model", model);
    Ok(args)
}
pub fn claude_session(shape: Shape, caps: &Caps) -> Result<Vec<String>, String> {
    if !caps.has("--input-format") {
        return Err("out of date".to_owned());
    }
    let model = checked_model(shape.model)?;
    let effort = shape.effort.map(|one| one.word(Tool::ClaudeCode)).transpose()?;
    let own = if searches(shape.mode, shape.without) { CLAUDE_SEARCH } else { "" };
    let mut args = claude_base(true, true, own);
    if shape.mode.is_some() {
        let allowed =
            if own.is_empty() { format!("mcp__{SERVER}") } else { format!("mcp__{SERVER},{own}") };
        with(&mut args, "--allowedTools", Some(&allowed));
    }
    let mode = caps.has("--permission-mode").then_some("dontAsk");
    with(&mut args, "--permission-mode", mode);
    let nobody = caps.has("--permission-prompts").then_some("none");
    with(&mut args, "--permission-prompts", nobody);
    args.extend(["--system-prompt".to_owned(), session_system(shape.mode)]);
    args.extend(present(caps, &["--no-session-persistence", "--restricted"]));
    with(&mut args, "--model", model);
    with(&mut args, "--effort", effort.filter(|_| caps.has("--effort")));
    Ok(args)
}
pub fn claude_whole(
    shape: Shape,
    mode: Mode,
    caps: &Caps,
    (start, place): (&Start, &Place),
    settings: &Path,
) -> Result<Vec<String>, String> {
    let model = checked_model(shape.model)?;
    let effort = shape.effort.map(|one| one.word(Tool::ClaudeCode)).transpose()?;
    let mut args = claude_stream(true, true);
    with(&mut args, "--setting-sources", Some(start.sources()));
    with(&mut args, "--settings", Some(&settings.to_string_lossy()));
    with(&mut args, "--allowedTools", Some(&format!("mcp__{SERVER},{CLAUDE_SEARCH}")));
    with(&mut args, "--disallowedTools", Some("AskUserQuestion"));
    with(&mut args, "--permission-prompt-tool", Some("stdio"));
    let mode_word = start.mode(mode, place).filter(|one| *one != "auto" || caps.has(one));
    with(&mut args, "--permission-mode", mode_word);
    with(&mut args, "--append-system-prompt", Some(&format!("{} {MATHS}", own_words(mode))));
    args.extend(present(caps, &["--no-session-persistence"]));
    with(&mut args, "--model", model);
    with(&mut args, "--effort", effort.filter(|_| caps.has("--effort")));
    Ok(args)
}
pub fn claude_commands(caps: &Caps, start: &Start, settings: &Path) -> Vec<String> {
    let mut args = claude_stream(true, false);
    with(&mut args, "--setting-sources", Some(start.sources()));
    with(&mut args, "--settings", Some(&settings.to_string_lossy()));
    args.extend(present(caps, &["--strict-mcp-config", "--no-session-persistence"]));
    args
}
pub fn claude_listing(caps: &Caps) -> Vec<String> {
    let mut args = claude_base(true, false, "");
    args.extend(["--system-prompt".to_owned(), SYSTEM.to_owned()]);
    args.extend(present(caps, &["--no-session-persistence", "--safe-mode"]));
    args
}
pub fn codex_server() -> Vec<String> {
    let mut args = vec!["app-server".to_owned()];
    for setting in [
        "features.shell_tool=false",
        "features.view_image=false",
        "web_search='disabled'",
        "tools.web_search=false",
        "mcp_servers={}",
        "project_doc_max_bytes=0",
        "history.persistence='none'",
        "sandbox_mode='read-only'",
        "approval_policy='never'",
    ] {
        args.extend(["-c".to_owned(), setting.to_owned()]);
    }
    args
}
pub fn codex_thread(
    mode: Option<Mode>,
    model: Option<&str>,
    without: &[String],
    orden: &Path,
    folder: &Path,
) -> Value {
    let mut config = serde_json::Map::new();
    if mode.is_some() {
        let left = left_of(without);
        let key = |name: &str| format!("mcp_servers.{SERVER}.{name}");
        config.insert(key("command"), json!(orden));
        config.insert(key("args"), json!(["mcp"]));
        config.insert(key("startup_timeout_sec"), json!(30));
        config.insert(key("tool_timeout_sec"), json!(TOOL_SECONDS));
        config.insert(key("default_tools_approval_mode"), json!("approve"));
        if left.is_empty() {
            config.insert("web_search".to_owned(), json!("cached"));
        } else {
            config.insert(key("disabled_tools"), json!(left));
            config.insert(key("env"), json!({ KEPT_OUT_VAR: left.join(",") }));
        }
    }
    let mut params = json!({
        "cwd": folder,
        "sandbox": "read-only",
        "approvalPolicy": "never",
        "ephemeral": true,
        "baseInstructions": session_system(mode),
        "config": config,
    });
    if let Some(model) = model {
        params["model"] = json!(model);
    }
    params
}
pub const GEMINI_SYSTEM_VAR: &str = "GEMINI_SYSTEM_MD";
pub const GEMINI_SETTINGS_VAR: &str = "GEMINI_CLI_SYSTEM_SETTINGS_PATH";
pub const GEMINI_TRUST_VAR: &str = "GEMINI_CLI_TRUST_WORKSPACE";
const GEMINI_BUILTINS: [&str; 14] = [
    "run_shell_command",
    "write_file",
    "replace",
    "read_file",
    "read_many_files",
    "list_directory",
    "glob",
    "search_file_content",
    "grep_search",
    "web_fetch",
    GEMINI_SEARCH,
    "save_memory",
    "write_todos",
    "activate_skill",
];
pub fn gemini_settings(mode: Option<Mode>, without: &[String], orden: &Path) -> Value {
    let mut excluded = GEMINI_BUILTINS.to_vec();
    excluded.retain(|one| *one != GEMINI_SEARCH || !searches(mode, without));
    let mut settings = json!({
        "tools": { "exclude": excluded },
        "skills": { "enabled": false },
        "hooksConfig": { "enabled": false },
        "general": { "disableAutoUpdate": true },
    });
    if mode.is_some() {
        let left = left_of(without);
        let mut server = json!({
            "command": orden,
            "args": ["mcp"],
            "env": {
                TOKEN_VAR: format!("${{{TOKEN_VAR}}}"),
                KEPT_OUT_VAR: left.join(","),
            },
            "timeout": TOOL_SECONDS * 1000,
            "trust": true,
        });
        if !left.is_empty() {
            server["excludeTools"] = json!(left);
        }
        settings["mcpServers"] = json!({ SERVER: server });
    }
    settings
}
pub fn gemini_turn(
    model: Option<&str>,
    resume: Option<&str>,
    caps: &Caps,
) -> Result<Vec<String>, String> {
    if !caps.has("--output-format") {
        return Err("out of date".to_owned());
    }
    let model = checked_model(model)?;
    let mut args: Vec<String> =
        ["--output-format", "stream-json", "--allowed-mcp-server-names", SERVER]
            .map(str::to_owned)
            .to_vec();
    args.extend(present(caps, &["--skip-trust"]));
    with(&mut args, "--model", model);
    if let Some(resume) = resume {
        if !session_ok(resume) {
            return Err(format!("{resume:?} is not a session"));
        }
        args.extend(["--resume".to_owned(), resume.to_owned()]);
    }
    Ok(args)
}
fn session_ok(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && !id.starts_with('-')
        && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}
pub fn status(tool: Tool) -> &'static [&'static str] {
    match tool {
        Tool::ClaudeCode => &["auth", "status", "--json"],
        Tool::Codex => &["login", "status"],
        Tool::Gemini => &["--version"],
    }
}
pub fn logout(tool: Tool) -> &'static [&'static str] {
    match tool {
        Tool::ClaudeCode => &["auth", "logout"],
        Tool::Codex => &["logout"],
        Tool::Gemini => &[],
    }
}
pub const HELP: [&str; 1] = ["--help"];
#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    const CLAUDE_HELP: &str = "  --safe-mode   Start with all customizations disabled\n  \
        --no-session-persistence  Disable session persistence\n  \
        --permission-prompts <target>  Who answers\n  --input-format <format>\n  \
        --effort <level>\n  --restricted\n  --permission-mode <mode>";
    fn value_of<'a>(args: &'a [String], flag: &str) -> Option<&'a str> {
        let at = args.iter().position(|one| one == flag)?;
        args.get(at + 1).map(String::as_str)
    }
    #[test]
    fn every_session_says_notes_change_through_orden_and_pictures_through_add_picture() {
        for mode in [Mode::Approve, Mode::Auto, Mode::Full] {
            let said = session_system(Some(mode));
            assert!(said.contains(REACH), "{mode:?}");
            assert!(!said.contains('\u{2014}'), "{mode:?}");
            assert!(said.contains("edit_note") && said.contains("add_picture"), "{mode:?}");
        }
    }
    #[test]
    fn every_session_asks_for_maths_between_dollars_and_a_one_shot_ask_does_not() {
        for mode in [Mode::Approve, Mode::Auto, Mode::Full] {
            assert!(session_system(Some(mode)).ends_with(MATHS), "{mode:?}");
        }
        assert!(MATHS.contains("$…$ inline and $$…$$ on lines of their own"));
        assert_eq!(session_system(None), SYSTEM);
    }
    #[test]
    fn claude_runs_with_no_tools_no_servers_and_orden_s_prompt() {
        let args = ask(None, &Caps::default()).expect("args");
        assert_eq!(value_of(&args, "--tools"), Some(""));
        assert!(args.contains(&"--strict-mcp-config".to_owned()));
        assert!(args.contains(&"-p".to_owned()));
        assert!(!args.iter().any(|one| one == "--mcp-config"));
        assert!(!args.iter().any(|one| one.contains("skip-permissions")));
        assert_eq!(value_of(&args, "--system-prompt"), Some(SYSTEM));
    }
    #[test]
    fn every_fixed_argument_survives_cmd() {
        let caps = Caps::from_help(CLAUDE_HELP);
        let mut all = ask(None, &caps).expect("args");
        all.extend(codex_server());
        all.extend(claude_listing(&caps));
        for mode in [None, Some(Mode::Approve), Some(Mode::Auto), Some(Mode::Full)] {
            let shape =
                Shape { mode, model: Some("opus[1m]"), effort: Some(Effort::Xhigh), without: &[] };
            all.extend(claude_session(shape, &caps).expect("session"));
            let start = Start {
                folder: "/n".into(),
                theirs: true,
                says_trust: false,
                open: Vec::new(),
                kept: Vec::new(),
            };
            let (place, file) = (Place::of(Path::new("/none"), None), Path::new("/s.json"));
            all.extend(claude_commands(&caps, &start, file));
            if let Some(mode) = mode {
                let whole = claude_whole(shape, mode, &caps, (&start, &place), file);
                all.extend(whole.expect("whole"));
            }
        }
        for arg in all {
            assert!(!arg.contains(['"', '%', '\n', '\r', '^', '&', '|', '<', '>']), "{arg}");
        }
    }
    #[test]
    fn optional_flags_only_where_the_help_names_them() {
        let bare = ask(None, &Caps::default()).expect("args");
        assert!(!bare.contains(&"--safe-mode".to_owned()));
        let caps = Caps::from_help(CLAUDE_HELP);
        let full = ask(None, &caps).expect("args");
        assert!(full.contains(&"--safe-mode".to_owned()));
        assert!(full.contains(&"--no-session-persistence".to_owned()));
        assert_eq!(value_of(&full, "--permission-prompts"), Some("none"));
    }
    #[test]
    fn a_session_is_lent_orden_alone_and_every_tool_of_it_in_every_mode() {
        let caps = Caps::from_help(CLAUDE_HELP);
        let shape = |mode| Shape { mode: Some(mode), ..Shape::default() };
        for mode in [Mode::Approve, Mode::Auto, Mode::Full] {
            let all = claude_session(shape(mode), &caps).expect("all");
            assert!(!all.contains(&"--safe-mode".to_owned()));
            assert!(all.contains(&"--restricted".to_owned()));
            assert_eq!(value_of(&all, "--input-format"), Some("stream-json"));
            assert_eq!(value_of(&all, "--allowedTools"), Some("mcp__orden,WebSearch"));
            assert_eq!(value_of(&all, "--permission-mode"), Some("dontAsk"));
            assert_eq!(value_of(&all, "--tools"), Some("WebSearch"));
            assert!(all.contains(&"--strict-mcp-config".to_owned()));
            assert!(!all.iter().any(|one| one.contains("skip-permissions")));
            assert!(!all.iter().any(|one| one == "bypassPermissions"));
        }
        let words = claude_session(Shape::default(), &caps).expect("words");
        assert!(!words.contains(&"--allowedTools".to_owned()));
    }
    #[test]
    fn every_program_searches_the_web_in_a_chat_with_all_its_tools_and_in_no_other() {
        let caps = Caps::from_help(CLAUDE_HELP);
        let orden = Path::new("orden");
        let searched = |mode, without: &[String]| {
            let shape = Shape { mode, without, ..Shape::default() };
            let claude = claude_session(shape, &caps).expect("args");
            let codex = codex_thread(mode, None, without, orden, Path::new("ai"));
            let gemini = gemini_settings(mode, without, orden)["tools"]["exclude"].clone();
            [
                value_of(&claude, "--tools") == Some("WebSearch"),
                codex["config"]["web_search"] == "cached",
                !gemini.as_array().expect("excluded").contains(&json!("google_web_search")),
            ]
        };
        assert_eq!(searched(Some(Mode::Approve), &[]), [true; 3]);
        assert_eq!(searched(Some(Mode::Auto), &["edit_note".to_owned()]), [false; 3]);
        assert_eq!(searched(None, &[]), [false; 3]);
    }
    #[test]
    fn a_thread_s_tools_left_out_are_never_shown() {
        let caps = Caps::from_help(CLAUDE_HELP);
        let without = ["browser_navigate".to_owned(), "write_note".to_owned()];
        let auto = Shape { mode: Some(Mode::Auto), without: &without, ..Shape::default() };
        let args = claude_session(auto, &caps).expect("auto");
        assert_eq!(value_of(&args, "--allowedTools"), Some("mcp__orden"));
        let orden = PathBuf::from("orden");
        let folder = PathBuf::from("ai");
        let thread = codex_thread(Some(Mode::Auto), None, &without, &orden, &folder);
        assert_eq!(thread["config"]["mcp_servers.orden.disabled_tools"], json!(without));
        let unknown = ["no_such_tool".to_owned()];
        assert!(left_of(&unknown).is_empty());
    }
    #[test]
    fn a_session_takes_its_model_and_effort_as_values() {
        let caps = Caps::from_help(CLAUDE_HELP);
        let shape = Shape {
            mode: Some(Mode::Approve),
            model: Some("sonnet[1m]"),
            effort: Some(Effort::Max),
            without: &[],
        };
        let args = claude_session(shape, &caps).expect("args");
        assert_eq!(value_of(&args, "--model"), Some("sonnet[1m]"));
        assert_eq!(value_of(&args, "--effort"), Some("max"));
        let off = Shape { effort: Some(Effort::Off), ..shape };
        assert!(claude_session(off, &caps).is_err());
        let older = Caps::from_help("--input-format");
        let args = claude_session(shape, &older).expect("args");
        assert!(!args.contains(&"--effort".to_owned()));
        assert!(claude_session(shape, &Caps::default()).is_err());
    }
    #[test]
    fn codex_serves_read_only_asking_nobody_with_its_tools_off() {
        let args = codex_server();
        assert_eq!(args[0], "app-server");
        for setting in [
            "features.shell_tool=false",
            "features.view_image=false",
            "mcp_servers={}",
            "sandbox_mode='read-only'",
            "approval_policy='never'",
            "project_doc_max_bytes=0",
            "history.persistence='none'",
        ] {
            assert!(args.contains(&setting.to_owned()), "{setting}");
        }
    }
    #[test]
    fn the_bridge_says_nothing_codex_keeps_in_its_log() {
        let bridge = Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join("mcp");
        let mut read = 0;
        for file in std::fs::read_dir(&bridge).expect("the bridge").flatten() {
            let path = file.path();
            if path.extension().is_none_or(|one| one != "rs") {
                continue;
            }
            let source = std::fs::read_to_string(&path).expect("a source");
            for said in ["eprint", "io::stderr", "notifications/message"] {
                assert!(!source.contains(said), "{} has {said}", path.display());
            }
            read += 1;
        }
        assert!(read > 5);
    }
    #[test]
    fn a_codex_thread_adds_orden_alone_with_the_tools_its_chat_keeps() {
        let orden = PathBuf::from("orden.exe");
        let folder = PathBuf::from("ai");
        let without = ["edit_note".to_owned()];
        let kept = codex_thread(Some(Mode::Auto), Some("gpt-5.1-codex"), &without, &orden, &folder);
        assert_eq!(kept["ephemeral"], true);
        assert_eq!(kept["model"], "gpt-5.1-codex");
        let config = &kept["config"];
        assert_eq!(config["mcp_servers.orden.args"], json!(["mcp"]));
        assert_eq!(config["mcp_servers.orden.default_tools_approval_mode"], "approve");
        assert!(config.get("mcp_servers.orden.env_vars").is_none());
        assert_eq!(config["mcp_servers.orden.disabled_tools"], json!(without));
        assert!(config
            .as_object()
            .expect("config")
            .keys()
            .all(|key| key.starts_with("mcp_servers.orden.")));
        let agent = codex_thread(Some(Mode::Full), None, &[], &orden, &folder);
        assert!(agent["config"]["mcp_servers.orden.disabled_tools"].is_null());
        let approve = codex_thread(Some(Mode::Approve), None, &[], &orden, &folder);
        assert!(approve["config"]["mcp_servers.orden.disabled_tools"].is_null());
        assert_eq!(approve["approvalPolicy"], "never");
        assert_eq!(agent["approvalPolicy"], "never");
        let auto = codex_thread(Some(Mode::Auto), None, &[], &orden, &folder);
        assert_eq!(auto["approvalPolicy"], "never");
        assert_eq!(auto["sandbox"], "read-only");
        assert!(auto["config"]["mcp_servers.orden.disabled_tools"].is_null());
        assert!(agent.get("model").is_none());
        let words = codex_thread(None, None, &[], &orden, &folder);
        assert_eq!(words["config"], json!({}));
        let mut helped = codex_thread(Some(Mode::Full), None, &[], &orden, &folder);
        with_token(&mut helped, "tok1");
        assert_eq!(helped["config"]["mcp_servers.orden.env"], json!({ TOKEN_VAR: "tok1" }));
    }
    #[test]
    fn a_model_is_a_value_and_never_a_flag() {
        for good in ["opus", "claude-opus-4-5", "sonnet[1m]", "gpt-5.1-codex", "o3:high"] {
            assert!(model_ok(good), "{good} was refused");
        }
        for bad in [
            "",
            "--dangerously-skip-permissions",
            "-p",
            "opus sonnet",
            "a\"b",
            "x%PATH%",
            &"m".repeat(101),
        ] {
            assert!(!model_ok(bad), "{bad:?} was taken");
            assert!(ask(Some(bad), &Caps::default()).is_err());
            let shape = Shape { model: Some(bad), ..Shape::default() };
            assert!(claude_session(shape, &Caps::from_help(CLAUDE_HELP)).is_err());
        }
    }
    #[test]
    fn the_status_and_effort_words_are_each_program_s_own() {
        assert_eq!(status(Tool::ClaudeCode), ["auth", "status", "--json"]);
        assert_eq!(status(Tool::Codex), ["login", "status"]);
        assert_eq!(status(Tool::Gemini), ["--version"]);
        assert!(logout(Tool::Gemini).is_empty());
        for effort in [Effort::Off, Effort::Low, Effort::Max] {
            assert!(effort.word(Tool::Gemini).is_err());
        }
        assert_eq!(Effort::Off.word(Tool::Codex), Ok("none"));
        assert_eq!(Effort::Xhigh.word(Tool::ClaudeCode), Ok("xhigh"));
        assert!(Effort::Minimal.word(Tool::ClaudeCode).is_err());
        let parsed: Effort = serde_json::from_str("\"xhigh\"").expect("effort");
        assert_eq!(parsed, Effort::Xhigh);
        assert!(serde_json::from_str::<Effort>("\"--max\"").is_err());
        assert!(serde_json::from_str::<Mode>("\"yolo\"").is_err());
    }
    #[test]
    fn a_gemini_turn_streams_with_orden_alone_and_resumes_its_session() {
        let caps = Caps::from_help("--output-format --skip-trust --resume --model");
        let args = gemini_turn(Some("flash"), Some("5a7c-91"), &caps).expect("args");
        let line = args.join(" ");
        assert!(line.contains("--output-format stream-json"), "{line}");
        assert!(line.contains("--allowed-mcp-server-names orden"), "{line}");
        assert!(line.contains("--model flash"), "{line}");
        assert!(line.contains("--resume 5a7c-91"), "{line}");
        assert!(line.contains("--skip-trust"), "{line}");
        assert!(!line.contains("yolo"), "{line}");
        let older = Caps::from_help("--output-format");
        let first = gemini_turn(None, None, &older).expect("args");
        assert!(!first.iter().any(|one| one == "--skip-trust" || one == "--resume"));
        assert!(gemini_turn(None, None, &Caps::default()).is_err());
        assert!(gemini_turn(Some("--yolo"), None, &caps).is_err());
        assert!(gemini_turn(None, Some("--yolo"), &caps).is_err());
        assert!(gemini_turn(None, Some("a b"), &caps).is_err());
    }
    #[test]
    fn gemini_s_settings_lend_orden_by_name_with_the_tools_its_chat_keeps_and_no_token() {
        let program = PathBuf::from("orden.exe");
        let kept = gemini_settings(Some(Mode::Auto), &["edit_note".to_owned()], &program);
        let orden = &kept["mcpServers"]["orden"];
        assert_eq!(orden["args"], json!(["mcp"]));
        assert_eq!(orden["trust"], true);
        assert_eq!(orden["env"][TOKEN_VAR], "${ORDEN_MCP_TOKEN}");
        assert_eq!(orden["env"].as_object().map(serde_json::Map::len), Some(2));
        assert_eq!(orden["excludeTools"], json!(["edit_note"]));
        assert_eq!(kept["mcpServers"].as_object().expect("servers").len(), 1);
        let excluded = kept["tools"]["exclude"].as_array().expect("excluded");
        assert!(excluded.contains(&json!("run_shell_command")));
        assert!(excluded.contains(&json!("write_file")));
        let full = gemini_settings(Some(Mode::Full), &[], &program);
        assert!(full["mcpServers"]["orden"]["excludeTools"].is_null());
        let words = gemini_settings(None, &[], &program);
        assert!(words.get("mcpServers").is_none());
        assert!(!words.to_string().contains("orden.exe"));
    }
    #[test]
    fn a_thread_that_names_its_only_tools_is_given_no_other() {
        let only = ["read_note".to_owned(), "edit_note".to_owned(), "update_task".to_owned()];
        let without = ["update_task".to_owned()];
        let left = left_of(&kept_out(&without, Some(&only)));
        assert_eq!(left.len(), table().len() - 2);
        assert!(!left.contains(&only[0]) && !left.contains(&only[1]));
        for kept in [
            "explorer_tabs",
            "run_command",
            "run_terminal",
            "read_terminal",
            "get_context",
            "run_agent",
        ] {
            assert!(
                left.iter().any(|one| one == kept) || table().iter().all(|row| row.name != kept),
                "{kept}"
            );
        }
        assert_eq!(left_of(&kept_out(&[], Some(&[]))).len(), table().len());
        assert_eq!(kept_out(&without, None), without);
        let orden = PathBuf::from("orden");
        let folder = PathBuf::from("ai");
        let narrowed = kept_out(&[], Some(&only));
        let mut thread = codex_thread(Some(Mode::Auto), None, &narrowed, &orden, &folder);
        with_token(&mut thread, "tok1");
        let env = &thread["config"]["mcp_servers.orden.env"];
        assert_eq!(env[TOKEN_VAR], "tok1");
        assert_eq!(env[KEPT_OUT_VAR], left_of(&narrowed).join(","));
        let gemini = gemini_settings(Some(Mode::Auto), &narrowed, &orden);
        let env = &gemini["mcpServers"]["orden"]["env"];
        assert_eq!(env[KEPT_OUT_VAR], left_of(&narrowed).join(","));
    }
}
