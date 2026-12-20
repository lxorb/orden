use orden_base::Held as _;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::Manager as _;
use tauri::{AppHandle, Emitter, Webview};

mod exit;
pub mod freeze;
mod load;
mod native;
mod panics;
mod renderer;
mod report;
mod stacks;

use report::{App, Facts, Report, System};

const FOLDER: &str = "crash-reports";
const TOLD: &str = "orden://crash-report";
const CLAIM: Duration = Duration::from_secs(120);
const MOST_JS: usize = 10;
const MOST_PAGE_INVARIANTS: usize = 10;
const INVARIANT: &str = "invariant";
const ALIVE_EVERY: Duration = Duration::from_secs(30);
const DRILL: &str = "ORDEN_CRASH_DRILL";
const QUIET: [&str; 4] = ["write_log", "crash_alive", "crash_context", "crash_reports_waiting"];
static APP: OnceLock<AppHandle> = OnceLock::new();
static CLAIMED: Mutex<Option<HashMap<String, Instant>>> = Mutex::new(None);
static JS_SEEN: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static PAGE_INVARIANTS_SEEN: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static ALIVE_AT: Mutex<Option<Instant>> = Mutex::new(None);
static REFUSED: Mutex<u64> = Mutex::new(0);
pub struct Engine {
    pub watch_page: fn(&AppHandle, &str),
    pub page_stack: fn(&AppHandle, &str) -> Option<String>,
    pub waits_refused: fn() -> u64,
}
static ENGINE: OnceLock<Engine> = OnceLock::new();
pub fn hand_engine(engine: Engine) {
    let _ = ENGINE.set(engine);
}
pub fn page_shown(label: &str) -> bool {
    renderer::shown(label)
}
pub fn page_stack(label: &str) -> Option<String> {
    (ENGINE.get()?.page_stack)(APP.get()?, label)
}
fn watch_page(app: &AppHandle, label: &str) {
    let Some(engine) = ENGINE.get() else { return };
    let (app, label, watch) = (app.clone(), label.to_owned(), engine.watch_page);
    let _ = std::thread::Builder::new()
        .name("page watch".to_owned())
        .spawn(move || watch(&app, &label));
}
fn said_refused() {
    let (Some(engine), Some(app)) = (ENGINE.get(), APP.get()) else { return };
    let now = (engine.waits_refused)();
    let mut said = REFUSED.held();
    if now > *said {
        orden_base::logs::say(
            app,
            "warn",
            &format!(
                "stall: {} waits of the window's thread on itself were refused, {now} in all",
                now - *said
            ),
        );
        *said = now;
    }
}
fn dir() -> Option<PathBuf> {
    report::facts().map(|facts| facts.dir.clone())
}
pub fn start(app: &AppHandle) {
    let Ok(logs) = orden_base::paths::log_dir(app) else {
        return;
    };
    let _ = APP.set(app.clone());
    let dir = logs.join(FOLDER);
    let _ = orden_base::paths::made(&dir);
    let version = app.package_info().version.to_string();
    report::settle(Facts {
        dir: dir.clone(),
        log: logs.join(orden_base::logs::FILE),
        app: App { version: version.clone(), channel: String::new(), build: "desktop".to_owned() },
        system: System {
            os: std::env::consts::OS.to_owned(),
            os_version: tauri_plugin_os::version().to_string(),
            arch: std::env::consts::ARCH.to_owned(),
            engine: engine(app),
        },
    });
    stacks::start();
    stacks::mark_main();
    panics::install();
    orden_base::invariant::reported_by(|name| {
        let _ = invariants().send(name);
    });
    native::install(&dir, &version);
    let before =
        exit::Before { last: exit::read(&dir), booted: exit::booted(), version: version.clone() };
    for report in exit::after_last_run(&dir, &before) {
        let _ = report::keep_in(&dir, &report, false);
    }
    exit::begin(&dir, &version);
}
fn engine(app: &AppHandle) -> String {
    format!("CEF {}", app.webview_version().unwrap_or_default())
}
fn told() {
    if let Some(app) = APP.get() {
        let _ = app.emit(TOLD, ());
    }
}
pub fn crumb(command: &str) {
    if !QUIET.contains(&command) {
        report::crumb(command);
    }
}
pub fn tick(window_answers: bool) {
    renderer::look(window_answers);
    let mut alive = ALIVE_AT.held();
    if alive.is_none_or(|at| at.elapsed() >= ALIVE_EVERY) {
        *alive = Some(Instant::now());
        drop(alive);
        exit::alive();
        said_refused();
    }
}
pub fn ended_well() {
    exit::ended_well();
}
pub fn end_within(within: Duration, last_words: impl FnOnce() + Send + 'static) {
    let (kept, never) = std::sync::mpsc::channel::<()>();
    let _ = std::thread::Builder::new().name("quit-bound".into()).spawn(move || {
        let _ = never.recv_timeout(within);
        last_words();
        drop(kept);
        native::end_now();
    });
}
#[cfg(unix)]
pub use native::{asked_to_end, ignore_asks_to_end};
pub fn window_gone(label: &str) {
    renderer::gone(label);
    if let Some(seen) = PAGES_SEEN.held().as_mut() {
        seen.remove(label);
    }
    report::windows(renderer_count());
}
fn renderer_count() -> usize {
    PAGES_SEEN.held().as_ref().map_or(0, HashSet::len)
}
static PAGES_SEEN: Mutex<Option<HashSet<String>>> = Mutex::new(None);
fn whose(label: &str) -> &'static str {
    if label == "main" {
        "The window’s"
    } else {
        "A window’s"
    }
}
struct Ended {
    whose: &'static str,
    why: &'static str,
    doing: Option<String>,
    at: u64,
}
const OUTLIVED: Duration = Duration::from_secs(2);
fn ends() -> &'static std::sync::mpsc::Sender<Ended> {
    static ENDS: OnceLock<std::sync::mpsc::Sender<Ended>> = OnceLock::new();
    ENDS.get_or_init(|| orden_base::lane::lane(ended_report))
}
fn invariants() -> &'static std::sync::mpsc::Sender<&'static str> {
    static INVARIANTS: OnceLock<std::sync::mpsc::Sender<&'static str>> = OnceLock::new();
    INVARIANTS.get_or_init(|| {
        orden_base::lane::lane(|name| report::keep_now(&invariant_report(name), false))
    })
}
fn ended_report(ended: Ended) {
    std::thread::sleep(OUTLIVED);
    report::keep_now(&ended_page(ended), false);
}
fn ended_page(ended: Ended) -> Report {
    let mut report = report::fresh("engine", &format!("{} page ended", ended.whose));
    report.at = ended.at;
    report.process = Some("renderer".to_owned());
    report.reason = Some(ended.why.to_owned());
    report.doing = ended.doing;
    report
}
pub fn page_ended(label: &str, why: &'static str) {
    let at = orden_base::clock::now();
    let _ = ends().send(Ended { whose: whose(label), why, doing: crate::stall::doing_now(), at });
}
fn claimed(id: &str) -> bool {
    let mut held = CLAIMED.held();
    let claims = held.get_or_insert_with(HashMap::new);
    claims.retain(|_, at| at.elapsed() < CLAIM);
    if claims.contains_key(id) {
        return true;
    }
    claims.insert(id.to_owned(), Instant::now());
    false
}
fn unclaimed(id: &str) {
    if let Some(claims) = CLAIMED.held().as_mut() {
        claims.remove(id);
    }
}
#[tauri::command(async)]
pub fn crash_reports_waiting() -> Vec<Report> {
    let Some(dir) = dir() else {
        return Vec::new();
    };
    to_send(&dir).into_iter().filter(|one| !claimed(&one.id)).collect()
}
pub fn to_send(dir: &std::path::Path) -> Vec<Report> {
    report::waiting_in(dir).into_iter().filter(|one| one.kind != INVARIANT).collect()
}
#[tauri::command(async)]
pub fn crash_hang_ended() -> bool {
    dir().is_some_and(|dir| report::waiting_in(&dir).iter().any(ended_hung))
}
fn ended_hung(report: &Report) -> bool {
    report.killed == Some(true) && matches!(report.kind.as_str(), "freeze" | "engine")
}
#[tauri::command(async)]
pub fn crash_report_sent(id: String) -> Result<(), String> {
    let dir = dir().ok_or_else(|| "crash reports are not kept here".to_owned())?;
    report::drop_in(&dir, &id)?;
    unclaimed(&id);
    Ok(())
}
#[tauri::command(async)]
pub fn crash_report_unsent(id: String) {
    unclaimed(&id);
}
fn first_seen(seen: &Mutex<Option<HashSet<String>>>, most: usize, said: String) -> bool {
    let mut held = seen.held();
    let seen = held.get_or_insert_with(HashSet::new);
    seen.len() < most && seen.insert(said)
}
pub fn js_report(message: &str, stack: &str) -> Option<Report> {
    let first = message.lines().next().unwrap_or_default().trim();
    if first.is_empty() || !first_seen(&JS_SEEN, MOST_JS, first.chars().take(160).collect()) {
        return None;
    }
    let mut report = report::fresh("js", first);
    report.stack = Some(stack.chars().take(16 * 1024).collect());
    report.doing = crate::stall::doing_now();
    Some(report)
}
#[tauri::command(async)]
pub fn crash_report_js(message: String, stack: String) {
    if let Some(report) = js_report(&message, &stack) {
        report::keep(&report, false);
    }
}
pub fn invariant_report(name: &str) -> Report {
    report::fresh(INVARIANT, name)
}
pub fn page_invariant_report(name: &str) -> Option<Report> {
    let plain: String =
        name.chars().filter(|one| one.is_alphanumeric() || " .,_'-".contains(*one)).collect();
    let name: String = plain.trim().chars().take(200).collect();
    let first =
        !name.is_empty() && first_seen(&PAGE_INVARIANTS_SEEN, MOST_PAGE_INVARIANTS, name.clone());
    first.then(|| invariant_report(&name))
}
#[tauri::command(async)]
pub fn crash_report_invariant(name: String) {
    if let Some(report) = page_invariant_report(&name) {
        report::keep(&report, false);
    }
}
#[tauri::command(async)]
pub fn crash_alive(webview: Webview, visible: bool) {
    let label = webview.label().to_owned();
    let fresh = PAGES_SEEN.held().get_or_insert_with(HashSet::new).insert(label.clone());
    if fresh {
        report::windows(renderer_count());
        watch_page(webview.app_handle(), &label);
    }
    renderer::heard(&label, whose(&label), visible);
}
#[tauri::command(async)]
pub fn crash_context(kinds: BTreeMap<String, u32>) {
    report::shape(
        kinds
            .into_iter()
            .filter(|(kind, _)| {
                kind.len() <= 24 && kind.chars().all(|one| one.is_ascii_lowercase() || one == '-')
            })
            .take(32)
            .collect(),
    );
}
#[tauri::command(async)]
pub fn crash_leaving() {
    exit::leaving();
}
#[tauri::command(async)]
pub fn crash_drill(app: AppHandle, webview: Webview, what: String) -> Result<(), String> {
    if std::env::var_os(DRILL).is_none_or(|said| said.is_empty() || said == "0") {
        return Err(format!("set {DRILL}=1 to drill crashes"));
    }
    match what.as_str() {
        "panic" => panic!("a crash drill asked for a panic"),
        "crash" => {
            drilled_crash();
            Ok(())
        }
        "freeze" => app.run_on_main_thread(drilled_freeze).map_err(|error| error.to_string()),
        "hang" => webview
            .eval("{const end = Date.now() + 20000; while (Date.now() < end) {}}")
            .map_err(|error| error.to_string()),
        _ => Err(format!("no drill named {what}")),
    }
}
fn drilled_freeze() {
    let end = Instant::now() + Duration::from_secs(15);
    while Instant::now() < end {
        std::hint::spin_loop();
    }
}
#[allow(unsafe_code)]
fn drilled_crash() {
    unsafe {
        std::hint::black_box(std::ptr::null_mut::<u8>()).write_volatile(1);
    }
}
#[cfg(test)]
mod tests {
    use super::report::Report;
    use super::{ended_hung, ended_page, js_report, whose, Ended};

    #[test]
    fn a_page_that_ended_says_why_and_when_it_ended() {
        let ended = Ended { whose: whose("main"), why: "killed", doing: None, at: 7 };
        let report = ended_page(ended);
        assert_eq!(report.summary, "The window’s page ended");
        assert_eq!(report.reason.as_deref(), Some("killed"));
        assert_eq!(report.process.as_deref(), Some("renderer"));
        assert_eq!(report.at, 7);
        let other = ended_page(Ended { whose: whose("web-1"), why: "crashed", doing: None, at: 8 });
        assert_eq!(other.summary, "A window’s page ended");
    }

    #[test]
    fn only_a_hang_that_was_ended_from_outside_is_asked_about() {
        let one = |kind: &str, killed: Option<bool>| Report {
            kind: kind.to_owned(),
            killed,
            ..Report::default()
        };
        assert!(ended_hung(&one("freeze", Some(true))));
        assert!(ended_hung(&one("engine", Some(true))));
        assert!(!ended_hung(&one("freeze", Some(false))));
        assert!(!ended_hung(&one("panic", Some(true))));
        assert!(!ended_hung(&one("exit", None)));
    }
    #[test]
    fn a_js_error_is_reported_once_and_only_so_many_are() {
        let first = js_report("TypeError: x is undefined\nmore", "at a (index-AbC.js:1:2)")
            .expect("a report");
        assert_eq!(first.kind, "js");
        assert_eq!(first.summary, "TypeError: x is undefined");
        assert!(js_report("TypeError: x is undefined", "").is_none());
        for index in 0..20 {
            let _ = js_report(&format!("Error {index}"), "");
        }
        assert!(js_report("Error at the end", "").is_none());
    }
}
