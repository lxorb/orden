use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Manager};

use crate::lane::lane;
use crate::paths::{self, cannot, made};
use crate::Held as _;

const MAX_BYTES: u64 = 1024 * 1024;
const MAX_MESSAGE: usize = 2000;
const MAX_FIELD: usize = 40;
pub const FILE: &str = "orden.log";
#[tauri::command(async)]
pub fn log_dir(app: AppHandle) -> Result<String, String> {
    Ok(log_file(&app)?.to_string_lossy().to_string())
}
#[tauri::command]
pub fn write_log(app: AppHandle, level: String, message: String, at: String) -> Result<(), String> {
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|error| format!("could not find the log folder: {error}"))?;
    writer()
        .send(((Some(dir.join(FILE)), line(&level, &message, &at)), None))
        .map_err(|_| "the log has stopped being written".to_owned())
}
pub fn say(app: &AppHandle, level: &str, message: &str) {
    if let Ok(dir) = app.path().app_log_dir() {
        now(Some(dir.join(FILE)), level, message, None);
    }
}
pub fn say_and_wait(app: &AppHandle, level: &str, message: &str, within: Duration) {
    if let Ok(dir) = app.path().app_log_dir() {
        let (told, written) = channel();
        now(Some(dir.join(FILE)), level, message, Some(told));
        let _ = written.recv_timeout(within);
    }
}
pub fn note(level: &str, message: &str) {
    now(None, level, message, None);
}
fn now(path: Option<PathBuf>, level: &str, message: &str, told: Option<Sender<()>>) {
    let at = crate::clock::iso(crate::clock::now());
    let _ = writer().send(((path, line(level, message, &at)), told));
}
fn line(level: &str, message: &str, at: &str) -> String {
    format!(
        "{} {:<5} {}\n",
        one_line(at, MAX_FIELD),
        one_line(&level.to_uppercase(), MAX_FIELD),
        one_line(message, MAX_MESSAGE)
    )
}
type Line = (Option<PathBuf>, String);
type Sent = (Line, Option<Sender<()>>);
fn writer() -> &'static Sender<Sent> {
    static WRITER: OnceLock<Sender<Sent>> = OnceLock::new();
    WRITER.get_or_init(|| lane(written))
}
fn written((line, told): Sent) {
    static HELD: Mutex<Line> = Mutex::new((None, String::new()));
    placed(&mut HELD.held(), line);
    drop(told);
}
fn placed((log, waiting): &mut Line, (path, line): Line) {
    waiting.push_str(&line);
    *log = path.or(log.take());
    if let Some(path) = log {
        if let Err(error) = append(path, &std::mem::take(waiting)) {
            eprintln!("{error}");
        }
    }
}
fn append(path: &Path, line: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        made(dir)?;
    }
    if fs::metadata(path).map_or(0, |one| one.len()) > MAX_BYTES {
        let _ = crate::carry::replace(path, &path.with_extension("log.1"));
    }
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|error| cannot("write", path, &error))?;
    file.write_all(line.as_bytes()).map_err(|error| cannot("write", path, &error))
}
#[tauri::command(async)]
pub fn read_log(app: AppHandle) -> String {
    log_file(&app).ok().and_then(|path| fs::read_to_string(path).ok()).unwrap_or_default()
}
fn log_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(paths::log_dir(app)?.join(FILE))
}
fn one_line(message: &str, limit: usize) -> String {
    message.replace(['\r', '\n'], " ⏎ ").chars().take(limit).collect()
}
#[cfg(test)]
mod tests {
    use super::{append, line, one_line, placed, writer, FILE, MAX_BYTES, MAX_MESSAGE};
    use std::sync::mpsc::{channel, RecvTimeoutError};
    use std::time::Duration;

    #[test]
    fn folds_a_message_onto_one_line() {
        assert_eq!(one_line("a\nb\r\nc", MAX_MESSAGE), "a ⏎ b ⏎  ⏎ c");
        assert_eq!(one_line("plain", MAX_MESSAGE), "plain");
    }
    #[test]
    fn caps_how_long_a_line_can_get() {
        assert_eq!(one_line(&"x".repeat(5000), MAX_MESSAGE).chars().count(), MAX_MESSAGE);
    }
    #[test]
    fn a_timestamp_cannot_forge_a_second_entry() {
        assert_eq!(
            one_line("2026-01-01\nINFO  something else", 40),
            "2026-01-01 ⏎ INFO  something else"
        );
    }
    #[test]
    fn a_line_is_the_time_the_level_and_the_message() {
        assert_eq!(line("warn", "a\nb", "12:00"), "12:00 WARN  a ⏎ b\n");
    }
    #[test]
    fn lines_land_in_the_order_they_were_written() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let path = dir.path().join("logs").join(FILE);
        let (told, landed) = channel();
        for index in 0..200 {
            let one = (Some(path.clone()), line("info", &format!("line {index}"), "t"));
            writer().send((one, Some(told.clone()))).expect("the log's thread");
        }
        drop(told);
        let all = landed.recv_timeout(Duration::from_secs(10));
        assert_eq!(all, Err(RecvTimeoutError::Disconnected));
        let text = std::fs::read_to_string(&path).expect("the log");
        let numbers: Vec<usize> =
            text.lines().filter_map(|one| one.rsplit(' ').next()?.parse().ok()).collect();
        assert_eq!(numbers, (0..200).collect::<Vec<_>>());
    }
    #[test]
    fn a_line_said_before_the_log_has_a_place_lands_ahead_of_the_first_that_names_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let path = dir.path().join(FILE);
        let mut held = (None, String::new());
        let mut write = |line| placed(&mut held, line);
        write((None, "early\n".to_owned()));
        write((Some(path.clone()), "placed\n".to_owned()));
        write((None, "late\n".to_owned()));
        assert_eq!(std::fs::read_to_string(&path).expect("the log"), "early\nplaced\nlate\n");
    }
    #[test]
    fn a_full_log_rolls_over() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let path = dir.path().join(FILE);
        let full = usize::try_from(MAX_BYTES).expect("a size") + 1;
        crate::paths::put(&path, "x".repeat(full)).expect("a full log");
        append(&path, "fresh\n").expect("the line");
        assert_eq!(std::fs::read_to_string(&path).expect("the log"), "fresh\n");
        assert_eq!(
            std::fs::metadata(path.with_extension("log.1")).expect("the rolled log").len(),
            MAX_BYTES + 1
        );
    }
}
