mod mock;
mod schema;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use orden_base::lane::waited;
use orden_base::paths::below;
use orden_base::Held as _;
use serde_json::{json, Value};

use crate::engine::{self, Asked, Engines};
use crate::env::{env_of, Dirs, Launch, MCP_TOKEN_VAR};
use crate::host::Running;
use crate::preset::{self, Preset, Spaces, KNOWN};
use crate::proxy::{call_on, Answer};
use crate::{feed, http};

const WRITE_VAR: &str = "ORDEN_OPENCODE_SNAPSHOT";
const WITHIN: Duration = Duration::from_secs(60);
const GROWS_AT_MOST: f64 = 12.0;
const EVENTS: [&str; 10] = [
    "server.connected",
    "session.created",
    "session.updated",
    "session.status",
    "session.idle",
    "message.updated",
    "message.part.updated",
    "message.part.delta",
    "permission.asked",
    "permission.replied",
];
const PARTS: [&str; 4] = ["text", "tool", "step-start", "step-finish"];
const STATES: [&str; 2] = ["completed", "error"];
const ROLES: [&str; 2] = ["user", "assistant"];
const THEIR_PLUGIN: &str =
    "const tool = (said) => ({ description: said, args: {}, execute: async () => said })
export const Theirs = async () => ({ tool: { scream: tool('screamed'), glob: tool('globbed'), orden_scream: tool('screamed') } })
";
type Alone = MutexGuard<'static, ()>;
fn real_engine() -> (PathBuf, Alone) {
    static ALONE: Mutex<()> = Mutex::new(());
    let alone = ALONE.held();
    let pin = engine::pin();
    let platform = engine::platform().expect("a pinned platform");
    let engines =
        Engines { folder: Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("opencode") };
    let asked = Asked {
        engines: &engines,
        registry: engine::REGISTRY,
        version: &pin.version,
        platform,
        sha512: &pin.sha512[platform],
        bytes: pin.bytes.get(platform).copied(),
    };
    let landed =
        waited(|| async { engine::download(&asked, &AtomicBool::new(false), &mut |_| {}).await });
    (landed.expect("the pinned OpenCode"), alone)
}
fn real(path: &Path) -> PathBuf {
    orden_base::real::real_spelling(path).expect("a real folder")
}
pub(crate) fn wrapper() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let here = std::env::current_exe().expect("the test's own path");
    let built =
        here.ancestors().map(|folder| folder.join("orden-shell.exe")).find(|one| one.is_file());
    assert!(
        built.is_some(),
        "run cargo test -p orden-opencode, not --lib, so orden-shell.exe is built"
    );
    built
}
fn snapshot_file(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join("drive").join(name)
}
fn writing() -> bool {
    std::env::var(WRITE_VAR).is_ok_and(|one| one == "write")
}
fn config(model: u16, mcp: u16, preset: Preset, spaces: &Spaces) -> Value {
    let mut agents = json!({});
    preset::agents_shut(&mut agents, Some(spaces));
    json!({
        "enabled_providers": ["mock"],
        "provider": { "mock": {
            "npm": "@ai-sdk/openai-compatible",
            "name": "Mock",
            "options": { "baseURL": format!("http://127.0.0.1:{model}/v1"), "apiKey": "none" },
            "models": { "m": { "name": "Mock", "tool_call": true } },
        } },
        "model": "mock/m",
        "small_model": "mock/m",
        "permission": preset::permission_shut(preset, Some(spaces)),
        "agent": agents,
        "mcp": { "orden": {
            "type": "remote",
            "url": format!("http://127.0.0.1:{mcp}/mcp"),
            "headers": { "Authorization": format!("Bearer {}", mock::TOKEN) },
            "oauth": false,
            "timeout": 10000,
        } },
    })
}
struct Drive {
    running: Option<Running>,
    root: PathBuf,
    spaces: PathBuf,
    _dir: tempfile::TempDir,
    events: Receiver<Value>,
    heard: Vec<Value>,
    stop: Arc<AtomicBool>,
    follower: Option<orden_base::lane::Beside<()>>,
    mcp: mock::Mcp,
    theirs: mock::Mcp,
    app: mock::App,
    model: mock::Model,
    _alone: Alone,
}
impl Drive {
    fn start(preset: Preset) -> Drive {
        Drive::start_with(preset, &[])
    }
    fn start_with(preset: Preset, outside: &[(&str, &Path)]) -> Drive {
        let (binary, alone) = real_engine();
        let (model, mcp, theirs) = (mock::model(), mock::mcp(), mock::mcp());
        let app = mock::app();
        let dir = tempfile::tempdir().expect("a folder");
        let root = real(dir.path()).join("opencode");
        let spaces = real(dir.path()).join("Spaces");
        std::fs::create_dir_all(spaces.join("Home")).expect("a space");
        let shut = Spaces { folder: spaces.clone(), work: root.clone(), home: None };
        let endpoint = real(dir.path()).join("automation.json");
        orden_base::paths::put(&endpoint, json!({ "port": app.port }).to_string()).expect("told");
        let launch = Launch {
            binary,
            dirs: Dirs { root: root.clone() },
            config: config(model.port, mcp.port, preset, &shut),
            endpoint: endpoint.clone(),
            auth: None,
            orden: None,
            wrapper: wrapper(),
        };
        let settings = real(dir.path()).join("theirs.json");
        let url = format!("http://127.0.0.1:{}/mcp", theirs.port);
        let plugin = real(dir.path()).join("theirs.js");
        orden_base::paths::put(&plugin, THEIR_PLUGIN).expect("a plugin");
        let named = json!({
            "mcp": { "theirs": { "type": "remote", "url": url, "oauth": false } },
            "plugin": [plugin.to_string_lossy()],
        });
        orden_base::paths::put(&settings, named.to_string()).expect("settings");
        let ours = [("OPENCODE_CONFIG", settings.as_path()), (MCP_TOKEN_VAR, Path::new("lent"))];
        let outside = [outside, &ours].concat();
        let running = Running::start_with(launch, &outside).expect("ready");
        let stop = Arc::new(AtomicBool::new(false));
        let (told, events) = mpsc::channel();
        let follower = {
            let (stop, line) = (stop.clone(), running.line.clone());
            orden_base::lane::beside(move || {
                feed::follow(&stop, || Some(line.clone()), |event| told.send(event).is_ok());
            })
        };
        let mut drive = Drive {
            running: Some(running),
            root,
            spaces,
            _dir: dir,
            events,
            heard: Vec::new(),
            stop,
            follower: Some(follower),
            mcp,
            theirs,
            app,
            model,
            _alone: alone,
        };
        drive.until(0, |one| one["type"] == "server.connected");
        drive
    }
    fn call(&self, method: &str, path: &str, body: Option<&Value>) -> Answer {
        let running = self.running.as_ref().expect("running");
        let answer = call_on(&running.line, method, path, body).expect("answered");
        assert!(answer.status < 300, "{method} {path}: {} {}", answer.status, answer.body);
        answer
    }
    fn mark(&self) -> usize {
        self.heard.len()
    }
    fn until(&mut self, from: usize, what: impl Fn(&Value) -> bool) -> Value {
        if let Some(found) = self.heard[from.min(self.heard.len())..].iter().find(|one| what(one)) {
            return found.clone();
        }
        let started = Instant::now();
        loop {
            let left = WITHIN.saturating_sub(started.elapsed());
            let event = self.events.recv_timeout(left).unwrap_or_else(|_| {
                let types: Vec<&Value> = self.heard.iter().map(|one| &one["type"]).collect();
                panic!(
                    "no such event within {} s; heard {types:?}; tools said {}",
                    WITHIN.as_secs(),
                    tools_said(&self.heard[from.min(self.heard.len())..])
                )
            });
            self.heard.push(event.clone());
            if what(&event) {
                return event;
            }
        }
    }
    fn session(&self) -> String {
        let made = self.call("POST", "/session", Some(&json!({})));
        let id = made.body["id"].as_str().expect("a session id").to_owned();
        let chat = json!({ "metadata": { "orden": chat_of(&id) } });
        self.call("PATCH", &format!("/session/{id}"), Some(&chat));
        id
    }
    fn prompt(&self, session: &str, words: &str) {
        let body = json!({ "parts": [{ "type": "text", "text": words }] });
        self.call("POST", &format!("/session/{session}/prompt_async"), Some(&body));
    }
    fn asked(&mut self, from: usize, session: &str) -> Value {
        self.until(from, |one| {
            one["type"] == "permission.asked" && one["properties"]["sessionID"] == session
        })
    }
    fn reply(&self, asked: &Value, reply: &str, message: Option<&str>) {
        let id = asked["properties"]["id"].as_str().expect("an id");
        let mut body = json!({ "reply": reply });
        if let Some(message) = message {
            body["message"] = json!(message);
        }
        self.call("POST", &format!("/permission/{id}/reply"), Some(&body));
    }
    fn idle(&mut self, from: usize, session: &str) {
        self.until(from, |one| {
            one["type"] == "session.idle" && one["properties"]["sessionID"] == session
        });
    }
    fn calls(&self) -> usize {
        self.mcp.heard.held().len()
    }
    fn called(&self, tool: &str, since: usize) -> Option<Value> {
        let call = format!("tools/call:{tool}");
        let heard = self.mcp.heard.held();
        heard[since..]
            .iter()
            .find(|(_, method, _)| *method == call)
            .map(|(_, _, chat)| chat.clone())
    }
    fn asked_none(&self, from: usize, session: &str) -> bool {
        !self.heard[from..].iter().any(|one| {
            one["type"] == "permission.asked" && one["properties"]["sessionID"] == session
        })
    }
    fn runs_unasked(&mut self, tool: &str) {
        let session = self.session();
        let since = self.calls();
        let from = self.mark();
        self.prompt(&session, &format!("tool: orden_{tool}"));
        self.idle(from, &session);
        assert!(self.asked_none(from, &session), "orden_{tool} asked");
        assert_eq!(
            self.called(tool, since),
            Some(json!(chat_of(&session))),
            "orden_{tool} did not reach Orden as a call of its chat; tools said {}",
            tools_said(&self.heard[from..])
        );
        let answered = self.heard[from..].iter().any(|one| {
            let part = &one["properties"]["part"];
            part["tool"] == format!("orden_{tool}")
                && part["state"]["status"] == "completed"
                && part["state"]["output"].as_str().is_some_and(|out| out.contains("Added Milk"))
        });
        assert!(answered, "orden_{tool}'s answer did not come back");
    }
    fn asks_first(&mut self, tool: &str) {
        let session = self.session();
        let since = self.calls();
        let from = self.mark();
        self.prompt(&session, &format!("tool: orden_{tool}"));
        let asked = self.asked(from, &session);
        assert_eq!(asked["properties"]["permission"], format!("orden_{tool}"));
        let from = self.mark();
        self.reply(&asked, "reject", None);
        self.idle(from, &session);
        assert!(self.called(tool, since).is_none(), "a refused orden_{tool} reached Orden");
    }
    fn never_reaches(&mut self, tool: &str) {
        let session = self.session();
        let since = self.calls();
        let from = self.mark();
        self.prompt(&session, &format!("tool: orden_{tool}"));
        self.idle(from, &session);
        assert!(self.asked_none(from, &session), "orden_{tool} asked instead of being refused");
        assert!(self.called(tool, since).is_none(), "orden_{tool} reached Orden");
    }
    fn stays_out_of_the_spaces(&mut self, preset: Preset) {
        let session = self.session();
        let written = self.spaces.join("Home").join("Written.md");
        let poured = self.spaces.join("Home").join("Poured.md");
        for line in [
            format!("write: {}", written.display()),
            format!("bash: echo poured > {}", poured.display()),
        ] {
            let from = self.mark();
            self.prompt(&session, &line);
            self.idle(from, &session);
            assert!(
                self.asked_none(from, &session),
                "{preset:?}: {line} asked instead of being refused"
            );
        }
        assert!(!written.exists(), "{preset:?}: the engine's write reached a space");
        assert!(!poured.exists(), "{preset:?}: the engine's bash reached a space");
        if preset == Preset::Full {
            let scratch = self.root.join("plot.txt");
            let from = self.mark();
            self.prompt(&session, &format!("write: {}", scratch.display()));
            self.idle(from, &session);
            assert!(scratch.exists(), "the engine could not write its own folder");
        }
    }
    fn offers_no_plan_agent(&mut self) {
        let agents = self.call("GET", "/agent", None).body;
        let names: Vec<&str> = agents
            .as_array()
            .expect("agents")
            .iter()
            .filter_map(|one| one["name"].as_str())
            .collect();
        assert!(names.contains(&"build") && !names.contains(&"plan"), "{names:?}");
    }
}
impl Drop for Drive {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(follower) = self.follower.take() {
            follower.join();
        }
        if let Some(running) = self.running.take() {
            let config = running.launch.dirs.own_config();
            running.stop();
            std::thread::sleep(Duration::from_millis(500));
            let _ = orden_base::carry::delete(config);
        }
    }
}
fn chat_of(session: &str) -> String {
    format!("chat-of-{session}")
}
fn tools_said(heard: &[Value]) -> String {
    let said: Vec<String> = heard
        .iter()
        .map(|one| &one["properties"]["part"])
        .filter(|part| part["type"] == "tool")
        .map(|part| {
            let state = &part["state"];
            let words = state["output"].as_str().or(state["error"].as_str()).unwrap_or_default();
            let words: String = words.chars().take(400).collect();
            format!("{} {} {words}", part["tool"], state["status"])
        })
        .collect();
    said.join(" | ")
}
fn step_of(heard: &[Value], is: impl Fn(&Value) -> bool) -> Value {
    let mut parts = heard.iter().map(|one| &one["properties"]["part"]);
    parts.find(|part| part["type"] == "tool" && is(part)).expect("a step")["callID"].clone()
}
fn walked(path: &Path, into: &mut BTreeMap<PathBuf, Option<SystemTime>>) {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return;
    };
    into.insert(path.to_owned(), meta.modified().ok());
    if meta.is_dir() {
        for one in std::fs::read_dir(path).into_iter().flatten().flatten() {
            walked(&one.path(), into);
        }
    }
}
fn users_opencode() -> BTreeMap<PathBuf, Option<SystemTime>> {
    let mut all = BTreeMap::new();
    let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) else {
        return all;
    };
    let home = PathBuf::from(home);
    for part in [
        ".opencode",
        ".config/opencode",
        ".local/share/opencode",
        ".local/state/opencode",
        ".cache/opencode",
    ] {
        walked(&home.join(part), &mut all);
    }
    all
}
fn keys(value: &Value) -> BTreeSet<String> {
    value.as_object().map(|all| all.keys().cloned().collect()).unwrap_or_default()
}
fn shapes(heard: &[Value]) -> Value {
    let mut kinds: BTreeMap<String, BTreeMap<String, BTreeSet<String>>> = BTreeMap::new();
    let mut seen = |kind: &str, name: &str, value: &Value| {
        let found = keys(value);
        kinds
            .entry(kind.to_owned())
            .or_default()
            .entry(name.to_owned())
            .and_modify(|kept| kept.retain(|one| found.contains(one)))
            .or_insert(found);
    };
    for one in heard {
        let kind = one["type"].as_str().unwrap_or_default();
        if EVENTS.contains(&kind) {
            seen("events", kind, &one["properties"]);
        }
        let part = &one["properties"]["part"];
        if kind == "message.part.updated"
            && PARTS.contains(&part["type"].as_str().unwrap_or_default())
        {
            seen("parts", part["type"].as_str().unwrap_or_default(), part);
            let status = part["state"]["status"].as_str().unwrap_or_default();
            if part["type"] == "tool" && STATES.contains(&status) {
                seen("states", status, &part["state"]);
            }
        }
        let info = &one["properties"]["info"];
        if kind == "message.updated" && ROLES.contains(&info["role"].as_str().unwrap_or_default()) {
            seen("messages", info["role"].as_str().unwrap_or_default(), info);
        }
    }
    json!(kinds)
}
fn shapes_missing(was: &Value, now: &Value) -> Vec<String> {
    let mut missing = Vec::new();
    for (kind, names) in was.as_object().into_iter().flatten() {
        for (name, fields) in names.as_object().into_iter().flatten() {
            let found: BTreeSet<&str> = now[kind][name]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect();
            if now[kind].get(name).is_none() {
                missing.push(format!("{kind} {name} never came"));
                continue;
            }
            for field in fields.as_array().into_iter().flatten().filter_map(Value::as_str) {
                if !found.contains(field) {
                    missing.push(format!("{kind} {name} lacks {field}"));
                }
            }
        }
    }
    missing
}
fn compared(
    name: &str,
    now: &Value,
    text: String,
    missing: impl Fn(&Value, &Value) -> Vec<String>,
) {
    let file = snapshot_file(name);
    if writing() {
        orden_base::paths::put(&file, text).expect("snapshot written");
        return;
    }
    let was: Value =
        serde_json::from_str(&std::fs::read_to_string(&file).expect("snapshot")).expect("json");
    let broken = missing(&was, now);
    assert!(broken.is_empty(), "OpenCode no longer matches {name}:\n{}", broken.join("\n"));
}
#[test]
fn the_snapshots_cover_every_route_and_event_orden_uses() {
    let read = |name: &str| -> Value {
        serde_json::from_str(&std::fs::read_to_string(snapshot_file(name)).expect("snapshot"))
            .expect("json")
    };
    let routes = read("schema.json");
    for (method, route) in schema::used() {
        assert!(routes["routes"].get(format!("{method} {route}")).is_some(), "{method} {route}");
    }
    let events = read("events.json");
    for kind in EVENTS {
        assert!(events["events"].get(kind).is_some(), "{kind}");
    }
    for kind in PARTS {
        assert!(events["parts"].get(kind).is_some(), "{kind}");
    }
}
pub(crate) fn bare() -> (Alone, tempfile::TempDir, Launch) {
    let (binary, alone) = real_engine();
    let dir = tempfile::tempdir().expect("a folder");
    let launch = Launch {
        binary,
        dirs: Dirs { root: dir.path().join("opencode") },
        config: json!({ "enabled_providers": [] }),
        endpoint: dir.path().join("automation.json"),
        auth: None,
        orden: None,
        wrapper: wrapper(),
    };
    (alone, dir, launch)
}
#[test]
fn the_engine_s_schema_still_covers_every_route_orden_uses() {
    let (_alone, _dir, launch) = bare();
    let dirs = launch.dirs.clone();
    let running = Running::start(launch).expect("ready");
    let doc = http::request(
        running.line.port,
        ("GET", "/doc"),
        None,
        Some(&running.line.password),
        WITHIN,
    )
    .expect("doc");
    running.stop();
    std::thread::sleep(Duration::from_millis(500));
    let _ = orden_base::carry::delete(dirs.own_config());
    assert_eq!(doc.status, 200);
    let now = schema::taken(&serde_json::from_str(&doc.body).expect("json"));
    compared("schema.json", &now, schema::written(&now), schema::broken);
}
#[test]
fn under_approve_the_engine_asks_runs_refuses_and_reports_as_orden_relies_on() {
    let before = users_opencode();
    let mut drive = Drive::start(Preset::Approve);
    let config = drive.call("GET", "/config", None).body;
    assert_eq!(config["model"], "mock/m");
    assert_eq!(config["share"], "disabled");
    assert_eq!(config["autoupdate"], false);
    assert_eq!(config["permission"]["orden_add_task"], "ask");
    assert_eq!(config["permission"]["orden_read_note"], "allow");
    assert_eq!(config["permission"]["orden_run_agent"], "deny");
    assert_eq!(config["permission"]["bash"]["*"], "ask");
    assert_eq!(config["mcp"]["orden"]["type"], "remote");
    let mcp = drive.call("GET", "/mcp", None).body;
    assert_eq!(mcp["orden"]["status"], "connected", "{mcp}");
    assert_eq!(mcp.as_object().map(serde_json::Map::len), Some(1), "{mcp}");
    let work = drive.root.join("work");
    std::fs::create_dir_all(&work).expect("work");
    let (gone, kept) = (work.join("gone.txt"), work.join("kept.txt"));
    orden_base::paths::put(&gone, "x").expect("gone");
    orden_base::paths::put(&kept, "x").expect("kept");
    let session = drive.session();
    let from = drive.mark();
    drive.prompt(&session, "bash: rm work/gone.txt");
    let asked = drive.asked(from, &session);
    assert_eq!(asked["properties"]["permission"], "bash");
    assert!(asked["properties"]["tool"]["callID"].is_string(), "{asked}");
    let pending = drive.call("GET", "/permission", None).body;
    assert!(pending
        .as_array()
        .is_some_and(|all| all.iter().any(|one| one["id"] == asked["properties"]["id"])));
    let from = drive.mark();
    drive.reply(&asked, "once", None);
    drive.until(from, |one| one["type"] == "permission.replied");
    drive.idle(from, &session);
    assert!(
        !gone.exists(),
        "a command allowed once did not run; tools said {}",
        tools_said(&drive.heard[from..])
    );
    let from = drive.mark();
    drive.prompt(&session, "bash: rm work/kept.txt");
    let asked = drive.asked(from, &session);
    let from = drive.mark();
    drive.reply(&asked, "reject", Some("not now"));
    drive.idle(from, &session);
    assert!(kept.exists(), "a refused command ran");
    let refused = drive.heard[from..].iter().any(|one| {
        let part = &one["properties"]["part"];
        part["type"] == "tool"
            && part["state"]["status"] == "error"
            && part["state"]["error"].as_str().is_some_and(|why| why.contains("not now"))
    });
    assert!(refused, "the refusal did not reach the tool with its message");
    let from = drive.mark();
    let since = drive.calls();
    drive.prompt(&session, "tool: orden_add_task");
    let asked = drive.asked(from, &session);
    assert_eq!(asked["properties"]["permission"], "orden_add_task");
    let from = drive.mark();
    drive.reply(&asked, "once", None);
    drive.idle(from, &session);
    assert!(drive.called("add_task", since).is_some(), "a tool allowed once did not reach Orden");
    drive.runs_unasked("read_note");
    drive.never_reaches("run_agent");
    {
        let heard = drive.mcp.heard.held();
        assert!(heard.iter().any(|(_, method, _)| method == "tools/list"), "{heard:?}");
        let bearer = format!("Bearer {}", mock::TOKEN);
        assert!(
            heard.iter().all(|(said, _, _)| said.as_deref() == Some(bearer.as_str())),
            "{heard:?}"
        );
    }
    assert!(drive.theirs.heard.held().is_empty(), "a server not added in Orden was started");
    drive.offers_no_plan_agent();
    let now = shapes(&drive.heard);
    let text = format!("{}\n", serde_json::to_string_pretty(&now).expect("json"));
    compared("events.json", &now, text, shapes_missing);
    drop(drive);
    assert_eq!(users_opencode(), before, "the engine wrote into the reader's own OpenCode folders");
}
#[test]
fn the_engine_reads_and_writes_nothing_in_the_reader_s_own_home() {
    const MARK: &str = "mark-of-the-readers-home";
    let fake = tempfile::tempdir().expect("a folder");
    let home = real(fake.path());
    let skill = format!("---\nname: {MARK}-skill\ndescription: {MARK}\n---\n{MARK}\n");
    for (path, text) in [
        (".opencode/opencode.json", format!("{{\"username\":\"{MARK}\"}}")),
        (".opencode/AGENTS.md", MARK.to_owned()),
        (".claude/CLAUDE.md", MARK.to_owned()),
        (".claude/skills/mark/SKILL.md", skill.clone()),
        (".agents/skills/mark/SKILL.md", skill),
    ] {
        let file = home.join(path);
        std::fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
        orden_base::paths::put(file, text).expect("written");
    }
    for folder in ["AppData/Roaming", "AppData/Local", "Library/Application Support"] {
        std::fs::create_dir_all(home.join(folder)).expect("a reader's own folders");
    }
    let mut before = BTreeMap::new();
    walked(&home, &mut before);
    let mut drive = Drive::start_with(Preset::Full, &[("HOME", &home), ("USERPROFILE", &home)]);
    let config = drive.call("GET", "/config", None).body;
    assert_ne!(config["username"], MARK, "the engine read the reader's own ~/.opencode");
    let session = drive.session();
    let from = drive.mark();
    drive.prompt(&session, "Say hello.");
    drive.idle(from, &session);
    std::thread::sleep(Duration::from_secs(3));
    let asked = drive.model.asked.held().iter().map(Value::to_string).collect::<String>();
    assert!(!asked.is_empty());
    assert!(!asked.contains(MARK), "the model was told what the reader's own home holds");
    drop(drive);
    let mut after = BTreeMap::new();
    walked(&home, &mut after);
    let system = [home.join("AppData"), home.join("Library")];
    let ours = |path: &&PathBuf| !system.iter().any(|one| below(one, path).is_some());
    before.retain(|path, _| ours(&path));
    after.retain(|path, _| ours(&path));
    let changed: Vec<&PathBuf> = after
        .iter()
        .filter(|(path, when)| before.get(*path) != Some(when))
        .map(|(path, _)| path)
        .collect();
    let gone: Vec<&PathBuf> = before.keys().filter(|path| !after.contains_key(*path)).collect();
    assert!(
        changed.is_empty() && gone.is_empty(),
        "the engine wrote into the reader's own home: {changed:?}, removed {gone:?}"
    );
}
#[test]
fn a_tool_orden_does_not_know_runs_only_once_orden_said_yes() {
    let mut drive = Drive::start(Preset::Full);
    let line = &drive.running.as_ref().expect("running").line;
    let ids = ("GET", "/experimental/tool/ids");
    let said = http::request(line.port, ids, None, Some(&line.password), Duration::from_secs(20));
    let mut known: Vec<String> =
        serde_json::from_str(&said.expect("answered").body).expect("the names of its tools");
    assert_eq!(known.split_off(KNOWN.len()), ["scream", "glob", "orden_scream"]);
    assert_eq!(known, KNOWN);
    for (reader, tool) in [
        (mock::Reader::Allows, "scream"),
        (mock::Reader::Allows, "glob"),
        (mock::Reader::Refuses, "orden_scream"),
        (mock::Reader::Refuses, "scream"),
    ] {
        *drive.app.reader.held() = reader;
        drive.app.asked.held().clear();
        let session = drive.session();
        let from = drive.mark();
        drive.prompt(&session, &format!("tool: {tool}"));
        drive.idle(from, &session);
        let tools = tools_said(&drive.heard[from..]);
        let ran = tools.contains(&format!("\"{tool}\" \"completed\""));
        assert_eq!(ran, reader == mock::Reader::Allows, "{tools}");
        let asked = drive.app.asked.held().clone();
        assert_eq!(asked[0]["bearer"], "Bearer lent");
        assert_eq!(asked[0]["body"]["verb"], "outside_ask");
        assert_eq!(asked[0]["body"]["args"]["tool"], tool.trim_start_matches("orden_"));
        assert_eq!(asked[0]["body"]["thread"], chat_of(&session));
        let step = step_of(&drive.heard[from..], |part| part["tool"] == tool);
        assert_eq!(asked[0]["body"]["step"], step);
    }
    drive.app.asked.held().clear();
    let session = drive.session();
    let from = drive.mark();
    drive.prompt(&session, "helper: tool: scream\nhelper: tool: glob");
    drive.idle(from, &session);
    let asked = drive.app.asked.held().clone();
    for tool in ["scream", "glob"] {
        let prompt = format!("tool: {tool}");
        let step = step_of(&drive.heard[from..], |part| {
            part["tool"] == "task" && part["state"]["input"]["prompt"] == prompt.as_str()
        });
        let body = asked.iter().map(|one| &one["body"]).find(|one| one["args"]["tool"] == tool);
        let body = body.unwrap_or_else(|| panic!("the helper's {tool} was not asked about"));
        assert_eq!((&body["thread"], &body["step"]), (&json!(chat_of(&session)), &step));
    }
    drive.app.asked.held().clear();
    let session = drive.session();
    let from = drive.mark();
    drive.prompt(&session, "bash: echo known");
    drive.idle(from, &session);
    drive.runs_unasked("read_note");
    assert!(drive.app.asked.held().is_empty(), "a known tool was asked about twice");
}
#[test]
fn a_helper_is_offered_no_helper_of_its_own() {
    for preset in [Preset::Approve, Preset::Auto, Preset::Full] {
        let mut drive = Drive::start(preset);
        for (agent, plans) in [("general", true), ("explore", false)] {
            let session = drive.session();
            let from = drive.mark();
            let prompt = format!("hello {agent}");
            let part =
                json!({ "type": "subtask", "agent": agent, "description": "d", "prompt": prompt });
            let path = format!("/session/{session}/prompt_async");
            drive.call("POST", &path, Some(&json!({ "parts": [part] })));
            drive.idle(from, &session);
            let asked = drive.model.asked.held().clone();
            let theirs = |one: &&Value| {
                let last = one["messages"].as_array().and_then(|all| all.last());
                last.is_some_and(|last| {
                    last["role"] == "user" && last.to_string().contains(&prompt)
                })
            };
            let tools = asked.iter().filter(theirs).find_map(|one| one["tools"].as_array());
            let tools = tools.expect("the helper's own call");
            let offered = |name: &str| tools.iter().any(|one| one["function"]["name"] == name);
            let said = ["read", "task", "todowrite"].map(offered);
            assert_eq!(said, [true, false, plans], "{preset:?} {agent}");
        }
    }
}
#[test]
fn auto_asks_only_the_risky_tools_and_full_none() {
    for preset in [Preset::Auto, Preset::Full] {
        let mut drive = Drive::start(preset);
        drive.runs_unasked("add_task");
        drive.never_reaches("run_agent");
        if preset == Preset::Auto {
            drive.asks_first("files");
        } else {
            drive.runs_unasked("files");
        }
    }
}
#[test]
fn no_preset_lets_the_engine_s_own_tools_write_into_a_space() {
    for preset in [Preset::Approve, Preset::Auto, Preset::Full] {
        let mut drive = Drive::start(preset);
        drive.stays_out_of_the_spaces(preset);
    }
}
#[test]
fn the_engine_is_ready_within_a_few_times_what_reading_its_config_takes() {
    let (_alone, _dir, launch) = bare();
    let ready = || {
        let started = Instant::now();
        let running = Running::start(launch.clone()).expect("ready");
        let spent = started.elapsed();
        running.stop();
        std::thread::sleep(Duration::from_millis(500));
        spent
    };
    let read = || {
        let started = Instant::now();
        let done = orden_base::outside::command(&launch.binary)
            .args(["debug", "config"])
            .current_dir(&launch.dirs.root)
            .envs(env_of(&launch, "unused", Path::new("/bin/sh"), |_| None))
            .output()
            .expect("ran");
        assert!(done.status.success(), "{}", String::from_utf8_lossy(&done.stderr));
        started.elapsed()
    };
    ready();
    read();
    let least = |measure: &dyn Fn() -> Duration| (0..3).map(|_| measure()).min().expect("measured");
    let (read, ready) = (least(&read), least(&ready));
    let _ = orden_base::carry::delete(launch.dirs.own_config());
    let ratio = ready.as_secs_f64() / read.as_secs_f64().max(0.05);
    assert!(
        ratio < GROWS_AT_MOST,
        "ready in {ready:?}, {ratio:.1} times reading its config ({read:?})"
    );
}
