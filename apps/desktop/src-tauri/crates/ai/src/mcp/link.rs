use orden_base::Held as _;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::app::{self, Endpoint};
use super::pairing::{self, Client, Kept};
use super::results::{self, Outcome};
use orden_agents::grants::Grant;
use orden_agents::tools::{is_outside, OUTSIDE_LIST};
use orden_base::mark::{look, FileMark};
use orden_base::paths::MCP_OFFERED;

const PAIRING_WAIT: Duration = Duration::from_secs(20);
const LOOK_EVERY: Duration = Duration::from_secs(2);
const PATIENCE: Duration = Duration::from_secs(150);
const APPROVAL_WAIT: Duration = Duration::from_secs(7 * 60);
const APPROVAL_LOOK: Duration = Duration::from_millis(400);
const HELPER_WAIT: Duration = Duration::from_secs(9 * 60);
const WINDOW_WAIT: Duration = Duration::from_secs(5);
const OUTSIDE_WAIT: Duration = Duration::from_secs(30);
#[derive(Clone, Debug, Default, PartialEq)]
pub enum Standing {
    #[default]
    Connecting,
    Asked,
    Refused,
    Removed,
    Unreachable(String),
    Paired(Kept, Arc<Grant>),
}
#[derive(Clone, Debug, Default)]
pub struct Seen {
    pub standing: Standing,
    pub window: Option<BTreeSet<String>>,
    pub outside: Option<Outside>,
}
#[derive(Clone, Debug)]
pub struct Outside {
    as_of: Option<FileMark>,
    pub tools: Vec<Value>,
}
pub struct Place {
    pub thread: Option<String>,
    pub step: Option<String>,
}
#[derive(Default)]
struct Held {
    seen: Seen,
    endpoint: Option<Endpoint>,
}
pub struct Link {
    dir: Option<PathBuf>,
    pub client: Client,
    session: String,
    held: Mutex<Held>,
    changed: Condvar,
    heard: Box<dyn Fn() + Send + Sync>,
}
impl Link {
    pub fn open(client: Client, heard: impl Fn() + Send + Sync + 'static) -> Arc<Self> {
        let link = Arc::new(Link {
            dir: super::home::config_dir(),
            client,
            session: fresh_session(),
            held: Mutex::new(Held::default()),
            changed: Condvar::new(),
            heard: Box::new(heard),
        });
        let running = Arc::clone(&link);
        orden_base::lane::aside(move || running.run());
        link
    }
    fn paired(&self) -> Option<(Endpoint, Kept)> {
        let held = self.held();
        match &held.seen.standing {
            Standing::Paired(kept, _) => Some((held.endpoint.clone()?, kept.clone())),
            _ => None,
        }
    }
    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.held()
    }
    fn seen_now(&self) -> Seen {
        self.held().seen.clone()
    }
    pub fn seen(&self, patience: Duration, through_asking: bool) -> Seen {
        self.seen_after(patience, |seen| match seen.standing {
            Standing::Connecting => true,
            Standing::Asked => through_asking,
            _ => false,
        })
    }
    pub fn seen_whole(&self, patience: Duration) -> Seen {
        self.seen_after(patience, |seen| {
            matches!(seen.standing, Standing::Paired(..)) && seen.outside.is_none()
        })
    }
    fn seen_after(&self, patience: Duration, waits: impl Fn(&Seen) -> bool) -> Seen {
        let started = Instant::now();
        let mut held = self.held();
        while waits(&held.seen) {
            let Some(left) = patience.checked_sub(started.elapsed()) else {
                break;
            };
            held = self.changed.wait_timeout(held, left).unwrap_or_else(PoisonError::into_inner).0;
        }
        held.seen.clone()
    }
    fn change(&self, change: impl FnOnce(&mut Held)) {
        change(&mut self.held());
        self.changed.notify_all();
        (self.heard)();
    }
    fn settle(&self, standing: Standing) {
        self.change(|held| held.seen.standing = standing);
    }
    fn run(&self) {
        let Some(dir) = self.dir.clone() else {
            self.settle(Standing::Unreachable(
                "this machine does not say where Orden keeps its settings".to_owned(),
            ));
            return;
        };
        match app::running(&dir).map_or_else(|| app::start(&dir), Ok) {
            Ok(endpoint) => self.reach(&dir, endpoint),
            Err(why) => self.settle(Standing::Unreachable(why)),
        }
        self.watch(&dir);
    }
    fn reach(&self, dir: &Path, endpoint: Endpoint) {
        self.change(|held| {
            held.endpoint = Some(endpoint.clone());
            held.seen.window = None;
            held.seen.outside = None;
        });
        let standing = self.pair(dir, &endpoint);
        if matches!(standing, Standing::Paired(..)) {
            self.ask_window(&endpoint, WINDOW_WAIT);
        }
        self.settle(standing);
        self.ask_outside(dir);
    }
    fn pair(&self, dir: &Path, endpoint: &Endpoint) -> Standing {
        let handed = handed().map(|token| Kept { token });
        loop {
            if let Some(kept) = handed.clone().or_else(|| pairing::kept(dir, &self.client)) {
                match grant_of(endpoint, &kept.token, &self.session) {
                    Ok(grant) => return Standing::Paired(kept, grant),
                    Err(Standing::Removed) if handed.is_none() => {
                        pairing::forget(dir, &self.client);
                    }
                    Err(standing) => return standing,
                }
            }
            let asked = json!({
                "verb": "agent_pair",
                "args": {
                    "client": self.client.name,
                    "wait_ms": orden_base::clock::millis(PAIRING_WAIT),
                },
            });
            let said = match app::post(
                endpoint,
                Some(&endpoint.secret),
                &asked,
                PAIRING_WAIT + Duration::from_secs(30),
            ) {
                Ok(said) => Outcome::from_endpoint(said.status, &said.body),
                Err(_) => return Standing::Unreachable("Orden stopped answering".to_owned()),
            };
            match said {
                Outcome::Done { result, .. } => {
                    let Ok(kept) = serde_json::from_value::<Kept>(result) else {
                        let why = "Orden paired this client without a token".to_owned();
                        return Standing::Unreachable(why);
                    };
                    if let Err(why) = pairing::keep(dir, &self.client, &kept) {
                        return Standing::Unreachable(why);
                    }
                }
                Outcome::Asked { .. } => {
                    if self.seen_now().standing != Standing::Asked {
                        self.settle(Standing::Asked);
                    }
                }
                Outcome::Failed { code, .. } if code == "denied" => return Standing::Refused,
                Outcome::Failed { message, .. } => return Standing::Unreachable(message),
            }
        }
    }
    fn ask_window(&self, endpoint: &Endpoint, patience: Duration) {
        let started = Instant::now();
        loop {
            let asked = json!({ "verb": "verbs", "args": {}, "rest": [] });
            let said = app::post(endpoint, Some(&endpoint.secret), &asked, Duration::from_secs(2))
                .map(|said| Outcome::from_endpoint(said.status, &said.body));
            if let Ok(Outcome::Done { result, .. }) = said {
                let verbs = result.get("verbs").cloned().unwrap_or_default();
                let verbs = serde_json::from_value(verbs).unwrap_or_default();
                return self.change(|held| held.seen.window = Some(verbs));
            }
            if started.elapsed() >= patience {
                return;
            }
            std::thread::sleep(Duration::from_millis(500));
        }
    }
    fn ask_outside(&self, dir: &Path) {
        let Some((endpoint, kept)) = self.paired() else {
            return;
        };
        let as_of = mark(&dir.join(MCP_OFFERED));
        if self.held().seen.outside.as_ref().is_some_and(|one| one.as_of == as_of) {
            return;
        }
        let asked = json!({ "verb": OUTSIDE_LIST, "args": {}, "session": self.session });
        let said = app::post(&endpoint, Some(&kept.token), &asked, OUTSIDE_WAIT)
            .map(|said| Outcome::from_endpoint(said.status, &said.body));
        let Ok(Outcome::Done { result: Value::Array(tools), .. }) = said else {
            return;
        };
        self.change(|held| {
            if held.endpoint.as_ref() == Some(&endpoint) {
                held.seen.outside = Some(Outside { as_of, tools });
            }
        });
    }
    fn watch(&self, dir: &Path) {
        let automation = dir.join("automation.json");
        let grants = dir.join("agents.json");
        let mut launched = mark(&automation);
        let mut granted = mark(&grants);
        loop {
            std::thread::sleep(LOOK_EVERY);
            let now = mark(&automation);
            if now != launched {
                launched = now;
                self.relaunched(dir);
            }
            let now = mark(&grants);
            if now != granted {
                granted = now;
                self.regrant();
            }
            self.ask_outside(dir);
            let seen = self.seen_now();
            if matches!(seen.standing, Standing::Paired(..)) && seen.window.is_none() {
                let endpoint = self.held().endpoint.clone();
                if let Some(endpoint) = endpoint {
                    self.ask_window(&endpoint, Duration::ZERO);
                }
            }
        }
    }
    fn relaunched(&self, dir: &Path) {
        let Some(now) = app::endpoint(dir) else {
            return;
        };
        if self.held().endpoint.as_ref() == Some(&now) || !app::answers(&now) {
            return;
        }
        match self.seen_now().standing {
            Standing::Refused | Standing::Removed => {}
            _ => self.reach(dir, now),
        }
    }
    fn regrant(&self) {
        let Some((endpoint, kept)) = self.paired() else {
            return;
        };
        match grant_of(&endpoint, &kept.token, &self.session) {
            Ok(grant) => self.amend(&kept, Standing::Paired(kept.clone(), grant)),
            Err(Standing::Removed) => self.removed(&kept),
            Err(_) => {}
        }
    }
    fn removed(&self, kept: &Kept) {
        if let (Some(dir), None) = (&self.dir, handed()) {
            if pairing::kept(dir, &self.client).as_ref() == Some(kept) {
                pairing::forget(dir, &self.client);
            }
        }
        self.amend(kept, Standing::Removed);
    }
    fn amend(&self, with: &Kept, standing: Standing) {
        self.change(|held| {
            if matches!(&held.seen.standing, Standing::Paired(kept, _) if kept == with) {
                held.seen.standing = standing;
            }
        });
    }
    pub fn call(&self, verb: &str, args: &Value, place: &Place) -> Outcome {
        let started = Instant::now();
        let outcome = self.call_once(verb, args, place);
        if verb == "ask_reader" && handed().is_some() {
            return self.waited(verb, outcome, started + APPROVAL_WAIT, place);
        }
        if verb == "run_agent" || verb == "agent_result" {
            return self.waited("agent_result", outcome, Instant::now() + HELPER_WAIT, place);
        }
        let Outcome::Asked { approval, .. } = &outcome else {
            return outcome;
        };
        if handed().is_none() {
            return outcome;
        }
        match self.answered(approval, place) {
            Some(true) => self.call_once(verb, args, place),
            Some(false) => Outcome::failed("denied", "the reader said no"),
            None => outcome,
        }
    }
    fn waited(&self, verb: &str, mut outcome: Outcome, until: Instant, place: &Place) -> Outcome {
        while let Some(args) = results::again(&outcome).filter(|_| Instant::now() < until) {
            outcome = self.call_once(verb, &args, place);
        }
        outcome
    }
    fn answered(&self, approval: &str, place: &Place) -> Option<bool> {
        let started = Instant::now();
        while started.elapsed() < APPROVAL_WAIT {
            let asked = self.call_once("approval_status", &json!({ "id": approval }), place);
            let Outcome::Done { result, .. } = asked else {
                return None;
            };
            match result["approval"]["answer"].as_str() {
                Some("allowed" | "done") => return Some(true),
                Some("denied") => return Some(false),
                Some("pending") => std::thread::sleep(APPROVAL_LOOK),
                _ => return None,
            }
        }
        None
    }
    fn call_once(&self, verb: &str, args: &Value, place: &Place) -> Outcome {
        let Some((endpoint, kept)) = self.paired() else {
            return Outcome::failed("not_paired", self.sentence());
        };
        let asked = json!({ "verb": verb, "args": args, "rest": [], "session": self.session, "thread": place.thread, "step": place.step });
        let patience = patience_for(verb, args);
        let mut said = app::post(&endpoint, Some(&kept.token), &asked, patience);
        if said.is_err() && !is_outside(verb) {
            let running = self.dir.as_deref().and_then(app::running);
            if let Some(now) = running.filter(|now| *now != endpoint) {
                self.change(|held| held.endpoint = Some(now.clone()));
                said = app::post(&now, Some(&kept.token), &asked, patience);
            }
        }
        let said = match said {
            Ok(said) => said,
            Err(why) => return Outcome::failed("unavailable", unreachable(&why)),
        };
        if said.status == 401 {
            self.removed(&kept);
            return Outcome::failed("not_paired", self.sentence());
        }
        Outcome::from_endpoint(said.status, &said.body)
    }
    pub fn bye(&self) {
        if let Some((endpoint, kept)) = self.paired() {
            let asked = json!({ "verb": "agent_bye", "args": {}, "session": self.session });
            let _ = app::post(&endpoint, Some(&kept.token), &asked, Duration::from_secs(3));
        }
    }
    pub fn sentence(&self) -> String {
        let name = &self.client.name;
        match self.seen_now().standing {
            Standing::Connecting => "Orden is starting.".to_owned(),
            Standing::Asked => format!(
                "Orden is asking the reader whether {name} may work in it. Ask them to press Allow in Orden; its tools appear once they do."
            ),
            Standing::Refused => format!(
                "The reader did not allow {name} in Orden. Restart {name} to ask again."
            ),
            Standing::Removed => format!(
                "The reader removed {name} from Orden's agents. Restart {name} to ask again."
            ),
            Standing::Unreachable(why) => format!("Orden cannot be reached: {why}."),
            Standing::Paired(..) => format!("{name} is paired with Orden."),
        }
    }
}
fn fresh_session() -> String {
    orden_agents::grants::fresh_token().unwrap_or_else(|_| format!("p{}", std::process::id()))
}
fn patience_for(verb: &str, args: &Value) -> Duration {
    PATIENCE + orden_agents::endpoint::declared_wait(verb, args)
}
fn handed() -> Option<String> {
    std::env::var("ORDEN_MCP_TOKEN")
        .ok()
        .filter(|token| !token.is_empty() && token.bytes().all(|one| one.is_ascii_alphanumeric()))
}
fn grant_of(endpoint: &Endpoint, token: &str, session: &str) -> Result<Arc<Grant>, Standing> {
    let asked = json!({ "verb": "agent_status", "args": {}, "session": session });
    let said = app::post(endpoint, Some(token), &asked, Duration::from_secs(10))
        .map_err(|error| Standing::Unreachable(unreachable(&error)))?;
    if said.status == 401 {
        return Err(Standing::Removed);
    }
    let grant = match Outcome::from_endpoint(said.status, &said.body) {
        Outcome::Done { result, .. } => {
            let grant = result.get("grant").cloned().unwrap_or_default();
            serde_json::from_value(grant).map_err(|_| "Orden answered no grant".to_owned())
        }
        Outcome::Failed { message, .. } => Err(message),
        Outcome::Asked { .. } => Err("Orden asked instead".to_owned()),
    };
    grant.map(Arc::new).map_err(Standing::Unreachable)
}
fn unreachable(error: &std::io::Error) -> String {
    format!("Orden is not running or did not answer ({error}); ask the reader to open Orden, then call again")
}
fn mark(path: &Path) -> Option<FileMark> {
    look(path).ok().map(|there| there.mark)
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read as _, Write as _};
    use std::net::TcpListener;

    #[test]
    fn each_session_is_told_apart_as_the_app_reads_it() {
        let one = fresh_session();
        assert_ne!(one, fresh_session());
        let asked = json!({ "verb": "agent_bye", "session": one });
        assert_eq!(orden_agents::session_of(&asked), one);
    }
    #[test]
    fn a_call_waits_on_orden_longer_than_orden_waits_on_its_window() {
        for (verb, args) in [
            ("read_note", json!({})),
            ("ask_reader", json!({ "wait_ms": 120_000 })),
            ("run_terminal", json!({ "timeout_ms": 600_000 })),
            ("type_terminal", json!({ "tab": "t1" })),
            ("read_terminal", json!({ "tab": "t1" })),
        ] {
            let window = orden_agents::endpoint::window_patience(verb, &args);
            assert!(patience_for(verb, &args) >= window + Duration::from_secs(60), "{verb}");
        }
    }
    fn app(
        answers: Vec<(&'static str, Value)>,
    ) -> (Endpoint, orden_base::lane::Beside<Vec<Value>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("a port");
        let port = listener.local_addr().expect("its address").port();
        let asked = orden_base::lane::beside(move || {
            let answer = |(status, body): (&str, Value)| {
                let (mut stream, _) = listener.accept().expect("a caller");
                let mut request = String::new();
                let mut bytes = [0_u8; 4096];
                while !request.ends_with('}') {
                    let read = stream.read(&mut bytes).expect("a request");
                    request.push_str(&String::from_utf8_lossy(&bytes[..read]));
                }
                write!(stream, "HTTP/1.1 {status}\r\n\r\n{body}").expect("an answer");
                let said = request.split_once("\r\n\r\n").expect("a body").1;
                let said: Value = serde_json::from_str(said).expect("json");
                said["verb"].clone()
            };
            answers.into_iter().map(answer).collect()
        });
        (Endpoint { port, secret: "secret".into(), pid: 0 }, asked)
    }
    #[test]
    fn outside_tools_come_after_orden_s_own_and_again_only_when_the_app_rings() {
        let dir = tempfile::tempdir().expect("a folder");
        let client = Client { key: "outside".into(), name: "Outside".into() };
        pairing::keep(dir.path(), &client, &Kept { token: "token".into() }).expect("kept");
        let grant = json!(Grant::own("outside".into(), "Outside").with_full_permissions());
        let ok = |result: Value| ("200 OK", json!(orden_agents::verbs::Answer::ok(result)));
        let (endpoint, asked) = app(vec![
            ok(json!({ "grant": grant })),
            ok(json!({ "verbs": ["read_note"] })),
            ("500 Late", json!({ "error": "late" })),
            ok(json!([{ "name": "mcp__fake__look" }])),
            ok(json!([])),
        ]);
        let link = Link {
            dir: Some(dir.path().to_owned()),
            client,
            session: "s".into(),
            held: Mutex::new(Held::default()),
            changed: Condvar::new(),
            heard: Box::new(|| {}),
        };
        let offered = || link.seen_now().outside.map(|one| one.tools.len());
        link.reach(dir.path(), endpoint);
        assert!(matches!(link.seen_now().standing, Standing::Paired(..)));
        assert_eq!(offered(), None);
        for _ in 0..2 {
            link.ask_outside(dir.path());
            assert_eq!(offered(), Some(1));
        }
        orden_base::paths::write_privately(&dir.path().join(MCP_OFFERED), b"1").expect("rung");
        link.ask_outside(dir.path());
        assert_eq!(offered(), Some(0));
        let expected = ["agent_status", "verbs", OUTSIDE_LIST, OUTSIDE_LIST, OUTSIDE_LIST];
        assert_eq!(asked.join(), expected);
    }
}
