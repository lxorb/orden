use std::fmt::Write as _;
use std::fs;
use std::io::Write as _;
use std::path::PathBuf;
use std::sync::{Condvar, LazyLock, Mutex, OnceLock, PoisonError};
use std::time::{Duration, Instant};
use tauri::AppHandle;

use crate::clock;
use crate::paths::log_dir;

const SWITCH: &str = "ORDEN_TRACE_STARTUP";
const FILE: &str = "startup-trace.log";
const MAX_BYTES: u64 = 512 * 1024;
const COLUMN: usize = 34;
static ON: LazyLock<bool> = LazyLock::new(|| {
    std::env::var_os(SWITCH).is_some_and(|value| !value.is_empty() && value != "0")
});
static STARTED: LazyLock<(Instant, u64)> = LazyLock::new(|| (Instant::now(), clock::now()));
static BEFORE: LazyLock<Duration> = LazyLock::new(|| before_main().unwrap_or(Duration::ZERO));
static MARKS: Mutex<Vec<Mark>> = Mutex::new(Vec::new());
static FOLLOWED: OnceLock<PathBuf> = OnceLock::new();
static LAUNCHED: Launched = Launched::new();
struct Launched {
    at: Mutex<Option<Instant>>,
    told: Condvar,
}
impl Launched {
    const fn new() -> Self {
        Self { at: Mutex::new(None), told: Condvar::new() }
    }
    fn set(&self, at: Instant) {
        let mut held = self.at.lock().unwrap_or_else(PoisonError::into_inner);
        if held.is_none() {
            *held = Some(at);
            self.told.notify_all();
        }
    }
    fn wait(&self, patience: Duration) -> Option<Instant> {
        let held = self.at.lock().unwrap_or_else(PoisonError::into_inner);
        let (held, _) = self
            .told
            .wait_timeout_while(held, patience, |at| at.is_none())
            .unwrap_or_else(PoisonError::into_inner);
        *held
    }
}
pub fn after_launch(after: Duration, most: Duration) -> bool {
    let Some(at) = LAUNCHED.wait(most.saturating_sub(STARTED.0.elapsed())) else {
        return false;
    };
    if let Some(left) = (at + after).checked_duration_since(Instant::now()) {
        std::thread::sleep(left);
    }
    true
}
struct Mark {
    step: String,
    at: Duration,
    cpu: Option<Duration>,
}
#[derive(serde::Deserialize)]
pub struct Said {
    step: String,
    at: f64,
}
pub fn begin() {
    let _ = *STARTED;
    if *BEFORE > Duration::ZERO {
        push("windows, before our first line", *BEFORE);
    }
    mark("app starting");
}
pub fn on() -> bool {
    *ON
}
#[cfg(desktop)]
pub fn follow(identifier: &str) {
    if !on() && !identifier.split('.').any(|part| part == "probe") {
        return;
    }
    let Some(dir) = dirs::config_dir().map(|one| one.join(identifier)) else { return };
    let Ok(marks) = MARKS.lock() else { return };
    let mut so_far = String::new();
    for one in &*marks {
        let _ = writeln!(so_far, "{}", one.step);
    }
    let path = dir.join("startup-steps.log");
    if fs::create_dir_all(&dir).is_ok() && fs::write(&path, so_far).is_ok() {
        let _ = FOLLOWED.set(path);
    }
}
pub fn mark(step: &str) {
    push(step, along());
}
fn along() -> Duration {
    BEFORE.saturating_add(STARTED.0.elapsed())
}
pub fn write(app: &AppHandle) {
    if !on() {
        return;
    }
    let Ok(path) = file(app) else { return };
    if fs::metadata(&path).map_or(0, |one| one.len()) > MAX_BYTES {
        let _ = fs::remove_file(&path);
    }
    let written = {
        let Ok(marks) = MARKS.lock() else { return };
        let version = app.package_info().version.to_string();
        format!("{}{}", page(&marks, &version), line(&marks, &version))
    };
    let Ok(mut out) = fs::OpenOptions::new().create(true).append(true).open(&path) else {
        return;
    };
    let _ = out.write_all(written.as_bytes());
}
fn file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(log_dir(app)?.join(FILE))
}
fn page(marks: &[Mark], version: &str) -> String {
    let mut out = format!("\n=== Orden {} launched {} ===\n", version, STARTED.1);
    let mut last = Duration::ZERO;
    let mut spent_by = Duration::ZERO;
    for mark in marks {
        let step = mark.step.chars().take(COLUMN).collect::<String>();
        let since = mark.at.saturating_sub(last);
        let spent = match mark.cpu {
            Some(now) => {
                let over = now.saturating_sub(spent_by);
                spent_by = now;
                format!("{:>8.1} cpu", millis(over))
            }
            None => " ".repeat(12),
        };
        let _ = writeln!(
            out,
            "{step:<COLUMN$} {:>9.1} ms  +{:>8.1} ms  {spent}",
            millis(mark.at),
            millis(since)
        );
        last = mark.at;
    }
    out
}
fn line(marks: &[Mark], version: &str) -> String {
    let mut out = format!("{{\"orden\":\"{}\",\"launched\":{},\"steps\":[", version, STARTED.1);
    for (index, mark) in marks.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        let step = mark.step.replace(['\\', '"'], " ");
        let _ = write!(out, "{{\"step\":\"{step}\",\"at\":{:.1}", millis(mark.at));
        if let Some(over) = mark.cpu {
            let _ = write!(out, ",\"cpu\":{:.1}", millis(over));
        }
        out.push('}');
    }
    out.push_str("]}\n");
    out
}
fn millis(span: Duration) -> f64 {
    span.as_secs_f64() * 1000.0
}
fn push(step: &str, at: Duration) {
    push_with(step, at, cpu());
}
fn push_with(step: &str, at: Duration, cpu: Option<Duration>) {
    let Ok(mut marks) = MARKS.lock() else { return };
    let mark = Mark { step: step.to_owned(), at, cpu };
    let place = marks.partition_point(|held| held.at <= mark.at);
    if let Some(path) = FOLLOWED.get() {
        if let Ok(mut out) = fs::OpenOptions::new().append(true).open(path) {
            let _ = writeln!(out, "{}", mark.step);
        }
    }
    marks.insert(place, mark);
}
#[tauri::command(async)]
pub fn trace_startup(app: AppHandle, origin: f64, steps: Vec<Said>, facts: Option<String>) {
    LAUNCHED.set(Instant::now());
    let shift = offset(origin);
    for said in steps {
        let at = span_of(said.at);
        let at = at.saturating_add(shift).saturating_add(*BEFORE);
        push_with(&format!("window: {}", said.step), at, None);
    }
    let told = MARKS.lock().ok().map(|marks| said(&marks, facts.as_deref()));
    if let Some(told) = told {
        crate::logs::say(&app, "info", &told);
    }
    write(&app);
}
const SAID: [(&str, &str); 7] = [
    ("windows, before our first line", "windows"),
    ("window shown", "window"),
    ("window: page requested", "page"),
    ("window: shell painted", "shell"),
    ("window: first frame painted", "first frame"),
    ("window: active tab painted", "tab"),
    ("window: launch order finished", "done"),
];
fn said(marks: &[Mark], facts: Option<&str>) -> String {
    let mut out = String::from("launch:");
    let mut first = true;
    for (step, word) in SAID {
        let Some(mark) = marks.iter().find(|one| one.step == step) else {
            continue;
        };
        let _ = write!(out, "{} {word} {:.0}", if first { "" } else { "," }, millis(mark.at));
        first = false;
    }
    out.push_str(" ms");
    if let Some(facts) = facts.map(plain).filter(|one| !one.is_empty()) {
        let _ = write!(out, "; {facts}");
    }
    out
}
fn plain(facts: &str) -> String {
    facts
        .chars()
        .filter(|one| one.is_ascii_alphanumeric() || matches!(one, ' ' | ','))
        .take(160)
        .collect()
}
fn offset(origin: f64) -> Duration {
    if !origin.is_finite() || origin <= 0.0 {
        return Duration::ZERO;
    }
    span_of(origin - millis_since_epoch())
}
fn span_of(millis: f64) -> Duration {
    Duration::try_from_secs_f64(millis.max(0.0) / 1000.0).unwrap_or(Duration::ZERO)
}
fn millis_since_epoch() -> f64 {
    #[allow(clippy::cast_precision_loss)]
    {
        STARTED.1 as f64
    }
}
#[cfg(windows)]
fn process_ticks() -> Option<[u64; 4]> {
    use windows::Win32::Foundation::FILETIME;
    use windows::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};

    let mut times = [FILETIME::default(); 4];
    let [created, exited, kernel, user] = &mut times;
    #[allow(unsafe_code)]
    unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            std::ptr::from_mut(created),
            std::ptr::from_mut(exited),
            std::ptr::from_mut(kernel),
            std::ptr::from_mut(user),
        )
    }
    .ok()?;
    Some(times.map(|one| (u64::from(one.dwHighDateTime) << 32) | u64::from(one.dwLowDateTime)))
}
#[cfg(windows)]
pub fn cpu() -> Option<Duration> {
    let [_, _, kernel, user] = process_ticks()?;
    Some(Duration::from_nanos(kernel.checked_add(user)?.saturating_mul(100)))
}
#[cfg(not(windows))]
pub fn cpu() -> Option<Duration> {
    None
}
#[cfg(windows)]
fn before_main() -> Option<Duration> {
    use std::time::{SystemTime, UNIX_EPOCH};

    let [created, ..] = process_ticks()?;
    let since = created.checked_sub(116_444_736_000_000_000)?;
    let at = UNIX_EPOCH.checked_add(Duration::from_nanos(since.saturating_mul(100)))?;
    SystemTime::now().duration_since(at).ok()
}
#[cfg(not(windows))]
fn before_main() -> Option<Duration> {
    None
}
#[cfg(test)]
mod tests {
    use super::{line, millis, offset, page, push, said, span_of, Launched, Mark, COLUMN, MARKS};
    use std::time::{Duration, Instant};

    #[test]
    fn a_page_is_woken_by_the_launch_it_waits_for_and_keeps_the_first() {
        let launched: &'static Launched = Box::leak(Box::new(Launched::new()));
        assert_eq!(launched.wait(Duration::ZERO), None);
        let most = Duration::from_secs(30);
        let began = Instant::now();
        let waiting = std::thread::spawn(move || launched.wait(most));
        let at = Instant::now();
        launched.set(at);
        assert_eq!(waiting.join().expect("the waiter"), Some(at));
        assert!(began.elapsed() < most, "the waiter slept through the launch");
        launched.set(Instant::now());
        assert_eq!(launched.wait(Duration::ZERO), Some(at));
    }

    fn only(marks: Vec<Mark>) -> String {
        with(marks, |marks| page(marks, "0.0.0"))
    }
    fn only_line(marks: Vec<Mark>) -> String {
        with(marks, |marks| line(marks, "0.0.0"))
    }
    fn with(marks: Vec<Mark>, read: fn(&[Mark]) -> String) -> String {
        let mut held = MARKS.lock().expect("the marks");
        let before = std::mem::replace(&mut *held, marks);
        let written = read(&held);
        *held = before;
        written
    }
    #[test]
    fn a_launch_is_one_line_of_the_log() {
        let at = |step: &str, millis: u64| Mark {
            step: step.to_owned(),
            at: Duration::from_millis(millis),
            cpu: None,
        };
        let marks = vec![
            at("windows, before our first line", 41),
            at("plugins", 60),
            at("window shown", 95),
            at("window: page requested", 310),
            at("window: shell painted", 482),
            at("window: first frame painted", 560),
            at("window: launch order finished", 690),
        ];
        assert_eq!(
            said(&marks, Some("12 spaces, 31 tabs; <b>\n")),
            "launch: windows 41, window 95, page 310, shell 482, first frame 560, done 690 ms; 12 spaces, 31 tabs b"
        );
        assert_eq!(said(&[], None), "launch: ms");
    }
    #[test]
    fn a_duration_reads_as_milliseconds() {
        assert!((millis(Duration::from_millis(1500)) - 1500.0).abs() < 0.001);
        assert!((millis(Duration::ZERO)).abs() < 0.001);
    }
    #[test]
    fn every_step_says_how_long_since_the_one_before_it() {
        let written = only(vec![
            Mark { step: "first".to_owned(), at: Duration::from_millis(10), cpu: None },
            Mark { step: "second".to_owned(), at: Duration::from_millis(45), cpu: None },
        ]);
        assert!(written.contains("first"), "{written}");
        assert!(written.contains("10.0 ms  +    10.0 ms"), "{written}");
        assert!(written.contains("45.0 ms  +    35.0 ms"), "{written}");
    }
    #[test]
    fn a_long_step_name_cannot_push_the_numbers_out_of_line() {
        let written =
            only(vec![Mark { step: "x".repeat(COLUMN * 2), at: Duration::ZERO, cpu: None }]);
        let line = written.lines().find(|one| one.starts_with('x')).expect("the step");
        assert_eq!(line.chars().filter(|one| *one == 'x').count(), COLUMN);
    }
    #[test]
    fn a_step_goes_in_where_it_happened_rather_than_at_the_end() {
        let mut held = MARKS.lock().expect("the marks");
        let before = std::mem::take(&mut *held);
        drop(held);
        push("late", Duration::from_millis(100));
        push("early", Duration::from_millis(5));
        push("between", Duration::from_millis(50));
        let mut held = MARKS.lock().expect("the marks");
        let order: Vec<&str> = held.iter().map(|one| one.step.as_str()).collect();
        assert_eq!(order, vec!["early", "between", "late"]);
        *held = before;
    }
    #[test]
    fn the_line_is_json_a_program_can_read() {
        let written = only_line(vec![
            Mark {
                step: "app starting".to_owned(),
                at: Duration::ZERO,
                cpu: Some(Duration::from_millis(2)),
            },
            Mark {
                step: "window: first frame painted".to_owned(),
                at: Duration::from_millis(400),
                cpu: None,
            },
        ]);
        assert!(written.ends_with("]}\n"), "{written}");
        assert!(written.contains(r#""step":"app starting","at":0.0,"cpu":2.0"#), "{written}");
        assert!(
            written.contains(r#""step":"window: first frame painted","at":400.0}"#),
            "{written}"
        );
    }
    #[test]
    fn a_quote_in_a_step_name_cannot_break_the_line() {
        let written = only_line(vec![Mark {
            step: "a \"quoted\" step".to_owned(),
            at: Duration::ZERO,
            cpu: None,
        }]);
        assert_eq!(written.matches('"').count() % 2, 0, "{written}");
        assert!(!written.contains('\\'), "{written}");
    }
    #[test]
    fn the_processor_column_is_what_each_step_spent() {
        let written = only(vec![
            Mark {
                step: "first".to_owned(),
                at: Duration::from_millis(10),
                cpu: Some(Duration::from_millis(8)),
            },
            Mark {
                step: "second".to_owned(),
                at: Duration::from_millis(45),
                cpu: Some(Duration::from_millis(30)),
            },
        ]);
        let second = written.lines().find(|one| one.starts_with("second")).unwrap_or_default();
        assert!(second.contains("22.0 cpu"), "{written}");
    }
    #[test]
    fn a_count_no_span_can_hold_is_nothing() {
        assert_eq!(span_of(1500.0), Duration::from_millis(1500));
        assert_eq!(span_of(-5.0), Duration::ZERO);
        assert_eq!(span_of(f64::NAN), Duration::ZERO);
        assert_eq!(span_of(f64::MAX), Duration::ZERO);
        assert_eq!(offset(f64::MAX), Duration::ZERO);
    }
}
