use orden_base::Held as _;
use std::net::TcpListener;
use std::process::{Child, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use orden_agents::family::{self, Family};
use orden_ai::ai_agent;
use serde::Serialize;
use serde_json::Value;

use crate::env::{env_of, real_shell, Launch, MCP_TOKEN_VAR};
use crate::{http, keys, shell};

const READY_WITHIN: Duration = Duration::from_secs(30);
const LOOK_EVERY: Duration = Duration::from_millis(100);
const ANSWERS_WITHIN: Duration = Duration::from_millis(500);
const IDLE_EVERY: Duration = Duration::from_millis(500);
const TAKES_UP_WITHIN: Duration = Duration::from_secs(5);
const FREE_WITHIN: Duration = Duration::from_secs(300);
pub struct Running {
    child: Child,
    family: Family,
    pub(crate) line: Line,
    pub launch: Launch,
}
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Line {
    pub(crate) port: u16,
    pub(crate) password: String,
    pub(crate) token: Option<String>,
    pub(crate) keys: Vec<String>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Off,
    Starting,
    Ready,
    Restarting,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Status {
    pub state: State,
    pub port: Option<u16>,
}
fn free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|why| why.to_string())?;
    listener.local_addr().map(|one| one.port()).map_err(|why| why.to_string())
}
impl Line {
    pub(crate) fn hidden(&self, text: &str) -> String {
        let mut text = text.replace(&self.password, "");
        if let Some(token) = self.token.as_deref().filter(|one| !one.is_empty()) {
            text = text.replace(token, "");
        }
        for key in &self.keys {
            text = text.replace(key.as_str(), "");
        }
        text
    }
    fn unlent(&self) {
        if let Some(token) = &self.token {
            ai_agent::unlend(token);
        }
    }
    fn healthy(&self) -> bool {
        let asked = ("GET", "/global/health");
        http::request(self.port, asked, None, Some(&self.password), ANSWERS_WITHIN)
            .is_ok_and(|said| said.status == 200)
    }
    fn asked(&self, path: &str) -> Option<http::Said> {
        http::get(self.port, path, Some(&self.password)).ok()
    }
    fn busy(&self) -> bool {
        self.asked("/session/status")
            .filter(|said| said.status == 200)
            .is_some_and(|said| busy_in(&said.body))
    }
}
impl Running {
    pub fn start(launch: Launch) -> Result<Running, String> {
        Running::start_with(launch, &[])
    }
    pub(crate) fn start_with(
        launch: Launch,
        outside: &[(&str, &std::path::Path)],
    ) -> Result<Running, String> {
        let user = |var: &str| std::env::var(var).ok();
        let real = real_shell(&user);
        shell::prepare(&launch.dirs, &real, launch.wrapper.as_deref())
            .map_err(|why| format!("OpenCode's folders: {why}"))?;
        let (port, password) = (free_port()?, orden_agents::grants::fresh_token()?);
        let token = match &launch.orden {
            Some(orden) => Some(ai_agent::lend_engine(orden.grant.clone(), orden.preset.mode())?),
            None => None,
        };
        let line = Line { port, password, token, keys: keys::secrets_in(launch.auth.as_ref()) };
        let mut command = orden_base::outside::command(&launch.binary);
        command
            .args(["serve", "--hostname", "127.0.0.1", "--port", &line.port.to_string()])
            .current_dir(&launch.dirs.root)
            .envs(env_of(&launch, &line.password, &real, user))
            .envs(outside.iter().copied())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if let Some(token) = &line.token {
            command.env(MCP_TOKEN_VAR, token);
        }
        let (child, family) = family::spawn(&mut command).map_err(|why| {
            line.unlent();
            format!("OpenCode would not start: {why}")
        })?;
        let mut running = Running { child, family, line, launch };
        match running.ready() {
            Ok(()) => Ok(running),
            Err(why) => {
                running.stop();
                Err(why)
            }
        }
    }
    fn ready(&mut self) -> Result<(), String> {
        let started = Instant::now();
        while started.elapsed() < READY_WITHIN {
            if let Ok(Some(ended)) = self.child.try_wait() {
                return Err(format!("OpenCode ended before it was ready: {ended}"));
            }
            if self.line.healthy() {
                return Ok(());
            }
            std::thread::sleep(LOOK_EVERY);
        }
        Err(format!("OpenCode was not ready within {} s", READY_WITHIN.as_secs()))
    }
    pub fn port(&self) -> u16 {
        self.line.port
    }
    pub fn busy(&self) -> bool {
        self.line.busy()
    }
    pub fn stop(self) {
        self.line.unlent();
        self.family.end();
        let mut child = self.child;
        let _ = child.kill();
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
}
pub fn busy_in(body: &str) -> bool {
    let Ok(said) = serde_json::from_str::<Value>(body) else {
        return false;
    };
    said.as_object().is_some_and(|all| {
        all.values()
            .any(|one| one.get("type").and_then(Value::as_str).is_some_and(|kind| kind != "idle"))
    })
}
struct Engine {
    running: Option<Running>,
    waiting: Option<Launch>,
    starting: bool,
    used: Option<Instant>,
}
static ENGINE: Mutex<Engine> =
    Mutex::new(Engine { running: None, waiting: None, starting: false, used: None });
impl Engine {
    fn let_go_of_the_dead(&mut self) {
        let died = |one: &mut Running| matches!(one.child.try_wait(), Ok(Some(_)));
        if let Some(dead) = self.running.take_if(died) {
            dead.stop();
        }
    }
    fn runs(&self, launch: &Launch) -> bool {
        self.running.as_ref().is_some_and(|one| one.launch == *launch)
    }
    fn used_as(&mut self, launch: &Launch) -> Option<Status> {
        if !self.runs(launch) {
            return None;
        }
        self.waiting = None;
        self.used = Some(Instant::now());
        Some(status_of(self))
    }
    fn free(&self) -> bool {
        let just_used = self.used.is_some_and(|at| at.elapsed() < TAKES_UP_WITHIN);
        !self.starting && (self.running.is_none() || !just_used)
    }
    fn taken(&mut self) -> Option<Running> {
        self.starting = true;
        self.waiting = None;
        self.running.take()
    }
}
fn engine() -> MutexGuard<'static, Engine> {
    let mut engine = ENGINE.held();
    engine.let_go_of_the_dead();
    engine
}
fn status_of(engine: &Engine) -> Status {
    let state = if engine.waiting.is_some() {
        State::Restarting
    } else if engine.starting {
        State::Starting
    } else if engine.running.is_some() {
        State::Ready
    } else {
        State::Off
    };
    Status { state, port: engine.running.as_ref().map(Running::port) }
}
pub fn status() -> Status {
    status_of(&engine())
}
pub fn runs(launch: &Launch) -> bool {
    engine().runs(launch)
}
pub(crate) fn line() -> Option<Line> {
    engine().running.as_ref().map(|one| one.line.clone())
}
pub(crate) fn line_once_started(uses: bool) -> Option<Line> {
    loop {
        let mut engine = engine();
        if !engine.starting {
            if uses {
                engine.used = Some(Instant::now());
            }
            return engine.running.as_ref().map(|one| one.line.clone());
        }
        drop(engine);
        std::thread::sleep(LOOK_EVERY);
    }
}
fn idle() -> bool {
    !line().is_some_and(|line| line.busy())
}
fn begun(launch: Launch, before: Option<Running>) -> Result<Status, String> {
    if let Some(before) = before {
        before.stop();
    }
    let started = Running::start(launch);
    let mut engine = ENGINE.held();
    engine.starting = false;
    engine.running = Some(started?);
    engine.used = Some(Instant::now());
    Ok(status_of(&engine))
}
pub fn start(launch: Launch) -> Result<Status, String> {
    start_within(launch, FREE_WITHIN)
}
fn start_within(launch: Launch, within: Duration) -> Result<Status, String> {
    let asked = Instant::now();
    let before = loop {
        if let Some(status) = engine().used_as(&launch) {
            return Ok(status);
        }
        if idle() {
            let mut engine = engine();
            if engine.free() {
                break engine.taken();
            }
        }
        if asked.elapsed() >= within {
            return Err(
                "OpenCode is still busy with another chat. Try again when it is done.".to_owned()
            );
        }
        std::thread::sleep(LOOK_EVERY);
    };
    begun(launch, before)
}
pub fn restart(launch: Launch) -> Status {
    let first = engine().waiting.replace(launch).is_none();
    if first && !moved_on() {
        std::thread::spawn(|| {
            while !moved_on() {
                std::thread::sleep(IDLE_EVERY);
            }
        });
    }
    status()
}
pub fn move_to(binary: std::path::PathBuf) {
    let launch = ENGINE.held().running.as_ref().map(|one| one.launch.clone());
    if let Some(launch) = launch.filter(|one| one.binary != binary) {
        restart(Launch { binary, ..launch });
    }
}
fn moved_on() -> bool {
    let idle = idle();
    let mut engine = engine();
    let Some(launch) = engine.waiting.clone() else {
        return true;
    };
    if engine.runs(&launch) {
        engine.waiting = None;
        return true;
    }
    if !idle || !engine.free() {
        return false;
    }
    let before = engine.taken();
    std::thread::spawn(move || begun(launch, before));
    true
}
pub fn stop_all() {
    let running = {
        let mut engine = ENGINE.held();
        engine.waiting = None;
        engine.running.take()
    };
    if let Some(running) = running {
        running.stop();
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::env::Dirs;
    use serde_json::json;
    use std::path::PathBuf;

    #[test]
    fn a_session_answering_or_retrying_holds_a_restart_back() {
        assert!(!busy_in("{}"));
        assert!(!busy_in(r#"{"ses_1":{"type":"idle"}}"#));
        assert!(busy_in(r#"{"ses_1":{"type":"idle"},"ses_2":{"type":"busy"}}"#));
        assert!(busy_in(r#"{"ses_1":{"type":"retry","attempt":2}}"#));
        assert!(!busy_in("nonsense"));
    }
    #[test]
    #[cfg(unix)]
    fn an_engine_whose_process_died_is_off_and_one_that_lives_is_ready() {
        let dir = tempfile::tempdir().expect("a folder");
        let engine_of = |seconds: &str| {
            let (child, family) =
                family::spawn(std::process::Command::new("sleep").arg(seconds)).expect("a process");
            let line = Line { port: 1, password: "pw".into(), token: None, keys: Vec::new() };
            let launch = Launch {
                binary: "sleep".into(),
                dirs: Dirs { root: dir.path().to_path_buf() },
                config: json!({}),
                auth: None,
                orden: None,
                wrapper: None,
            };
            let running = Some(Running { child, family, line, launch });
            Engine { running, waiting: None, starting: false, used: None }
        };
        let mut dead = engine_of("0");
        let mut alive = engine_of("60");
        std::thread::sleep(Duration::from_secs(1));
        dead.let_go_of_the_dead();
        alive.let_go_of_the_dead();
        assert_eq!(status_of(&dead).state, State::Off);
        assert_eq!(status_of(&alive).state, State::Ready);
        alive.running.take().expect("running").stop();
    }
    #[cfg(target_os = "linux")]
    const FAKE: &str = r#"#!/usr/bin/env python3
import http.server, json, os, sys, time
name = json.loads(os.environ["OPENCODE_CONFIG_CONTENT"])["name"]
busy = os.path.join(os.getcwd(), "busy")
time.sleep(0.5)
class Server(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def said(self, body):
        raw = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def do_GET(self):
        self.said({"ses_1": {"type": "busy"}} if os.path.exists(busy) else {})
    def do_POST(self):
        with open(os.path.join(os.getcwd(), "asked"), "a") as asked:
            asked.write(name + "\n")
        self.said({"name": name})
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[-1])), Server).serve_forever()
"#;
    #[test]
    #[cfg(target_os = "linux")]
    fn what_is_asked_after_any_restart_reaches_the_new_engine_once() {
        use std::os::unix::fs::PermissionsExt as _;
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("opencode");
        std::fs::create_dir_all(&root).expect("made");
        let binary = dir.path().join("fake");
        std::fs::write(&binary, FAKE).expect("written");
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).expect("set");
        let busy = root.join("busy");
        let named = |name: &str| Launch {
            binary: binary.clone(),
            dirs: Dirs { root: root.clone() },
            config: json!({ "name": name }),
            auth: None,
            orden: None,
            wrapper: None,
        };
        let prompt = || {
            let path = "/session/ses_1/prompt_async";
            crate::proxy::call("POST", path, Some(&json!({}))).expect("answered").body["name"]
                .clone()
        };
        let long_unused = || ENGINE.held().used = None;

        let both = [named("approve"), named("approve")]
            .map(|launch| std::thread::spawn(move || start(launch).expect("started")));
        let ports = both.map(|one| one.join().expect("joined").port);
        assert!(ports[0].is_some() && ports[0] == ports[1], "{ports:?}");
        assert_eq!(prompt(), "approve");

        let asked = Instant::now();
        assert_eq!(start(named("full")).expect("switched").state, State::Ready);
        assert!(asked.elapsed() >= TAKES_UP_WITHIN, "a prompt not yet taken up was killed");
        assert_eq!(prompt(), "full");

        long_unused();
        assert_eq!(restart(named("key")).state, State::Starting);
        assert_eq!(prompt(), "key");

        std::fs::write(&busy, "").expect("busy");
        long_unused();
        let refused = start_within(named("auto"), Duration::from_millis(300));
        assert!(refused.is_err_and(|why| why.contains("another chat")));
        assert_eq!(restart(named("updated")).state, State::Restarting);
        assert_eq!(prompt(), "key");
        long_unused();
        std::fs::remove_file(&busy).expect("idle");
        assert_eq!(start(named("updated")).expect("updated").state, State::Ready);
        assert_eq!(prompt(), "updated");

        let _ = ENGINE.held().running.as_mut().expect("running").child.kill();
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(start(named("updated")).expect("back").state, State::Ready);
        assert_eq!(prompt(), "updated");
        stop_all();
        let asked = std::fs::read_to_string(root.join("asked")).expect("asked");
        assert_eq!(
            asked.lines().collect::<Vec<_>>(),
            ["approve", "full", "key", "key", "updated", "updated"]
        );
    }
    #[test]
    fn a_binary_that_is_not_there_starts_nothing() {
        let dir = tempfile::tempdir().expect("a folder");
        let launch = Launch {
            binary: dir.path().join("no-such-opencode"),
            dirs: Dirs { root: dir.path().join("opencode") },
            config: json!({}),
            auth: None,
            orden: None,
            wrapper: crate::drive::wrapper(),
        };
        assert!(Running::start(launch).is_err_and(|why| why.contains("would not start")));
    }
    #[test]
    fn the_real_server_starts_on_loopback_behind_its_password_and_stops() {
        let Some(binary) = std::env::var_os("ORDEN_OPENCODE_BIN") else {
            return;
        };
        let dir = tempfile::tempdir().expect("a folder");
        let dirs = Dirs { root: dir.path().join("opencode") };
        let launch = Launch {
            binary: binary.into(),
            dirs: dirs.clone(),
            config: json!({ "enabled_providers": [] }),
            auth: None,
            orden: None,
            wrapper: crate::drive::wrapper(),
        };
        let running = Running::start(launch).expect("ready");
        assert_eq!(
            http::get(running.port(), "/global/health", None).expect("answered").status,
            401
        );
        assert!(!running.busy());
        let config = running.line.asked("/config").expect("config");
        let config: Value = serde_json::from_str(&config.body).expect("json");
        assert_eq!(config["share"], "disabled");
        assert_eq!(config["autoupdate"], false);
        let paths = running.line.asked("/path").expect("paths");
        let paths: Value = serde_json::from_str(&paths.body).expect("json");
        assert_eq!(paths["home"].as_str().map(PathBuf::from), Some(dirs.home()), "{paths}");
        std::thread::sleep(Duration::from_secs(5));
        let installed: Vec<String> = walk_names(&dirs.own_config().join("node_modules"));
        assert!(installed.is_empty(), "OpenCode installed {installed:?}");
        let port = running.port();
        running.stop();
        std::thread::sleep(Duration::from_millis(500));
        assert!(http::get(port, "/global/health", None).is_err());
        let _ = std::fs::remove_dir_all(dirs.own_config());
    }
    fn walk_names(dir: &std::path::Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|one| one.file_name().to_string_lossy().into_owned())
            .collect()
    }
}
