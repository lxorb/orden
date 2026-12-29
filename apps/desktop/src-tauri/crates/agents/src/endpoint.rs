use orden_base::wire::Wire;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write as _};
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock, Weak};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

use crate::tools::{is_outside, OUTSIDE_ASK, OUTSIDE_LIST};
use crate::verbs::{bad, failed, Answer, Verb};
use crate::Caller;
use orden_base::paths::{config_dir, made, write_privately};
use orden_base::watched::Watched;

pub const SOON: Duration = Duration::from_millis(800);
const TAKES: Duration = Duration::from_millis(1500);
const AUTOMATION: Wire<Asking> = Wire::new("orden://automation");
#[derive(serde::Serialize)]
struct Asking<'a> {
    id: u64,
    within_ms: u64,
    verb: &'a Value,
    args: &'a Value,
    rest: &'a Value,
    agent: &'a Value,
    thread: &'a Value,
    call: Option<crate::approvals::Call>,
}
const MOST_BYTES: usize = 8 * 1024 * 1024;
const PATIENCE: Duration = Duration::from_secs(30);
const DELIVERY: Duration = Duration::from_secs(5);
const TERMINAL_STARTING: Duration = Duration::from_secs(90);
const SLOWEST: Duration = Duration::from_secs(10);
const SECRET_BYTES: usize = 32;
const MOST_AT_ONCE: usize = 32;
static OPEN: AtomicUsize = AtomicUsize::new(0);
static NEXT: AtomicU64 = AtomicU64::new(1);
static PORT: OnceLock<u16> = OnceLock::new();
pub fn own_port() -> Option<u16> {
    PORT.get().copied()
}
#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct Kept {
    port: u16,
    secret: String,
    #[serde(default)]
    eval: bool,
    #[serde(default)]
    pid: u32,
}
#[derive(Default)]
pub struct Waiting(Watched<Windows>);
#[derive(Default)]
struct Windows {
    listening: HashSet<String>,
    asks: HashMap<u64, Ask>,
}
#[derive(Debug, PartialEq, Eq)]
enum Ask {
    Of(String),
    Taken(String),
    Answered(String),
    Lost,
}
impl Windows {
    fn forget(&mut self, label: &str) {
        self.listening.remove(label);
        for ask in self.asks.values_mut() {
            if matches!(ask, Ask::Of(window) | Ask::Taken(window) if window == label) {
                *ask = Ask::Lost;
            }
        }
    }
}
impl Waiting {
    fn page_started(&self, label: &str) {
        self.0.change(|windows| {
            windows.forget(label);
            windows.listening.insert(label.to_owned());
        });
    }
    pub fn forget(&self, label: &str) {
        self.0.change(|windows| windows.forget(label));
    }
    pub fn hears(&self, label: &str) -> bool {
        self.0.seen().listening.contains(label)
    }
    fn claim(&self, id: u64, label: &str) -> bool {
        self.0.change(|windows| {
            windows.listening.insert(label.to_owned());
            let asked = windows.asks.get_mut(&id).filter(|ask| **ask == Ask::Of(label.to_owned()));
            asked.map(|ask| *ask = Ask::Taken(label.to_owned())).is_some()
        })
    }
    fn answered(&self, id: u64, said: String) {
        self.0.change(|windows| {
            if let Some(ask @ Ask::Taken(_)) = windows.asks.get_mut(&id) {
                *ask = Ask::Answered(said);
            }
        });
    }
    fn taken_within(&self, id: u64, patience: Duration) -> bool {
        self.0.until(patience, |windows| !matches!(windows.asks.get(&id), Some(Ask::Of(_))));
        self.0.change(|windows| {
            if let Some(Ask::Of(silent)) = windows.asks.get(&id) {
                windows.listening.remove(silent);
                windows.asks.remove(&id);
            }
            matches!(windows.asks.get(&id), Some(Ask::Taken(_) | Ask::Answered(_)))
        })
    }
    fn answer_within(&self, id: u64, patience: Duration) -> Result<String, String> {
        self.0.until(patience, |windows| !matches!(windows.asks.get(&id), Some(Ask::Taken(_))));
        match self.0.change(|windows| windows.asks.remove(&id)) {
            Some(Ask::Answered(said)) => Ok(said),
            Some(Ask::Taken(_)) => Err("the window did not answer".to_owned()),
            _ => Err("the window reloaded before it answered: look before asking again".to_owned()),
        }
    }
    fn listener_within(
        &self,
        patience: Duration,
        open: impl Fn() -> Vec<String>,
    ) -> Option<String> {
        let mut found = None;
        self.0.until(patience, |windows| {
            found = open().into_iter().find(|one| windows.listening.contains(one));
            found.is_some()
        });
        found
    }
}
pub fn start(app: &AppHandle) {
    let Ok(listener) = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0))) else {
        return;
    };
    let Ok(address) = listener.local_addr() else {
        return;
    };
    let app = app.clone();
    let port = address.port();
    let _ = PORT.set(port);
    orden_base::lane::aside(move || {
        let Ok(kept) = remember(&app, port) else {
            return;
        };
        for stream in listener.incoming().flatten() {
            let Some(admitted) = Admitted::into(&OPEN) else {
                turn_away(&stream);
                continue;
            };
            let (app, kept) = (app.clone(), kept.clone());
            orden_base::lane::aside(move || {
                let _admitted = admitted;
                let _ = answer(&app, stream, &kept);
            });
        }
    });
}
struct Admitted(&'static AtomicUsize);
impl Admitted {
    fn into(open: &'static AtomicUsize) -> Option<Self> {
        let admitted = Self(open);
        (open.fetch_add(1, Ordering::SeqCst) < MOST_AT_ONCE).then_some(admitted)
    }
}
impl Drop for Admitted {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}
#[derive(Debug)]
pub struct Connection {
    stream: TcpStream,
    gone: AtomicBool,
}
impl Connection {
    pub fn over(stream: TcpStream) -> Arc<Self> {
        Arc::new(Self { stream, gone: AtomicBool::new(false) })
    }
    pub fn line(self: &Arc<Self>) -> Line {
        Line(Arc::downgrade(self))
    }
}
#[derive(Clone, Debug)]
pub struct Line(Weak<Connection>);
impl Line {
    pub fn gone(&self) -> bool {
        self.0.upgrade().is_none_or(|one| one.gone.load(Ordering::SeqCst))
    }
    pub fn watch(&self, tell: impl FnOnce() + Send + 'static) {
        let Some(one) = self.0.upgrade() else { return };
        orden_base::lane::aside(move || {
            let _ = one.stream.set_read_timeout(None);
            let _ = std::io::copy(&mut &one.stream, &mut std::io::sink());
            one.gone.store(true, Ordering::SeqCst);
            tell();
        });
    }
}
impl PartialEq for Line {
    fn eq(&self, other: &Self) -> bool {
        self.0.ptr_eq(&other.0)
    }
}
fn turn_away(stream: &TcpStream) {
    if stream.set_nonblocking(true).is_ok() {
        let _ = say(stream, 503, &refused("too many callers at once; ask again in a moment"));
    }
}
#[tauri::command]
pub fn automation_listening(window: tauri::Window, waiting: tauri::State<'_, Waiting>) {
    waiting.page_started(window.label());
}
#[tauri::command]
pub fn automation_claim(
    window: tauri::Window,
    waiting: tauri::State<'_, Waiting>,
    id: u64,
) -> bool {
    waiting.claim(id, window.label())
}
#[tauri::command]
pub fn automation_result(waiting: tauri::State<'_, Waiting>, id: u64, result: serde_json::Value) {
    waiting.answered(id, result.to_string());
}
fn remember(app: &AppHandle, port: u16) -> Result<Kept, String> {
    let dir = config_dir(app)?;
    made(&dir)?;
    let path = dir.join("automation.json");
    let held: Option<Kept> =
        fs::read_to_string(&path).ok().and_then(|text| serde_json::from_str(&text).ok());
    let kept = Kept {
        port,
        secret: match held.as_ref() {
            Some(one) if one.secret.len() == SECRET_BYTES * 2 => one.secret.clone(),
            _ => crate::grants::fresh_token()?,
        },
        eval: held.is_some_and(|one| one.eval),
        pid: std::process::id(),
    };
    let written = serde_json::to_string_pretty(&kept)
        .map_err(|error| format!("could not write the endpoint file: {error}"))?;
    write_privately(&path, written.as_bytes())?;
    Ok(kept)
}
fn answer(app: &AppHandle, stream: TcpStream, kept: &Kept) -> std::io::Result<()> {
    stream.set_read_timeout(Some(SLOWEST))?;
    stream.set_write_timeout(Some(SLOWEST))?;
    let connection = Connection::over(stream);
    let mut stream = &connection.stream;
    let (status, body) = match read_request(&mut stream, SLOWEST)? {
        Some(request) => said(admitted(app, &request, kept, connection.line())),
        None => (400, refused("that is not a request this endpoint reads")),
    };
    let told = say(stream, status, &body);
    stream.shutdown(Shutdown::Both).and(told)
}
type Refusal = (u16, String);
fn no<T>(status: u16, why: impl Into<String>) -> Result<T, Refusal> {
    Err((status, why.into()))
}
fn said(outcome: Result<String, Refusal>) -> (u16, String) {
    match outcome {
        Ok(text) => (200, text),
        Err((status, why)) => (status, refused(&why)),
    }
}
fn admitted(
    app: &AppHandle,
    request: &Request,
    kept: &Kept,
    line: Line,
) -> Result<String, Refusal> {
    if request.method != "POST" {
        return no(405, "this endpoint reads a POST");
    }
    if request.header("origin").is_some() {
        return no(403, "a page in a browser is not a caller here");
    }
    if !is_json(request.header("content-type")) {
        return no(415, "send JSON");
    }
    if !is_local(request.header("host"), kept.port) {
        return no(400, "that is not this endpoint's address");
    }
    let asked = serde_json::from_str::<Value>(&request.body);
    let thread = asked.as_ref().ok().and_then(|one| one.get("thread")?.as_str());
    let token = bearer(request.header("authorization"));
    let mut caller = if same_secret(token, &kept.secret) {
        Some(Caller::Reader)
    } else {
        token.and_then(|token| crate::caller_for(app, token, thread))
    };
    if let Some(Caller::Agent(grant)) = &mut caller {
        grant.line = Some(line);
    }
    match (caller, asked) {
        (None, _) => no(401, "that is not this installation's secret or an agent's token"),
        (_, Err(_)) => no(400, "that body is not JSON"),
        (Some(caller), Ok(asked)) => dispatched(app, &caller, asked, kept.eval),
    }
}
pub fn dispatch(app: &AppHandle, caller: &Caller, asked: Value, eval: bool) -> (u16, String) {
    said(dispatched(app, caller, asked, eval))
}
fn dispatched(
    app: &AppHandle,
    caller: &Caller,
    mut asked: Value,
    eval: bool,
) -> Result<String, Refusal> {
    let caller = &caller.sign(&mut asked).or_else(|why| no(500, why))?;
    if caller.withdrawn() {
        return no(401, "that token is withdrawn");
    }
    let _running = crate::running::begun(caller);
    let Some(verb) = asked.get("verb").and_then(Value::as_str).map(str::to_owned) else {
        return no(400, "say which verb");
    };
    crate::in_its_chat(caller, &verb).or_else(|why| no(403, why))?;
    let args = asked.get("args").cloned().unwrap_or_default();
    let session = crate::session_of(&asked);
    let by_the_crate = if [OUTSIDE_LIST, OUTSIDE_ASK].contains(&verb.as_str()) || is_outside(&verb)
    {
        Some(crate::outside(app, caller, &session, &verb, args.clone()))
    } else {
        named(&asked, &verb, &args).map(|read| match read {
            Ok(one) => crate::answer(app, caller, &session, one, args.clone()),
            Err(why) => bad(why),
        })
    };
    if let Some(answered) = by_the_crate {
        caller.ended(&answered);
        return Ok(serde_json::to_string(&answered).unwrap_or_else(|_| refused("no answer")));
    }
    if verb == "eval" && !eval {
        return no(403, "eval is off: set \"eval\": true in the endpoint file to turn it on");
    }
    crate::may_ask_the_window(caller, &verb).or_else(|why| no(403, why))?;
    let started = Instant::now();
    let patience = window_patience(&verb, &args);
    let outcome = ask_the_window_within(app, &asked, patience);
    if matches!(caller, Caller::Agent(_)) {
        let answered = match &outcome {
            Ok(text) => Answer::from_window(text),
            Err(reason) => failed(reason),
        };
        caller.ended(&answered);
        let tab = args.get("tab").and_then(Value::as_str);
        crate::logged(app, caller, &session, &verb, tab, args.clone(), &answered, started);
    }
    outcome.or_else(|why| no(503, why))
}
fn named(asked: &Value, verb: &str, args: &Value) -> Option<Result<Verb, String>> {
    let words = asked.get("rest").and_then(Value::as_array).is_some_and(|rest| !rest.is_empty());
    (!words).then(|| Verb::read(verb, args.clone())).flatten()
}
pub fn ask(app: &AppHandle, verb: &str, args: Value, patience: Duration) -> Result<Value, String> {
    let asked = serde_json::json!({ "verb": verb, "args": args, "rest": [] });
    match Answer::from_window(&ask_the_window_within(app, &asked, patience)?) {
        Answer::Ok { result, .. } => Ok(result),
        Answer::Error { message, .. } | Answer::NeedsApproval { summary: message, .. } => {
            Err(message)
        }
    }
}
pub fn agreed(app: &AppHandle, verb: &str, args: Value) -> bool {
    ask(app, verb, args, SOON).is_ok_and(|said| said.as_bool() == Some(true))
}
fn answering_order(app: &AppHandle) -> Vec<String> {
    let mut labels: Vec<String> = orden_base::labels::document_windows(app)
        .iter()
        .map(|one| one.label().to_owned())
        .collect();
    labels.sort_by_key(|one| (one != "main", one.clone()));
    labels
}
pub fn window_patience(verb: &str, args: &Value) -> Duration {
    PATIENCE + declared_wait(verb, args)
}
pub fn declared_wait(verb: &str, args: &Value) -> Duration {
    let waited = |name: &str, fallback: u64, most: u64| {
        let millis = match args.get(name) {
            None | Some(Value::Null) => fallback,
            Some(one) => one.as_u64().map_or(most, |one| one.clamp(1, most)),
        };
        Duration::from_millis(millis)
    };
    match verb {
        "ask_reader" => waited("wait_ms", 60_000, 120_000),
        "read_terminal" => TERMINAL_STARTING,
        "run_terminal" => TERMINAL_STARTING + waited("timeout_ms", 60_000, 600_000),
        "type_terminal" => TERMINAL_STARTING + waited("wait_ms", 2_000, 30_000),
        _ => Duration::ZERO,
    }
}
fn listening_patience(left: Duration) -> Duration {
    left.min(PATIENCE)
}
fn working_within(left: Duration) -> Duration {
    left.saturating_sub(DELIVERY.min(left / 4))
}
fn asking(id: u64, asked: &Value, deadline: Instant) -> Asking<'_> {
    let left = deadline.saturating_duration_since(Instant::now());
    Asking {
        id,
        within_ms: orden_base::clock::millis(working_within(left)),
        verb: &asked["verb"],
        args: &asked["args"],
        rest: &asked["rest"],
        agent: &asked["agent"],
        thread: &asked["thread"],
        call: serde_json::from_value(asked["call"].clone()).ok(),
    }
}
fn ask_the_window_within(
    app: &AppHandle,
    asked: &Value,
    patience: Duration,
) -> Result<String, String> {
    if orden_base::labels::document_windows(app).is_empty() {
        return Err("the app has no window open to ask".to_owned());
    }
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let waiting = app.state::<Waiting>();
    let deadline = Instant::now() + patience;
    let Some(window) =
        waiting.listener_within(listening_patience(patience), || answering_order(app))
    else {
        return Err("the window is not listening yet".to_owned());
    };
    let outcome = asked_of_one(
        &waiting,
        id,
        window,
        asked,
        deadline,
        || answering_order(app),
        |window, asked| {
            AUTOMATION
                .tell(app, window, asked)
                .map_err(|error| format!("the window could not be asked: {error}"))
        },
    )
    .and_then(|()| waiting.answer_within(id, deadline.saturating_duration_since(Instant::now())));
    waiting.0.change(|windows| windows.asks.remove(&id));
    outcome
}
fn asked_of_one(
    waiting: &Waiting,
    id: u64,
    first: String,
    asked: &Value,
    deadline: Instant,
    windows: impl Fn() -> Vec<String>,
    emit: impl Fn(&str, &Asking) -> Result<(), String>,
) -> Result<(), String> {
    let mut window = first;
    loop {
        waiting.0.change(|windows| windows.asks.insert(id, Ask::Of(window.clone())));
        emit(&window, &asking(id, asked, deadline))?;
        let left = deadline.saturating_duration_since(Instant::now());
        if waiting.taken_within(id, left.min(TAKES)) {
            return Ok(());
        }
        let left = deadline.saturating_duration_since(Instant::now());
        window = waiting
            .listener_within(listening_patience(left), &windows)
            .ok_or_else(|| "the window did not answer".to_owned())?;
    }
}
fn say(mut stream: &TcpStream, status: u16, body: &str) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status} {}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
        reason(status),
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}
fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        405 => "Method Not Allowed",
        415 => "Unsupported Media Type",
        _ => "Service Unavailable",
    }
}
fn refused(why: &str) -> String {
    serde_json::json!({ "error": why }).to_string()
}
struct Request {
    method: String,
    headers: Vec<(String, String)>,
    body: String,
}
impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(held, _)| held == name).map(|(_, value)| value.as_str())
    }
}
fn read_request(stream: &mut impl Read, within: Duration) -> std::io::Result<Option<Request>> {
    let deadline = Instant::now() + within;
    let mut bytes: Vec<u8> = Vec::new();
    let mut chunk = [0_u8; 8192];
    let mut scanned = 0;
    let ends = loop {
        if let Some(at) = find(&bytes[scanned..], b"\r\n\r\n") {
            break scanned + at;
        }
        scanned = bytes.len().saturating_sub(3);
        if bytes.len() > MOST_BYTES || Instant::now() > deadline {
            return Ok(None);
        }
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            return Ok(None);
        }
        bytes.extend_from_slice(&chunk[..read]);
    };
    let Some(mut request) = std::str::from_utf8(&bytes[..ends]).ok().and_then(parse_head) else {
        return Ok(None);
    };
    let length =
        request.header("content-length").and_then(|one| one.parse::<usize>().ok()).unwrap_or(0);
    if length > MOST_BYTES {
        return Ok(None);
    }
    let mut body = bytes[ends + 4..].to_vec();
    while body.len() < length {
        if Instant::now() > deadline {
            return Ok(None);
        }
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(length);
    Ok(String::from_utf8(body).ok().map(|body| {
        request.body = body;
        request
    }))
}
fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|one| one == needle)
}
fn parse_head(head: &str) -> Option<Request> {
    let mut lines = head.split("\r\n");
    let mut words = lines.next()?.split(' ');
    let method = words.next()?.to_owned();
    if method.is_empty() {
        return None;
    }
    words.next()?;
    words.next()?;
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_lowercase(), value.trim().to_owned()))
        .collect();
    Some(Request { method, headers, body: String::new() })
}
fn is_json(said: Option<&str>) -> bool {
    said.is_some_and(|one| one.trim().to_lowercase().starts_with("application/json"))
}
fn is_local(said: Option<&str>, port: u16) -> bool {
    said.is_some_and(|host| {
        ["127.0.0.1", "localhost", "[::1]"].iter().any(|name| host == format!("{name}:{port}"))
    })
}
fn bearer(said: Option<&str>) -> Option<&str> {
    let header = said?;
    header.strip_prefix("Bearer ").or_else(|| header.strip_prefix("bearer "))
}
fn same_secret(token: Option<&str>, secret: &str) -> bool {
    token.is_some_and(|token| crate::grants::same(token, secret))
}
#[cfg(test)]
mod tests {
    use super::*;
    use orden_base::words::hex;

    #[test]
    fn says_which_process_is_listening() {
        let text = serde_json::to_string(&Kept {
            port: 1234,
            secret: "a".repeat(SECRET_BYTES * 2),
            eval: false,
            pid: std::process::id(),
        })
        .expect("a kept endpoint is serialisable");
        let read: Kept = serde_json::from_str(&text).expect("and readable again");
        assert_eq!(read.pid, std::process::id());
        assert_eq!(read.port, 1234);
    }
    #[test]
    fn every_command_of_two_words_reaches_the_window_and_none_a_verb_of_its_first_word() {
        let table = include_str!("../../../../src/lib/automation/src/verbs.ts");
        let commands: Vec<_> = table
            .lines()
            .filter_map(|line| line.strip_prefix("  '")?.split_once("':")?.0.split_once('.'))
            .collect();
        assert!(commands.iter().filter(|(group, _)| *group == "files").count() >= 5);
        for (group, word) in commands {
            let asked = serde_json::json!({ "verb": group, "args": {}, "rest": [word] });
            assert!(named(&asked, group, &asked["args"]).is_none(), "{group} {word}");
        }
        assert!(named(&serde_json::json!({ "rest": [] }), "files", &Value::Null).is_some());
    }
    #[test]
    fn reads_a_file_written_without_one() {
        let read: Kept = serde_json::from_str(r#"{"port":9,"secret":"ab"}"#).expect("a Kept");
        assert_eq!(read.pid, 0);
        assert!(!read.eval);
    }
    #[test]
    fn reads_a_request_line_and_folds_the_header_names() {
        let head =
            parse_head("POST / HTTP/1.1\r\nContent-Type: application/json\r\nHost: 127.0.0.1:9")
                .expect("a request");
        assert_eq!(head.method, "POST");
        assert_eq!(
            head.headers,
            vec![
                ("content-type".to_string(), "application/json".to_string()),
                ("host".to_string(), "127.0.0.1:9".to_string()),
            ]
        );
    }
    #[test]
    fn refuses_anything_that_is_not_a_request_line() {
        assert!(parse_head("hello").is_none());
        assert!(parse_head("POST /").is_none());
        assert!(parse_head(" / HTTP/1.1").is_none());
    }
    #[test]
    fn finds_where_the_head_ends() {
        assert_eq!(find(b"ab\r\n\r\ncd", b"\r\n\r\n"), Some(2));
        assert_eq!(find(b"ab", b"\r\n\r\n"), None);
    }
    fn read(said: &[u8]) -> Option<Request> {
        read_request(&mut std::io::Cursor::new(said.to_vec()), SLOWEST)
            .expect("a cursor cannot fail")
    }
    struct Trickle(Duration);
    impl std::io::Read for Trickle {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            std::thread::sleep(self.0);
            buf[0] = b'a';
            Ok(1)
        }
    }
    #[test]
    fn a_caller_trickling_a_byte_at_a_time_is_let_go_when_its_time_is_up() {
        let started = Instant::now();
        let read = read_request(&mut Trickle(Duration::from_millis(2)), Duration::from_millis(100))
            .expect("a trickle cannot fail");
        assert!(read.is_none());
        assert!(started.elapsed() < Duration::from_secs(2));
    }
    #[test]
    fn no_more_callers_are_answered_at_once_than_the_endpoint_allows() {
        static OPEN: AtomicUsize = AtomicUsize::new(0);
        let mut held: Vec<Admitted> =
            (0..MOST_AT_ONCE).map(|_| Admitted::into(&OPEN).expect("room for one more")).collect();
        assert!(Admitted::into(&OPEN).is_none());
        drop(held.pop());
        let again = Admitted::into(&OPEN);
        assert!(again.is_some());
        drop(again);
        assert_eq!(OPEN.load(Ordering::SeqCst), MOST_AT_ONCE - 1);
    }
    #[test]
    fn reads_a_whole_request_off_the_wire() {
        let request = read(b"POST / HTTP/1.1\r\ncontent-type: application/json\r\ncontent-length: 16\r\n\r\n{\"verb\":\"open\"}\n")
            .expect("a request");
        assert_eq!(request.method, "POST");
        assert_eq!(request.header("content-type"), Some("application/json"));
        assert_eq!(request.body, "{\"verb\":\"open\"}\n");
    }
    #[test]
    fn anything_that_is_not_a_request_is_no_request() {
        assert!(read(b"").is_none());
        assert!(read(b"GET /\r\n").is_none());
        assert!(read(b"\x16\x03\x01\x02\x00\x01\x00").is_none());
    }
    #[test]
    fn a_head_that_never_ends_is_refused_without_being_read_twice() {
        let started = std::time::Instant::now();
        assert!(read(&vec![b'a'; MOST_BYTES + 1]).is_none());
        let spent = started.elapsed();
        assert!(spent.as_secs() < 5, "{spent:?} for a head of 8 MB");
    }
    #[test]
    fn a_body_longer_than_a_note_is_not_read_at_all() {
        let said = format!("POST / HTTP/1.1\r\ncontent-length: {}\r\n\r\n", MOST_BYTES + 1);
        assert!(read(said.as_bytes()).is_none());
    }
    #[test]
    fn a_body_shorter_than_it_said_is_what_arrived() {
        let request =
            read(b"POST / HTTP/1.1\r\ncontent-length: 99\r\n\r\n{\"verb\"").expect("a request");
        assert_eq!(request.body, "{\"verb\"");
    }
    #[test]
    fn a_body_longer_than_it_said_is_cut_where_it_said() {
        let request = read(b"POST / HTTP/1.1\r\ncontent-length: 2\r\n\r\n{}POST /").expect("one");
        assert_eq!(request.body, "{}");
    }
    #[test]
    fn a_body_that_is_not_text_is_no_request() {
        assert!(read(b"POST / HTTP/1.1\r\ncontent-length: 2\r\n\r\n\xff\xfe").is_none());
    }
    #[test]
    fn only_json_is_a_body_it_reads() {
        assert!(is_json(Some("application/json")));
        assert!(is_json(Some("Application/JSON; charset=utf-8")));
        assert!(!is_json(Some("text/plain")));
        assert!(!is_json(Some("application/x-www-form-urlencoded")));
        assert!(!is_json(Some("multipart/form-data")));
        assert!(!is_json(None));
    }
    #[test]
    fn only_this_endpoints_own_address_is_its_address() {
        assert!(is_local(Some("127.0.0.1:1500"), 1500));
        assert!(is_local(Some("localhost:1500"), 1500));
        assert!(!is_local(Some("notes.example.com:1500"), 1500));
        assert!(!is_local(Some("127.0.0.1:1501"), 1500));
        assert!(!is_local(None, 1500));
    }
    #[test]
    fn only_the_secret_itself_gets_in() {
        let secret = hex(&[7_u8; SECRET_BYTES]);
        let gets_in = |said: &str| same_secret(bearer(Some(said)), &secret);
        assert!(gets_in(&format!("Bearer {secret}")) && gets_in(&format!("bearer {secret}")));
        assert!(!gets_in(&secret) && !gets_in("Bearer ") && !gets_in(&format!("Bearer {secret}x")));
        assert!(!same_secret(None, &secret));
        assert!(!gets_in(&format!("Bearer {}", hex(&[8_u8; SECRET_BYTES]))));
    }
    #[test]
    fn every_status_it_answers_with_has_a_word() {
        for status in [200_u16, 400, 401, 403, 405, 415, 503] {
            assert!(!reason(status).is_empty());
        }
        assert_eq!(reason(200), "OK");
    }
    #[test]
    fn a_refusal_is_json_with_the_reason_in_it() {
        assert_eq!(refused("no"), r#"{"error":"no"}"#);
        assert_eq!(refused(r#"say "yes""#), r#"{"error":"say \"yes\""}"#);
    }
    #[test]
    fn a_request_before_the_window_listens_waits_for_it() {
        const LONG: Duration = Duration::from_secs(30);
        let open = || vec!["main".to_owned()];
        let waiting = std::sync::Arc::new(Waiting::default());
        assert!(waiting.listener_within(std::time::Duration::from_millis(10), open).is_none());
        let asking = waiting.clone();
        let (looks, looked) = std::sync::mpsc::channel();
        let asked = orden_base::lane::beside(move || {
            asking.listener_within(LONG, || {
                looks.send(()).expect("the test");
                open()
            })
        });
        looked.recv().expect("a look");
        let listened = Instant::now();
        waiting.page_started("main");
        assert_eq!(asked.join().as_deref(), Some("main"));
        assert!(listened.elapsed() < LONG / 2, "not woken");
        assert_eq!(
            waiting.listener_within(std::time::Duration::ZERO, open).as_deref(),
            Some("main")
        );
    }
    fn asked(waiting: &Waiting, id: u64) {
        waiting.0.change(|windows| windows.asks.insert(id, Ask::Of("main".to_owned())));
    }
    #[test]
    fn a_request_is_taken_once_by_the_window_it_is_asked_of() {
        let waiting = Waiting::default();
        asked(&waiting, 7);
        assert!(!waiting.claim(7, "orden-2"));
        assert!(waiting.claim(7, "main"));
        assert!(!waiting.claim(7, "main"));
        assert!(waiting.taken_within(7, Duration::ZERO), "taken in time");
        asked(&waiting, 8);
        assert!(!waiting.taken_within(8, Duration::ZERO), "still asked");
        assert!(!waiting.hears("main"));
        assert!(!waiting.claim(8, "main"), "too late");
        assert!(waiting.hears("main"), "but alive");
    }
    #[test]
    fn a_verb_that_waits_is_waited_for_past_the_longest_wait_it_takes() {
        let patience = |verb: &str, args: serde_json::Value| window_patience(verb, &args);
        assert_eq!(patience("read_note", serde_json::json!({})), PATIENCE);
        assert!(patience("ask_reader", serde_json::json!({})) > Duration::from_secs(60));
        for asked in [120_000, 999_999] {
            let args = serde_json::json!({ "wait_ms": asked });
            assert!(patience("ask_reader", args) > Duration::from_secs(120));
        }
        let args = serde_json::json!({ "timeout_ms": 600_000, "tab": "t1" });
        assert!(patience("run_terminal", args) > Duration::from_secs(600 + 90));
        let args = serde_json::json!({ "timeout_ms": "600000" });
        assert!(patience("run_terminal", args) > Duration::from_secs(600));
        let args = serde_json::json!({ "wait_ms": 30_000 });
        assert!(patience("type_terminal", args) > Duration::from_secs(30 + 90));
        let started_and_connected = Duration::from_secs(5 + 60);
        assert!(
            patience("read_terminal", serde_json::json!({})) > PATIENCE + started_and_connected
        );
    }
    #[test]
    fn a_window_that_is_not_listening_is_not_waited_for_as_long_as_its_answer() {
        let args = serde_json::json!({ "timeout_ms": 600_000 });
        let answer = window_patience("run_terminal", &args);
        assert!(answer > PATIENCE + TERMINAL_STARTING);
        assert_eq!(listening_patience(answer), PATIENCE);
        let left = Duration::from_secs(3);
        assert_eq!(listening_patience(left), left);
    }
    #[test]
    fn an_edit_waiting_on_a_typing_reader_answers_before_the_window_is_given_up_on() {
        let edit = include_str!("../../../../src/lib/agent-docs/src/edit.ts");
        assert!(edit.contains("export const PATIENCE = 20_000\n"));
        let desk = include_str!("../../../../src/lib/agent-docs/src/desk.ts");
        assert!(desk.contains("export const TYPING = 2000\n"));
        let tried = include_str!("../../../../src/lib/agent-docs/src/edit.test.ts");
        assert!(tried.contains("const ENDPOINT_PATIENCE = 30_000\nconst DELIVERY = 5000\n"));
        assert_eq!(PATIENCE, Duration::from_secs(30));
        assert_eq!(DELIVERY, Duration::from_secs(5));
        let waits_out_the_reader = Duration::from_secs(20 + 2);
        assert!(waits_out_the_reader + DELIVERY < PATIENCE);
    }
    #[test]
    fn the_window_is_told_how_long_it_has_to_answer_with_time_left_to_carry_it_back() {
        use orden_base::clock::millis;
        let asked = serde_json::json!({ "verb": "append_note", "within_ms": 999_999_999 });
        let within_of = |left| asking(1, &asked, Instant::now() + left).within_ms;
        let within = within_of(PATIENCE);
        let answered_by = millis(PATIENCE) - millis(DELIVERY);
        assert!(within <= answered_by);
        assert!(within > answered_by - 1000);
        let within = within_of(Duration::from_secs(2));
        assert!(within > 1000 && within <= 1500, "{within}");
        assert_eq!(within_of(Duration::ZERO), 0);
    }
    #[test]
    fn the_window_stops_its_work_before_the_answer_is_too_late_to_carry_back() {
        let start = include_str!("../../../../src/lib/automation/src/start.ts");
        assert!(start.contains("answeredWithin(caller, asked.within_ms"));
        let life = include_str!("../../../../src/lib/automation/src/life.ts");
        assert!(life.contains("\nconst LAST_WORD = 1000\n"));
        let last_word = Duration::from_secs(1);
        assert!(last_word < DELIVERY / 2);
        assert_eq!(DELIVERY, Duration::from_secs(5));
    }
    #[test]
    fn the_waits_are_the_ones_the_window_verbs_take() {
        let run = include_str!("../../../../src/lib/terminal/src/agent/run.ts");
        assert!(run.contains("const WAIT = 60_000\nconst MOST_WAIT = 600_000\n"));
        let tab = include_str!("../../../../src/lib/terminal/src/agent/tab.ts");
        assert!(tab.contains("const WAIT = 2000\nconst MOST_WAIT = 30_000\n"));
        assert!(tab.contains("const RUN_WAIT = 60_000\nconst MOST_RUN_WAIT = 120_000\n"));
        for starting in
            ["const STARTING = 5000", "const PROMPT_WAIT = 20_000", "const CONNECTING = 60_000"]
        {
            assert!(tab.contains(starting), "{starting}");
        }
    }
    #[test]
    fn a_taken_request_ends_by_its_answer_or_by_its_page_going() {
        let waiting = Waiting::default();
        let taken = |id| {
            asked(&waiting, id);
            assert!(waiting.claim(id, "main"));
        };
        let ended = |id| waiting.answer_within(id, Duration::ZERO);
        taken(0);
        assert!(ended(0).expect_err("no answer").contains("did not answer"));
        taken(1);
        waiting.answered(1, "said".to_owned());
        assert_eq!(ended(1).as_deref(), Ok("said"));
        for goes in [Waiting::forget as fn(&Waiting, &str), Waiting::page_started] {
            taken(2);
            goes(&waiting, "main");
            waiting.answered(2, "late".to_owned());
            assert!(ended(2).expect_err("no answer").contains("reloaded"));
        }
    }
    #[test]
    fn a_window_that_reloads_before_it_takes_a_request_is_asked_again_and_still_heard() {
        let waiting = Waiting::default();
        waiting.page_started("main");
        let asks = AtomicUsize::new(0);
        let asked = serde_json::json!({ "verb": "eval" });
        let taken = asked_of_one(
            &waiting,
            1,
            "main".to_owned(),
            &asked,
            Instant::now() + Duration::from_secs(10),
            || vec!["main".to_owned()],
            |window, _| {
                if asks.fetch_add(1, Ordering::SeqCst) == 0 {
                    waiting.page_started(window);
                } else {
                    waiting.claim(1, window);
                }
                Ok(())
            },
        );
        assert_eq!(taken, Ok(()));
        assert_eq!(asks.load(Ordering::SeqCst), 2);
        assert!(waiting.hears("main"));
    }
    #[test]
    fn a_window_that_does_not_listen_is_passed_over_for_one_that_does() {
        let open = || vec!["main".to_owned(), "orden-2".to_owned(), "orden-3".to_owned()];
        let waiting = Waiting::default();
        let now = std::time::Duration::ZERO;
        waiting.page_started("orden-2");
        assert_eq!(waiting.listener_within(now, open).as_deref(), Some("orden-2"));
        waiting.page_started("main");
        assert_eq!(waiting.listener_within(now, open).as_deref(), Some("main"));
        waiting.forget("main");
        assert!(!waiting.hears("main"));
        assert_eq!(waiting.listener_within(now, open).as_deref(), Some("orden-2"));
        assert_eq!(waiting.listener_within(now, || vec!["main".to_owned()]).as_deref(), None);
    }
}
