pub mod link;
#[cfg(target_os = "macos")]
pub(crate) mod macos;
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
pub(crate) mod schedule;
#[cfg(any(windows, test))]
pub(crate) mod toast;
#[cfg(windows)]
mod toasts;

use orden_base::wire::Wire;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use link::Act;
use orden_base::paths::config_dir;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Planned {
    pub id: String,
    pub at: i64,
    pub title: String,
    pub body: String,
    pub space: String,
    pub path: String,
    pub hash: String,
    pub line: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(not(windows), allow(dead_code))]
    pub tomorrow: Option<u32>,
}
#[derive(Clone, Debug, Deserialize)]
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
pub struct Words {
    pub done: String,
    pub snooze: String,
    pub minutes: String,
    pub hour: String,
    #[cfg_attr(not(windows), allow(dead_code))]
    pub tomorrow: String,
}
impl Default for Words {
    fn default() -> Self {
        Self {
            done: "Done".into(),
            snooze: "Snooze".into(),
            minutes: "15 min".into(),
            hour: "1 h".into(),
            tomorrow: "Tomorrow".into(),
        }
    }
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Pressed {
    pub act: Act,
    pub space: String,
    pub path: String,
    pub hash: String,
    pub line: u32,
}
const ANSWERED_FOR_MS: i64 = 7 * 86_400_000;
const PRESSED: Wire<()> = Wire::new("orden://reminder");
static LAUNCHED_QUIETLY: AtomicBool = AtomicBool::new(false);
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Kept {
    #[serde(flatten)]
    planned: Planned,
    nonce: String,
}
static KEPT: orden_base::kept::Kept<Vec<Kept>> =
    orden_base::kept::Kept::new("reminders.json", |_, _| Vec::new());
struct Arrived {
    act: Act,
    id: String,
    nonce: Option<String>,
}
static WAITING: orden_base::Slow<Vec<Arrived>> = orden_base::Slow::new(Vec::new());
static PRESSES: orden_base::kept::Kept<Vec<Pressed>> =
    orden_base::kept::Kept::new("reminder-presses.json", |_, _| Vec::new());
fn by_id(list: Vec<Kept>) -> HashMap<String, Kept> {
    list.into_iter().map(|one| (one.planned.id.clone(), one)).collect()
}
type Plan = (Vec<(Planned, String)>, Vec<String>);
static LAST: orden_base::Slow<Vec<Kept>> = orden_base::Slow::new(Vec::new());
fn set(
    dir: &Path,
    last: &mut Vec<Kept>,
    reminders: &[Planned],
    now: i64,
) -> (Plan, Result<(), String>) {
    let mut plan = None;
    let saved = KEPT.update(dir, |kept| {
        kept.retain(|one| last.iter().all(|other| other.planned.id != one.planned.id));
        last.append(kept);
        plan = Some(planned(last, reminders, now));
        kept.clone_from(last);
        Ok(())
    });
    (plan.unwrap_or_else(|| planned(last, reminders, now)), saved)
}
fn planned(kept: &mut Vec<Kept>, reminders: &[Planned], now: i64) -> Plan {
    let mut held = by_id(std::mem::take(kept));
    let moved = moved(&held, reminders);
    let wanted = merge(&mut held, reminders.to_vec(), now, fresh_nonce);
    kept.extend(held.into_values());
    kept.sort_by_key(|one| one.planned.at);
    (wanted, moved)
}
fn moved(kept: &HashMap<String, Kept>, plan: &[Planned]) -> Vec<String> {
    plan.iter()
        .filter(|one| kept.get(&one.id).is_none_or(|held| held.planned != **one))
        .map(|one| one.id.clone())
        .collect()
}
fn merge(
    kept: &mut HashMap<String, Kept>,
    plan: Vec<Planned>,
    now: i64,
    nonce: impl Fn() -> String,
) -> Vec<(Planned, String)> {
    let wanted: Vec<String> = plan.iter().map(|one| one.id.clone()).collect();
    kept.retain(|id, one| {
        wanted.contains(id) || (one.planned.at <= now && now - one.planned.at < ANSWERED_FOR_MS)
    });
    plan.into_iter()
        .map(|one| {
            let entry = kept
                .entry(one.id.clone())
                .or_insert_with(|| Kept { planned: one.clone(), nonce: nonce() });
            entry.planned = one.clone();
            (one, entry.nonce.clone())
        })
        .collect()
}
pub(crate) fn fresh_nonce() -> String {
    let mut bytes = [0u8; 8];
    if getrandom::fill(&mut bytes).is_err() {
        bytes = now_ms().to_le_bytes();
    }
    orden_base::words::hex(&bytes)
}
fn now_ms() -> i64 {
    orden_base::clock::now().try_into().unwrap_or(i64::MAX)
}
fn may_schedule() -> bool {
    if orden_placement::placement::away().is_some() {
        return std::env::var_os("ORDEN_PROBE_REMINDERS").is_some();
    }
    true
}
#[tauri::command]
pub async fn reminders_set(
    app: AppHandle,
    reminders: Vec<Planned>,
    words: Words,
) -> Result<bool, String> {
    orden_base::lane::off_the_runtime(move || -> Result<bool, String> {
        if !may_schedule() {
            return Ok(true);
        }
        let now = now_ms();
        let ((wanted, moved), saved) = set(&config_dir(&app)?, &mut LAST.slowly(), &reminders, now);
        if let Err(why) = saved {
            orden_base::logs::say(&app, "warn", &format!("reminders: {why}"));
        }
        Ok(handed(&app, &wanted, &moved, &words, now))
    })
    .await
}
fn handed(
    app: &AppHandle,
    wanted: &[(Planned, String)],
    moved: &[String],
    words: &Words,
    now: i64,
) -> bool {
    #[cfg(any(windows, target_os = "macos"))]
    {
        #[cfg(windows)]
        let system = toasts::Toasts::of(&app.config().identifier).map_err(|error| error.message());
        #[cfg(target_os = "macos")]
        let system = macos::Requests::start(app, words);
        system
            .and_then(|system| schedule::make_so(&system, wanted, moved, words, now))
            .map_err(|error| eprintln!("orden: reminders: {error}"))
            .is_ok()
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (app, wanted, moved, words, now);
        false
    }
}
#[tauri::command(async)]
pub fn reminders_pressed(app: AppHandle) -> Result<Vec<Pressed>, String> {
    let dir = config_dir(&app)?;
    settle(&dir, &mut WAITING.slowly());
    PRESSES.read(&dir)
}
#[tauri::command(async)]
pub fn reminders_press_taken(app: AppHandle, press: Pressed) -> Result<(), String> {
    taken(&config_dir(&app)?, &press)
}
fn taken(dir: &Path, press: &Pressed) -> Result<(), String> {
    PRESSES.update(dir, |all| {
        all.retain(|one| one != press);
        Ok(())
    })
}
fn settle(dir: &Path, waiting: &mut Vec<Arrived>) {
    let say =
        |why: &String| orden_base::logs::note("warn", &format!("a press on a reminder: {why}"));
    waiting.retain(|one| arrived(dir, one).inspect_err(say).is_err());
}
fn arrived(dir: &Path, press: &Arrived) -> Result<(), String> {
    let last = LAST.slowly().clone();
    let file = KEPT.read(dir);
    let mut kept = by_id(if last.is_empty() { file? } else { file.unwrap_or_default() });
    kept.extend(by_id(last));
    let Some(pressed) = answered(&kept, press) else {
        return Ok(());
    };
    PRESSES.update(dir, |all| {
        all.push(pressed);
        Ok(())
    })
}
fn answered(kept: &HashMap<String, Kept>, press: &Arrived) -> Option<Pressed> {
    let one = kept
        .get(&press.id)
        .filter(|one| press.nonce.as_ref().is_none_or(|nonce| &one.nonce == nonce))?;
    Some(Pressed {
        act: press.act,
        space: one.planned.space.clone(),
        path: one.planned.path.clone(),
        hash: one.planned.hash.clone(),
        line: one.planned.line,
    })
}
pub struct Host {
    #[cfg(target_os = "macos")]
    pub reopen: fn(&AppHandle),
    pub quit: fn(&AppHandle),
    pub in_tray: fn() -> bool,
    pub notify: fn(&AppHandle, String, String),
}
static HOST: std::sync::OnceLock<Host> = std::sync::OnceLock::new();
pub(crate) fn host() -> Option<&'static Host> {
    HOST.get()
}
pub fn start(app: &AppHandle, host: Host) {
    let _ = HOST.set(host);
    #[cfg(target_os = "macos")]
    if may_schedule() {
        macos::listen(app);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}
pub fn pressed(app: &AppHandle, act: Act, id: &str, nonce: &str) {
    press(app, act, id, Some(nonce));
}
#[cfg(target_os = "macos")]
pub fn pressed_by_id(app: &AppHandle, act: Act, id: &str) {
    press(app, act, id, None);
    if let (None, Some(host)) = (orden_base::labels::host(app), host()) {
        (host.reopen)(app);
    }
}
fn press(app: &AppHandle, act: Act, id: &str, nonce: Option<&str>) {
    if act == Act::Open {
        if let Some(window) = orden_base::labels::host(app) {
            let _ = window.show();
            orden_placement::placement::raised(&window);
        }
    }
    let press = Arrived { act, id: id.to_string(), nonce: nonce.map(str::to_string) };
    let app = app.clone();
    orden_base::lane::aside(move || {
        WAITING.slowly().push(press);
        let _ = config_dir(&app).map(|dir| settle(&dir, &mut WAITING.slowly()));
        if let Some(window) = orden_base::labels::host(&app) {
            let _ = PRESSED.tell(&app, window.label(), &());
        }
    });
}
pub fn answer_link(app: &AppHandle, url: &str) -> bool {
    if !link::is_reminder(url) {
        return false;
    }
    if let Some((act, id, nonce)) = link::parsed(url) {
        pressed(app, act, &id, &nonce);
    }
    true
}
#[tauri::command(async)]
pub fn reminders_quietly(app: AppHandle) {
    let quiet = LAUNCHED_QUIETLY.swap(false, Ordering::Relaxed);
    let hidden =
        orden_base::labels::host(&app).is_some_and(|window| !window.is_visible().unwrap_or(true));
    let Some(host) = host() else {
        return;
    };
    if goes_again(quiet, hidden, (host.in_tray)()) {
        (host.quit)(&app);
    }
}
fn goes_again(launched_quietly: bool, hidden: bool, in_tray: bool) -> bool {
    launched_quietly && hidden && !in_tray
}
pub fn came_up_quietly() {
    LAUNCHED_QUIETLY.store(true, Ordering::Relaxed);
}
pub fn quiet_launch(urls: &[String]) -> bool {
    !urls.is_empty() && urls.iter().all(|url| matches!(link::parsed(url), Some((Act::Done, _, _))))
}
#[cfg(test)]
mod tests {
    use super::schedule::tests::planned;
    use super::*;

    #[test]
    fn a_damaged_list_is_kept_aside_and_every_reminder_is_handed_over_again() {
        let dir = tempfile::tempdir().expect("a folder");
        orden_base::paths::put(dir.path().join("reminders.json"), "[{").expect("cut short");
        let set = || {
            let plan = [planned("b", 3000), planned("a", 2000)];
            let (plan, saved) = super::set(dir.path(), &mut Vec::new(), &plan, 1000);
            saved.expect("kept");
            plan
        };
        let (first, moved) = set();
        assert_eq!(moved, ["b", "a"]);
        assert_eq!(set(), (first, Vec::new()));
        let kept = KEPT.read(dir.path()).expect("read");
        assert_eq!(kept.iter().map(|one| one.planned.id.as_str()).collect::<Vec<_>>(), ["a", "b"]);
        let copy = std::fs::read_to_string(dir.path().join("reminders.unread.json"));
        assert_eq!(copy.expect("the copy"), "[{");
    }
    #[test]
    fn a_reminder_keeps_its_nonce_while_the_list_cannot_be_kept() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("reminders.json");
        let mut last = Vec::new();
        let plan = [planned("a", 2000)];
        std::fs::create_dir(&path).expect("a folder in its place");
        let ((first, moved), saved) = set(dir.path(), &mut last, &plan, 1000);
        assert!(saved.is_err());
        assert_eq!(moved, ["a"]);
        let (again, saved) = set(dir.path(), &mut last, &plan, 1000);
        assert!(saved.is_err());
        assert_eq!(again, (first.clone(), Vec::new()));
        std::fs::remove_dir(&path).expect("out of the way");
        let (again, saved) = set(dir.path(), &mut last, &plan, 1000);
        saved.expect("kept");
        assert_eq!(again, (first.clone(), Vec::new()));
        let (after, _) = set(dir.path(), &mut Vec::new(), &plan, 1000);
        assert_eq!(after, (first, Vec::new()));
    }
    #[test]
    fn only_a_launch_for_a_done_goes_again_after_it() {
        assert!(goes_again(true, true, false));
        assert!(!goes_again(false, true, false));
        assert!(!goes_again(true, false, false));
        assert!(!goes_again(true, true, true));
    }
    #[test]
    fn a_reminder_keeps_its_nonce_and_one_that_rang_is_kept_a_week() {
        let mut kept = HashMap::new();
        let counter = std::cell::Cell::new(0);
        let nonce = || {
            counter.set(counter.get() + 1);
            format!("n{}", counter.get())
        };
        let first = merge(&mut kept, vec![planned("a", 2000), planned("b", 3000)], 1000, nonce);
        assert_eq!(first[0].1, "n1");
        assert_eq!(first[1].1, "n2");
        let second = merge(&mut kept, vec![planned("a", 2000), planned("c", 4000)], 1500, nonce);
        assert_eq!(second[0].1, "n1");
        assert_eq!(second[1].1, "n3");
        assert!(!kept.contains_key("b"));
        merge(&mut kept, vec![planned("c", 4000)], 2500, nonce);
        assert!(kept.contains_key("a"));
        merge(&mut kept, vec![planned("c", 4000)], 2000 + ANSWERED_FOR_MS, nonce);
        assert!(!kept.contains_key("a"));
    }
    #[test]
    fn a_reminder_is_moved_when_it_is_not_kept_or_its_moment_or_its_words_are_another() {
        let mut kept = HashMap::new();
        merge(
            &mut kept,
            vec![planned("a", 2000), planned("b", 3000), planned("d", 5000)],
            1000,
            || "n".to_owned(),
        );
        let hidden = Planned {
            title: "A protected note has a reminder".to_owned(),
            body: String::new(),
            ..planned("d", 5000)
        };
        let plan = [planned("a", 2000), planned("b", 6600), planned("c", 4000), hidden];
        assert_eq!(moved(&kept, &plan), ["b", "c", "d"]);
    }
    #[test]
    fn a_press_is_answered_only_with_its_own_nonce() {
        let mut kept = HashMap::new();
        merge(&mut kept, vec![planned("a", 2000)], 1000, || "right".to_string());
        let press = |nonce: Option<&str>| Arrived {
            act: Act::Done,
            id: "a".into(),
            nonce: nonce.map(str::to_string),
        };
        let answer = answered(&kept, &press(Some("right"))).expect("its own nonce");
        assert_eq!((answer.act, answer.path.as_str(), answer.line), (Act::Done, "Plan.md", 2));
        assert_eq!(answered(&kept, &press(Some("wrong"))), None);
        assert!(answered(&kept, &press(None)).is_some());
        assert_eq!(
            answered(&kept, &Arrived { act: Act::Open, id: "gone".into(), nonce: None }),
            None
        );
    }
    #[test]
    fn a_press_is_read_until_it_is_named_as_taken_and_the_others_stay() {
        let dir = tempfile::tempdir().expect("a folder");
        let plan = [planned("a", 2000), Planned { path: "t2".into(), ..planned("b", 3000) }];
        set(dir.path(), &mut Vec::new(), &plan, 1000).1.expect("kept");
        let press = |id: &str| Arrived { act: Act::Done, id: id.into(), nonce: None };
        let mut waiting = ["a", "gone", "b"].map(press).into();
        let path = dir.path().join("reminder-presses.json");
        std::fs::create_dir(&path).expect("a folder in its place");
        settle(dir.path(), &mut waiting);
        std::fs::remove_dir(&path).expect("out of the way");
        settle(dir.path(), &mut waiting);
        assert!(waiting.is_empty());
        let held = || PRESSES.read(dir.path()).expect("read");
        let paths = |all: Vec<Pressed>| all.into_iter().map(|one| one.path).collect::<Vec<_>>();
        assert_eq!(paths(held()), ["Plan.md", "t2"]);
        taken(dir.path(), &held()[0]).expect("taken");
        assert_eq!(paths(held()), ["t2"]);
    }
    #[test]
    fn only_a_launch_for_nothing_but_a_done_is_quiet() {
        let done = link::link(Act::Done, "aa", "bb");
        let open = link::link(Act::Open, "aa", "bb");
        assert!(quiet_launch(std::slice::from_ref(&done)));
        assert!(!quiet_launch(&[done.clone(), open]));
        assert!(!quiet_launch(&[done, "orden://open?path=a".into()]));
        assert!(!quiet_launch(&[]));
    }
    #[test]
    fn a_nonce_is_sixteen_hex_digits() {
        let made = fresh_nonce();
        assert_eq!(made.len(), 16);
        assert!(made.bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert_ne!(made, fresh_nonce());
    }
    #[test]
    fn the_plan_reads_as_the_page_writes_it() {
        let read: Planned = serde_json::from_value(serde_json::json!({
            "id": "00ff00ff00ff00ff", "at": 1_790_000_000_000_i64, "title": "Call",
            "body": "Plan", "space": "Work", "path": "Plan.md", "hash": "abc", "line": 3,
            "tomorrow": 900,
        }))
        .expect("the page's shape");
        assert_eq!(read.tomorrow, Some(900));
        assert_eq!(read.line, 3);
    }
}
