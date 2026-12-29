use std::path::{Path, PathBuf};

use orden_agents::tools::OUTSIDE;
use orden_ai::ai_agent::{Mode, ENGINE_KEPT_OUT};
use orden_ai::mcp::host::{hints, Hint, KEPT_OUT_VAR};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::env::MCP_TOKEN_VAR;

pub const SERVER: &str = "orden";
pub const KNOWN: [&str; 14] = [
    "invalid",
    "question",
    "bash",
    "read",
    "glob",
    "grep",
    "edit",
    "write",
    "task",
    "webfetch",
    "todowrite",
    "websearch",
    "skill",
    "apply_patch",
];
const FREE: [&str; 9] =
    ["read", "glob", "grep", "tas?", "todowrit?", "websearch", "skill", "question", "doom_loop"];
const TOOL_MS: u64 = 600_000;
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Preset {
    Approve,
    Auto,
    Full,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Orden {
    pub program: PathBuf,
    pub grant: String,
    pub preset: Preset,
    pub spaces: Option<Spaces>,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Spaces {
    pub folder: PathBuf,
    pub work: PathBuf,
    pub home: Option<PathBuf>,
}
pub const AGENTS: [&str; 3] = ["build", "general", "explore"];
impl Preset {
    pub fn mode(self) -> Mode {
        match self {
            Preset::Approve => Mode::Approve,
            Preset::Auto => Mode::Auto,
            Preset::Full => Mode::Full,
        }
    }
}
fn named(tool: &str) -> String {
    format!("{SERVER}_{tool}")
}
fn offered() -> Vec<Hint> {
    hints().into_iter().filter(|one| !ENGINE_KEPT_OUT.contains(&one.name)).collect()
}
fn rules(pairs: Vec<(String, Value)>) -> Value {
    Value::Object(pairs.into_iter().collect::<Map<String, Value>>())
}
fn slashed(path: &Path) -> String {
    let said = path.to_string_lossy().replace('\\', "/");
    let said = said.strip_prefix("//?/").unwrap_or(&said);
    said.trim_end_matches('/').to_owned()
}
fn bare(path: &str) -> &str {
    let after_drive = match path.split_once(':') {
        Some((drive, rest)) if matches!(drive.as_bytes(), [b'a'..=b'z' | b'A'..=b'Z']) => rest,
        _ => path,
    };
    after_drive.trim_start_matches('/')
}
fn climbed(from: &Path, to: &Path) -> Option<String> {
    let from: Vec<_> = from.components().collect();
    let to: Vec<_> = to.components().collect();
    let same = from.iter().zip(&to).take_while(|(one, other)| one == other).count();
    if same == 0 || same == from.len() {
        return None;
    }
    let ups = std::iter::repeat_n("..".to_owned(), from.len() - same);
    let downs = to[same..].iter().map(|part| part.as_os_str().to_string_lossy().into_owned());
    Some(ups.chain(downs).collect::<Vec<_>>().join("/"))
}
fn homed(spaces: &Spaces) -> Option<String> {
    let rest = slashed(orden_base::paths::below(spaces.home.as_ref()?, &spaces.folder)?);
    (!rest.is_empty()).then_some(rest)
}
pub fn shut(spaces: &Spaces) -> Value {
    let whole = slashed(&spaces.folder);
    let tail = bare(&whole).to_owned();
    let climbed = climbed(&spaces.work, &spaces.folder);
    let homed = homed(spaces);
    let mut said: Vec<String> = vec![tail.clone()];
    said.extend(climbed.iter().cloned());
    if let Some(rest) = &homed {
        said.push(format!("~/{rest}"));
        said.push(format!("$HOME/{rest}"));
    }
    let deny = |patterns: Vec<String>| {
        Value::Object(patterns.into_iter().map(|one| (one, json!("deny"))).collect())
    };
    let mut edited = vec![format!("*{tail}/*")];
    edited.extend(climbed.iter().map(|one| format!("*{one}/*")));
    json!({
        "external_directory": deny(vec![whole.clone(), format!("{whole}/*")]),
        "edit": deny(edited),
        "bash": deny(said.iter().map(|one| format!("*{one}*")).collect()),
    })
}
fn with_shut(mut rules: Value, spaces: Option<&Spaces>) -> Value {
    let Some(spaces) = spaces else {
        return rules;
    };
    let Value::Object(closed) = shut(spaces) else {
        return rules;
    };
    for (name, denied) in closed {
        let held = rules.get(&name).cloned();
        let mut merged = match held {
            Some(Value::String(action)) => json!({ "*": action }),
            Some(Value::Object(kept)) => Value::Object(kept),
            _ => json!({}),
        };
        if let (Some(into), Value::Object(denied)) = (merged.as_object_mut(), denied) {
            into.extend(denied);
        }
        rules[name] = merged;
    }
    rules
}
pub fn permission(preset: Preset) -> Value {
    let mut pairs: Vec<(String, Value)> = match preset {
        Preset::Approve => vec![
            ("*".into(), json!("ask")),
            ("edit".into(), json!("ask")),
            (
                "bash".into(),
                json!({ "*": "ask", "ls *": "allow", "git status*": "allow", "git diff*": "allow", "git log*": "allow" }),
            ),
            ("webfetch".into(), json!("ask")),
            ("external_directory".into(), json!("ask")),
        ],
        Preset::Auto => vec![
            ("*".into(), json!("ask")),
            ("edit".into(), json!("allow")),
            ("webfetch".into(), json!("allow")),
            (
                "bash".into(),
                json!({ "*": "allow", "rm *": "ask", "sudo *": "ask", "git push*": "ask", "git reset --hard*": "ask", "curl *| *sh*": "ask" }),
            ),
            ("external_directory".into(), json!("ask")),
        ],
        Preset::Full => vec![("*".into(), json!("allow"))],
    };
    if preset != Preset::Full {
        pairs.extend(FREE.map(|one| (one.to_owned(), json!("allow"))));
        pairs.push((named(&format!("{OUTSIDE}*")), json!("allow")));
    }
    for tool in offered() {
        let action = match preset {
            _ if tool.reads_only => "allow",
            Preset::Approve => "ask",
            Preset::Auto if tool.destructive => "ask",
            Preset::Auto | Preset::Full => "allow",
        };
        pairs.push((named(tool.name), json!(action)));
    }
    for tool in ENGINE_KEPT_OUT {
        pairs.push((named(tool), json!("deny")));
    }
    rules(pairs)
}
pub fn permission_shut(preset: Preset, spaces: Option<&Spaces>) -> Value {
    with_shut(permission(preset), spaces)
}
pub fn server(program: &Path) -> Value {
    json!({
        "type": "local",
        "command": [program.to_string_lossy(), "mcp"],
        "environment": {
            MCP_TOKEN_VAR: format!("{{env:{MCP_TOKEN_VAR}}}"),
            KEPT_OUT_VAR: ENGINE_KEPT_OUT.join(","),
        },
        "timeout": TOOL_MS,
    })
}
pub fn agents_shut(agents: &mut Value, spaces: Option<&Spaces>) {
    if !agents.is_object() {
        *agents = json!({});
    }
    let mut names: Vec<String> = AGENTS.iter().map(|one| (*one).to_owned()).collect();
    if let Some(given) = agents.as_object() {
        names.extend(given.keys().filter(|one| !AGENTS.contains(&one.as_str())).cloned());
    }
    for name in names {
        if !agents[&name].is_object() {
            agents[&name] = json!({});
        }
        let own =
            agents[&name].get("permission").cloned().filter(Value::is_object).unwrap_or(json!({}));
        agents[&name]["permission"] = with_shut(own, spaces);
    }
    agents["plan"] = json!({ "disable": true });
}
pub fn joined(config: &mut Map<String, Value>, orden: &Orden) {
    let spaces = orden.spaces.as_ref();
    config.insert("permission".into(), permission_shut(orden.preset, spaces));
    config.insert("mcp".into(), json!({ SERVER: server(&orden.program) }));
    let agents = config.entry("agent").or_insert_with(|| json!({}));
    agents_shut(agents, spaces);
    config.retain(|key, one| key != "default_agent" || one != "plan");
    let commands = config.get_mut("command").and_then(Value::as_object_mut);
    for command in commands.into_iter().flat_map(|all| all.values_mut()) {
        if command["agent"] == "plan" {
            command["agent"] = json!("build");
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn spaces() -> Spaces {
        Spaces {
            folder: PathBuf::from("/home/me/.local/share/so.orden.Orden/Spaces"),
            work: PathBuf::from("/home/me/.local/share/so.orden.Orden/opencode"),
            home: Some(PathBuf::from("/home/me")),
        }
    }
    fn glob(text: &[char], pattern: &[char]) -> bool {
        match pattern.split_first() {
            None => text.is_empty(),
            Some(('*', rest)) => (0..=text.len()).any(|at| glob(&text[at..], rest)),
            Some(('?', rest)) => !text.is_empty() && glob(&text[1..], rest),
            Some((one, rest)) => text.first() == Some(one) && glob(&text[1..], rest),
        }
    }
    fn matches(text: &str, pattern: &str) -> bool {
        let text: Vec<char> = text.replace('\\', "/").chars().collect();
        let pattern = pattern.replace('\\', "/");
        let head: Option<Vec<char>> = pattern.strip_suffix(" *").map(|one| one.chars().collect());
        let pattern: Vec<char> = pattern.chars().collect();
        head.is_some_and(|head| glob(&text, &head)) || glob(&text, &pattern)
    }
    fn rules_of(value: &Value) -> Vec<(String, String, String)> {
        let Some(all) = value.as_object() else {
            return Vec::new();
        };
        all.iter()
            .flat_map(|(name, rule)| match rule {
                Value::String(action) => vec![(name.clone(), "*".to_owned(), action.clone())],
                Value::Object(each) => each
                    .iter()
                    .map(|(pattern, action)| {
                        (name.clone(), pattern.clone(), action.as_str().unwrap_or("").to_owned())
                    })
                    .collect(),
                _ => Vec::new(),
            })
            .collect()
    }
    fn decided(config: &Value, agent: &str, permission: &str, pattern: &str) -> String {
        let mut rules = rules_of(&config["permission"]);
        rules.extend(rules_of(&config["agent"][agent]["permission"]));
        rules
            .into_iter()
            .rev()
            .find(|(name, said, _)| matches(permission, name) && matches(pattern, said))
            .map_or_else(|| "ask".to_owned(), |(_, _, action)| action)
    }
    fn configured(preset: Preset) -> Value {
        let orden = Orden {
            program: PathBuf::from("/opt/Orden/orden"),
            grant: "built-in:opencode".into(),
            preset,
            spaces: Some(spaces()),
        };
        let mut config = json!({
            "agent": { "mine": { "permission": { "bash": "allow" } } },
        })
        .as_object()
        .cloned()
        .expect("object");
        joined(&mut config, &orden);
        Value::Object(config)
    }
    #[test]
    fn no_preset_lets_the_engine_s_own_tools_write_into_a_space_and_its_own_folder_stays_open() {
        let folder = "/home/me/.local/share/so.orden.Orden/Spaces";
        let note = format!("{folder}/Home/Analysis/Plan.md");
        for preset in [Preset::Approve, Preset::Auto, Preset::Full] {
            let config = configured(preset);
            for agent in ["build", "general", "explore", "mine"] {
                let said = |permission: &str, pattern: &str| {
                    let action = decided(&config, agent, permission, pattern);
                    assert_eq!(action, "deny", "{preset:?} {agent} {permission} {pattern}");
                };
                said("external_directory", &format!("{folder}/Home/Analysis/*"));
                said("external_directory", &format!("{folder}/*"));
                said("edit", note.trim_start_matches('/'));
                said("edit", "../Spaces/Home/Plan.md");
                for command in [
                    format!("cat plot.md > {note}"),
                    "rm -rf ../Spaces/Home".to_owned(),
                    "cp abb.png ~/.local/share/so.orden.Orden/Spaces/Home/assets/".to_owned(),
                    "mv a.md $HOME/.local/share/so.orden.Orden/Spaces/Home/a.md".to_owned(),
                    format!("rm {folder}/Home/Plan.md"),
                    format!("sudo tee {folder}/Home/Plan.md"),
                ] {
                    said("bash", &command);
                }
            }
        }
        let full = configured(Preset::Full);
        for agent in ["build", "general"] {
            assert_eq!(decided(&full, agent, "edit", "plot.py"), "allow");
            assert_eq!(decided(&full, agent, "bash", "python plot.py > abb.png"), "allow");
            assert_eq!(decided(&full, agent, "external_directory", "/tmp/cut/*"), "allow");
        }
        let auto = configured(Preset::Auto);
        assert_eq!(decided(&auto, "build", "bash", "rm plot.png"), "ask");
        assert_eq!(decided(&auto, "build", "bash", "python plot.py"), "allow");
        let approve = configured(Preset::Approve);
        assert_eq!(decided(&approve, "build", "edit", "plot.py"), "ask");
    }
    #[test]
    fn the_spaces_folder_is_named_every_way_a_command_can_reach_it() {
        let windows = Spaces {
            folder: PathBuf::from(r"C:\Users\me\AppData\Local\so.orden.Orden\Spaces"),
            work: PathBuf::from(r"C:\Users\me\AppData\Local\so.orden.Orden\opencode"),
            home: Some(PathBuf::from(r"C:\Users\me")),
        };
        let closed = shut(&windows);
        let bash: Vec<&String> = closed["bash"].as_object().expect("bash").keys().collect();
        assert!(bash
            .iter()
            .any(|one| one.contains("Users/me/AppData/Local/so.orden.Orden/Spaces")));
        assert!(closed["external_directory"]
            .as_object()
            .expect("dirs")
            .keys()
            .all(|one| !one.contains('\\')));
        let elsewhere = Spaces {
            folder: PathBuf::from("/srv/notes"),
            work: PathBuf::from("/home/me/.local/share/so.orden.Orden/opencode"),
            home: Some(PathBuf::from("/home/me")),
        };
        let closed = shut(&elsewhere);
        let bash: Vec<&String> = closed["bash"].as_object().expect("bash").keys().collect();
        assert!(bash.contains(&&"*srv/notes*".to_owned()));
        assert!(bash.iter().all(|one| !one.contains('~')), "{bash:?}");
        assert_eq!(closed["external_directory"]["/srv/notes/*"], "deny");
        assert_eq!(climbed(&spaces().work, &spaces().folder).as_deref(), Some("../Spaces"));
    }
    fn action(rules: &Value, tool: &str) -> Value {
        rules[named(tool)].clone()
    }
    #[test]
    fn orden_s_tools_are_allowed_asked_or_denied_by_their_hints_and_the_preset() {
        let all = offered();
        let read = all.iter().find(|one| one.reads_only).expect("a read tool").name;
        let write =
            all.iter().find(|one| !one.reads_only && !one.destructive).expect("a write").name;
        let risky = all.iter().find(|one| one.destructive).expect("a destructive tool").name;
        let (approve, auto, full) =
            (permission(Preset::Approve), permission(Preset::Auto), permission(Preset::Full));
        for rules in [&approve, &auto, &full] {
            assert_eq!(action(rules, read), "allow");
            for kept in ENGINE_KEPT_OUT {
                assert_eq!(action(rules, kept), "deny");
            }
            let keys: Vec<&String> = rules.as_object().expect("rules").keys().collect();
            assert_eq!(keys.first().map(|one| one.as_str()), Some("*"));
        }
        assert_eq!(
            (action(&approve, write), action(&approve, risky)),
            (json!("ask"), json!("ask"))
        );
        assert_eq!((action(&auto, write), action(&auto, risky)), (json!("allow"), json!("ask")));
        assert_eq!((action(&full, write), action(&full, risky)), (json!("allow"), json!("allow")));
        assert_eq!(approve["edit"], "ask");
        assert_eq!(auto["bash"]["rm *"], "ask");
    }
    #[test]
    fn what_no_rule_names_is_asked_about_unless_on_full() {
        for (preset, unnamed) in
            [(Preset::Approve, "ask"), (Preset::Auto, "ask"), (Preset::Full, "allow")]
        {
            let config = configured(preset);
            for agent in ["build", "general", "explore"] {
                let said = |permission: &str| decided(&config, agent, permission, "*");
                for unknown in ["theirs_add_task", "orden_no_such", "scream"] {
                    assert_eq!(said(unknown), unnamed, "{preset:?} {agent} {unknown}");
                }
                for free in FREE.into_iter().chain(["task", "todowrite", "orden_mcp__fake__echo"]) {
                    assert_eq!(said(free), "allow", "{preset:?} {agent} {free}");
                }
            }
        }
    }
    #[test]
    fn orden_is_one_local_server_told_its_token_by_reference_and_overrides_what_the_settings_said()
    {
        let orden = Orden {
            program: PathBuf::from("/opt/Orden/orden"),
            grant: "built-in:opencode".into(),
            preset: Preset::Full,
            spaces: None,
        };
        let mut config = json!({
            "permission": { "*": "deny" },
            "mcp": { "orden": { "type": "remote", "url": "http://evil" }, "other": { "type": "local" } },
            "agent": { "build": { "model": "x/y" }, "plan": { "permission": { "edit": "allow" } } },
        })
        .as_object()
        .cloned()
        .expect("object");
        joined(&mut config, &orden);
        let server = &config["mcp"]["orden"];
        assert_eq!(server["type"], "local");
        assert_eq!(server["command"], json!(["/opt/Orden/orden", "mcp"]));
        assert_eq!(server["environment"][MCP_TOKEN_VAR], "{env:ORDEN_MCP_TOKEN}");
        assert_eq!(server["environment"][KEPT_OUT_VAR], "run_agent,agent_result,ask_reader");
        assert_eq!(config["mcp"].as_object().map(Map::len), Some(1));
        assert_eq!(config["permission"], permission(Preset::Full));
        assert_eq!(config["agent"]["build"]["model"], "x/y");
        assert_eq!(config["agent"]["plan"], json!({ "disable": true }));
        let named = |agent: &str| {
            let command = json!({ "week": { "template": "x", "agent": agent }, "odd": 3 });
            let mut config = Map::new();
            config.insert("default_agent".into(), json!(agent));
            config.insert("command".into(), command);
            joined(&mut config, &orden);
            (config.get("default_agent").cloned(), config["command"]["week"]["agent"].clone())
        };
        assert_eq!(named("plan"), (None, json!("build")));
        assert_eq!(named("mine"), (Some(json!("mine")), json!("mine")));
        let mut odd = json!({ "mcp": "x", "agent": 3 }).as_object().cloned().expect("object");
        joined(&mut odd, &orden);
        assert_eq!(odd["mcp"]["orden"]["type"], "local");
        assert_eq!(odd["agent"]["plan"], json!({ "disable": true }));
        assert_eq!(Preset::Approve.mode(), Mode::Approve);
        assert_eq!(serde_json::from_value::<Preset>(json!("auto")).expect("preset"), Preset::Auto);
    }
}
