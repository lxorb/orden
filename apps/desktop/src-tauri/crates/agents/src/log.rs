use orden_base::{letters, Held as _};
use std::cell::Cell;
use std::fs::{self, OpenOptions};
use std::io::{Read as _, Seek as _, SeekFrom, Write as _};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager as _};

const KEPT_DAYS: u64 = 30;
const MOST_SAID: usize = 1_000;
#[derive(Serialize)]
pub struct Line<'a> {
    pub at: u64,
    pub agent: &'a str,
    pub verb: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tab: Option<&'a str>,
    pub args: Value,
    pub status: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<Value>,
    pub ms: u64,
}
thread_local! {
    static SENSITIVE: Cell<bool> = const { Cell::new(false) };
}
static SWEPT: Mutex<Option<String>> = Mutex::new(None);
pub fn sensitive() {
    SENSITIVE.set(true);
}
pub fn write(app: &AppHandle, mut line: Line<'_>) {
    if SENSITIVE.replace(false) {
        line.args = redacted(line.args);
    }
    line.args = shortened(line.args);
    let Ok(folder) = folder(app) else {
        return;
    };
    let day = date(line.at);
    let fresh_day = {
        let mut swept = SWEPT.held();
        let fresh = swept.as_deref() != Some(day.as_str());
        *swept = Some(day.clone());
        fresh
    };
    if fresh_day {
        sweep(&folder, line.at);
    }
    let Ok(text) = serde_json::to_string(&line) else {
        return;
    };
    let path = folder.join(format!("{day}.jsonl"));
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{text}");
    }
}
fn day_path(app: &AppHandle, day: &str) -> Option<PathBuf> {
    is_day(day)
        .then(|| folder(app).ok())
        .flatten()
        .map(|folder| folder.join(format!("{day}.jsonl")))
}
pub fn read_day(app: &AppHandle, day: &str) -> Vec<Value> {
    day_path(app, day)
        .map(|path| lines_of(&fs::read_to_string(path).unwrap_or_default()))
        .unwrap_or_default()
}
fn lines_of(text: &str) -> Vec<Value> {
    text.lines().filter_map(|line| serde_json::from_str(line).ok()).map(shortened).collect()
}
#[derive(Debug, Serialize)]
pub struct After {
    lines: Vec<Value>,
    to: u64,
    fresh: bool,
}
pub fn read_after(app: &AppHandle, day: &str, from: u64) -> After {
    day_path(app, day).map_or_else(|| nothing(0, true), |path| after_in(&path, from))
}
fn nothing(to: u64, fresh: bool) -> After {
    After { lines: Vec::new(), to, fresh }
}
fn after_in(path: &Path, from: u64) -> After {
    let Ok(mut file) = fs::File::open(path) else {
        return nothing(0, true);
    };
    let size = file.metadata().map_or(0, |found| found.len());
    let fresh = from > size;
    let start = if fresh { 0 } else { from };
    let mut bytes = Vec::new();
    if file.seek(SeekFrom::Start(start)).is_err()
        || file.take(size - start).read_to_end(&mut bytes).is_err()
    {
        return nothing(start, fresh);
    }
    let whole = bytes.iter().rposition(|byte| *byte == b'\n').map_or(0, |at| at + 1);
    After {
        lines: lines_of(&String::from_utf8_lossy(&bytes[..whole])),
        to: start + whole as u64,
        fresh,
    }
}
fn shortened(value: Value) -> Value {
    match value {
        Value::String(said) => match letters::shortened(&said, MOST_SAID) {
            Some(start) => {
                let count = said.chars().count();
                Value::String(format!("{start}… ({count} characters)"))
            }
            None => Value::String(said),
        },
        Value::Array(all) => Value::Array(all.into_iter().map(shortened).collect()),
        Value::Object(all) => {
            Value::Object(all.into_iter().map(|(key, one)| (key, shortened(one))).collect())
        }
        other => other,
    }
}
pub fn days(app: &AppHandle) -> Vec<String> {
    folder(app).map(|folder| days_in(&folder)).unwrap_or_default()
}
fn days_in(folder: &Path) -> Vec<String> {
    let mut days: Vec<String> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            name.strip_suffix(".jsonl").filter(|day| is_day(day)).map(str::to_string)
        })
        .collect();
    days.sort_unstable_by(|one, other| other.cmp(one));
    days
}
pub fn clear(app: &AppHandle, agent: Option<&str>) -> Result<(), String> {
    clear_in(&folder(app)?, agent)
}
fn clear_in(folder: &Path, agent: Option<&str>) -> Result<(), String> {
    for day in days_in(folder) {
        let path = folder.join(format!("{day}.jsonl"));
        let failed = |error: std::io::Error| format!("could not clear the log: {error}");
        let kept = match agent {
            Some(agent) => fs::read(&path)
                .map_err(failed)?
                .split_inclusive(|byte| *byte == b'\n')
                .filter(|line| !written_by(line, agent))
                .collect::<Vec<_>>()
                .concat(),
            None => Vec::new(),
        };
        if kept.is_empty() {
            fs::remove_file(&path).map_err(failed)?;
        } else {
            orden_base::paths::write_atomically(&path, &kept)?;
        }
    }
    Ok(())
}
fn written_by(line: &[u8], agent: &str) -> bool {
    serde_json::from_slice::<Value>(line)
        .ok()
        .and_then(|value| value.get("agent")?.as_str().map(|one| one == agent))
        .unwrap_or(false)
}
fn is_day(day: &str) -> bool {
    day.len() == 10 && day.bytes().all(|one| one.is_ascii_digit() || one == b'-')
}
fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join("agents")
        .join("log");
    orden_base::paths::made(&dir)?;
    Ok(dir)
}
fn redacted(mut args: Value) -> Value {
    if let Some(text) = args.get_mut("text") {
        let count = text.as_str().map_or(0, |one| one.chars().count());
        *text = Value::String(format!("({count} characters, not kept)"));
    }
    if let Some(fields) = args.get_mut("fields").and_then(Value::as_array_mut) {
        for field in fields {
            if let Some(value) = field.get_mut("value") {
                *value = Value::String("(not kept)".into());
            }
        }
    }
    args
}
fn sweep(folder: &Path, now: u64) {
    let oldest = date(now.saturating_sub(KEPT_DAYS * 24 * 60 * 60 * 1000));
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if let Some(day) = name.strip_suffix(".jsonl") {
            if day.len() == 10 && day < oldest.as_str() {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}
pub fn date(ms: u64) -> String {
    let days = i64::try_from(ms / 86_400_000).unwrap_or(0);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_long_word_is_kept_short_wherever_it_is_said() {
        let long = "ü".repeat(MOST_SAID + 5);
        let kept = shortened(json!({
            "path": "Notes/a.md",
            "text": long,
            "edits": [{ "insert_after": long }],
            "count": 3,
        }));
        let cut = format!("{}… ({} characters)", "ü".repeat(MOST_SAID), MOST_SAID + 5);
        assert_eq!(kept["path"], "Notes/a.md");
        assert_eq!(kept["text"], cut.as_str());
        assert_eq!(kept["edits"][0]["insert_after"], cut.as_str());
        assert_eq!(kept["count"], 3);
        assert_eq!(shortened(json!("short")), json!("short"));
    }
    #[test]
    fn a_day_is_read_on_from_where_the_last_read_stopped() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("2026-11-07.jsonl");
        fs::write(&path, "{\"n\":1}\n{\"n\":2}\n{\"n\":3").expect("written");
        let first = after_in(&path, 0);
        assert_eq!(first.lines, [json!({ "n": 1 }), json!({ "n": 2 })]);
        assert_eq!((first.to, first.fresh), (16, false));
        let none = after_in(&path, first.to);
        assert!(none.lines.is_empty() && !none.fresh);
        assert_eq!(none.to, first.to);
        let mut file = OpenOptions::new().append(true).open(&path).expect("open");
        writeln!(file, "}}").expect("appended");
        writeln!(file, "{{\"n\":4}}").expect("appended");
        let more = after_in(&path, first.to);
        assert_eq!(more.lines, [json!({ "n": 3 }), json!({ "n": 4 })]);
        assert!(!more.fresh);
        fs::write(&path, "{\"n\":5}\n").expect("cleared");
        let again = after_in(&path, more.to);
        assert!(again.fresh);
        assert_eq!(again.lines, [json!({ "n": 5 })]);
        let gone = after_in(&dir.path().join("2026-11-08.jsonl"), 9);
        assert!(gone.fresh && gone.lines.is_empty() && gone.to == 0);
    }
    #[test]
    fn a_day_is_its_utc_date() {
        assert_eq!(date(0), "1970-01-01");
        assert_eq!(date(951_782_400_000), "2000-02-29");
        assert_eq!(date(1_790_726_400_000), "2026-09-30");
        assert_eq!(date(1_790_812_799_999), "2026-09-30");
        assert_eq!(date(1_790_812_800_000), "2026-10-01");
    }
    #[test]
    fn typed_words_in_a_sensitive_field_are_counted_not_kept() {
        let args = redacted(json!({ "tab": "a1", "ref": "e4", "text": "4242424242424242" }));
        assert_eq!(args["text"], "(16 characters, not kept)");
        assert_eq!(args["ref"], "e4");
        let form = redacted(json!({ "fields": [{ "ref": "e1", "value": "123" }] }));
        assert_eq!(form["fields"][0]["value"], "(not kept)");
    }
    #[test]
    fn the_days_are_the_files_newest_first() {
        let folder = tempfile::tempdir().expect("folder");
        for name in ["2026-09-29.jsonl", "2026-09-30.jsonl", "notes.txt", "x.jsonl"] {
            fs::write(folder.path().join(name), "{}\n").expect("write");
        }
        assert_eq!(days_in(folder.path()), ["2026-09-30", "2026-09-29"]);
        assert!(days_in(&folder.path().join("missing")).is_empty());
    }
    #[test]
    fn clearing_one_agent_keeps_everybody_else() {
        let folder = tempfile::tempdir().expect("folder");
        let day = |name: &str| folder.path().join(format!("{name}.jsonl"));
        fs::write(
            day("2026-09-29"),
            "{\"agent\":\"a\",\"verb\":\"read_note\"}\n{\"agent\":\"b\",\"verb\":\"read_note\"}\nnot json\n",
        )
        .expect("write");
        fs::write(day("2026-09-30"), "{\"agent\":\"a\",\"verb\":\"browser_open\"}\n")
            .expect("write");
        clear_in(folder.path(), Some("a")).expect("clear");
        assert_eq!(
            fs::read_to_string(day("2026-09-29")).expect("read"),
            "{\"agent\":\"b\",\"verb\":\"read_note\"}\nnot json\n"
        );
        assert!(!day("2026-09-30").exists());
        clear_in(folder.path(), None).expect("clear all");
        assert!(days_in(folder.path()).is_empty());
    }
    #[test]
    fn clearing_one_agent_keeps_a_day_that_cannot_be_read_and_a_line_that_is_not_words() {
        let folder = tempfile::tempdir().expect("folder");
        let day = folder.path().join("2026-09-29.jsonl");
        fs::write(&day, b"{\"agent\":\"a\"}\n\xff\xfe\n{\"agent\":\"b\"}\n").expect("write");
        clear_in(folder.path(), Some("a")).expect("clear");
        assert_eq!(fs::read(&day).expect("read"), b"\xff\xfe\n{\"agent\":\"b\"}\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let mode = |mode| {
                fs::set_permissions(&day, fs::Permissions::from_mode(mode)).expect("mode");
            };
            mode(0o000);
            let cleared = clear_in(folder.path(), Some("b"));
            mode(0o600);
            assert!(cleared.is_err());
            assert_eq!(fs::read(&day).expect("read"), b"\xff\xfe\n{\"agent\":\"b\"}\n");
        }
    }
    #[test]
    fn thirty_days_are_kept_and_nothing_older() {
        let folder = tempfile::tempdir().expect("folder");
        let now = 1_790_726_400_000;
        for day in ["2026-08-30", "2026-08-31", "2026-09-29", "2026-09-30"] {
            fs::write(folder.path().join(format!("{day}.jsonl")), "{}\n").expect("write");
        }
        fs::write(folder.path().join("notes.txt"), "x").expect("write");
        sweep(folder.path(), now);
        let mut left: Vec<String> = fs::read_dir(folder.path())
            .expect("read")
            .flatten()
            .map(|one| one.file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left, ["2026-08-31.jsonl", "2026-09-29.jsonl", "2026-09-30.jsonl", "notes.txt"]);
    }
}
