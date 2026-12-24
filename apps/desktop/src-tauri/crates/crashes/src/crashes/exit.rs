use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::OnceLock;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::native;
use super::report::{self, Crumb, Report};

const MARKER: &str = "running.json";
const MOST_CRUMBS: usize = 20;
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    pub version: String,
    pub pid: u32,
    pub started: u64,
    pub alive: u64,
    #[serde(default)]
    pub leaving: bool,
    #[serde(default)]
    pub reported: bool,
    #[serde(default)]
    pub breadcrumbs: Vec<Crumb>,
}
const ON_DISK_WITHIN: Duration = Duration::from_secs(2);
#[derive(Clone, PartialEq, Eq)]
struct Marker {
    path: PathBuf,
    says: Running,
}
enum Event {
    Began(Marker),
    Alive(u64, Vec<Crumb>),
    Reported,
    Leaving(Box<dyn FnOnce() -> bool + Send>),
    Ended,
    Written(Sender<()>),
}
fn next(marker: Option<Marker>, event: Event) -> Option<Marker> {
    let changed = |change: &dyn Fn(&mut Running)| {
        let mut marker = marker.clone()?;
        change(&mut marker.says);
        Some(marker)
    };
    match event {
        Event::Began(marker) => Some(marker),
        Event::Alive(at, crumbs) => changed(&|says| {
            says.alive = at;
            says.breadcrumbs.clone_from(&crumbs);
        }),
        Event::Reported => changed(&|says| says.reported = true),
        Event::Leaving(now) => {
            let leaving = marker.is_some() && now();
            changed(&|says| says.leaving = leaving)
        }
        Event::Ended => None,
        Event::Written(told) => {
            let _ = told.send(());
            marker
        }
    }
}
fn on_disk(events: Receiver<Event>) {
    let mut marker = None;
    for event in events {
        let was = marker.clone();
        marker = next(marker, event);
        match (&was, &marker) {
            (_, Some(now)) if was != marker => {
                let text = serde_json::to_vec(&now.says).unwrap_or_default();
                let _ = orden_base::paths::write_atomically(&now.path, &text);
            }
            (Some(was), None) => {
                let _ = std::fs::remove_file(&was.path);
            }
            _ => {}
        }
    }
}
fn say(event: Event) {
    static KEEPER: OnceLock<Sender<Event>> = OnceLock::new();
    let keeper = KEEPER.get_or_init(|| {
        let (keeper, events) = channel();
        orden_base::lane::aside(move || on_disk(events));
        keeper
    });
    let _ = keeper.send(event);
}
pub fn written() -> bool {
    let (told, heard) = channel();
    say(Event::Written(told));
    heard.recv_timeout(ON_DISK_WITHIN).is_ok()
}
pub fn marker(dir: &Path) -> PathBuf {
    dir.join(MARKER)
}
pub struct Before {
    pub last: Option<Running>,
    pub booted: Option<u64>,
    pub version: String,
}
pub fn after_last_run(dir: &Path, before: &Before) -> Vec<Report> {
    let mut found = Vec::new();
    let stub = native::stub_path(dir);
    let crashed = std::fs::read_to_string(&stub).ok().and_then(|text| native::read_stub(&text));
    let _ = std::fs::remove_file(&stub);
    if let Some(crash) = crashed {
        let mut report = crash.report;
        if let Some(facts) = report::facts() {
            report.app = facts.app.clone();
            report.system = facts.system.clone();
            let from = before.last.as_ref().map_or(0, |last| last.started);
            report.log = report::log_tail(&facts.log, Some((from, crash.at)));
        }
        if !crash.version.is_empty() {
            report.app.version = crash.version;
        }
        found.push(report);
    }
    for mut ongoing in report::ongoing_in(dir) {
        ongoing.killed = Some(true);
        found.push(ongoing);
    }
    if let Some(last) = &before.last {
        let rebooted = before.booted.is_some_and(|booted| booted > last.alive);
        let updated = last.version != before.version;
        if found.is_empty() && !last.leaving && !last.reported && !rebooted && !updated {
            found.push(ended(last));
        }
    }
    found
}
fn ended(last: &Running) -> Report {
    let mut report = report::fresh(
        "exit",
        &format!(
            "Orden ended without quitting, {} after it started",
            spoken(last.alive.saturating_sub(last.started))
        ),
    );
    report.at = last.alive;
    report.app.version.clone_from(&last.version);
    report.breadcrumbs.clone_from(&last.breadcrumbs);
    report.open = None;
    report.resources = None;
    report.log = report::facts()
        .map(|facts| report::log_tail(&facts.log, Some((last.started, last.alive + 60_000))))
        .unwrap_or_default();
    report
}
fn spoken(millis: u64) -> String {
    let seconds = millis / 1000;
    if seconds < 120 {
        format!("{seconds} s")
    } else if seconds < 7200 {
        format!("{} min", seconds / 60)
    } else {
        format!("{} h", seconds / 3600)
    }
}
pub fn read(dir: &Path) -> Option<Running> {
    let text = std::fs::read(marker(dir)).ok()?;
    serde_json::from_slice(&text).ok()
}
pub fn begin(dir: &Path, version: &str) {
    let now = orden_base::clock::now();
    let mine = Running {
        version: version.to_owned(),
        pid: std::process::id(),
        started: now,
        alive: now,
        ..Running::default()
    };
    say(Event::Began(Marker { path: marker(dir), says: mine }));
}
pub fn alive() {
    let crumbs = report::crumbs();
    let last = crumbs[crumbs.len().saturating_sub(MOST_CRUMBS)..].to_vec();
    say(Event::Alive(orden_base::clock::now(), last));
}
pub fn reported() {
    say(Event::Reported);
    written();
}
pub fn leaving(now: impl FnOnce() -> bool + Send + 'static) {
    say(Event::Leaving(Box::new(now)));
}
pub fn ended_well() {
    say(Event::Ended);
    written();
}
#[cfg(test)]
mod tests {
    use super::{after_last_run, marker, Before, Running};
    use crate::crashes::report::{keep_in, Report};

    fn last(alive: u64) -> Running {
        Running { version: "1.0.0".to_owned(), pid: 7, started: 1000, alive, ..Running::default() }
    }
    fn before(last: Option<Running>, booted: u64) -> Before {
        Before { last, booted: Some(booted), version: "1.0.0".to_owned() }
    }
    const RACING: &str = "ORDEN_EXIT_RACE_DIR";
    #[test]
    fn a_quit_while_the_marker_is_being_written_never_leaves_it_behind() {
        if let Some(dir) = std::env::var_os(RACING) {
            let dir = std::path::Path::new(&dir);
            for round in 0..300 {
                super::begin(dir, "1.0.0");
                let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
                let writing = {
                    let stop = stop.clone();
                    orden_base::lane::beside(move || {
                        while !stop.load(std::sync::atomic::Ordering::SeqCst) {
                            super::alive();
                        }
                    })
                };
                std::thread::sleep(std::time::Duration::from_micros(200 + round % 7 * 50));
                super::ended_well();
                stop.store(true, std::sync::atomic::Ordering::SeqCst);
                writing.join();
                assert!(!marker(dir).exists(), "left behind in round {round}");
            }
        } else {
            let dir = tempfile::tempdir().expect("a folder");
            let status = std::process::Command::new(std::env::current_exe().expect("the tests"))
                .args([
                    "--exact",
                    "crashes::exit::tests::a_quit_while_the_marker_is_being_written_never_leaves_it_behind",
                    "--test-threads=1",
                ])
                .env(RACING, dir.path())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .expect("the child ran");
            assert!(status.success(), "the marker was left behind");
        }
    }
    #[test]
    fn a_disk_that_does_not_answer_holds_only_the_exit_and_that_for_its_limit() {
        let dir = tempfile::tempdir().expect("a folder");
        let (answers, disk) = std::sync::mpsc::channel::<()>();
        super::begin(dir.path(), "1.0.0");
        assert!(super::written());
        super::leaving(move || disk.recv().is_err());
        let asked = std::time::Instant::now();
        super::alive();
        super::leaving(|| true);
        assert!(asked.elapsed() < super::ON_DISK_WITHIN / 2);
        super::ended_well();
        assert!(asked.elapsed() < super::ON_DISK_WITHIN * 2);
        assert!(marker(dir.path()).exists());
        drop(answers);
        assert!(super::written());
        assert!(!marker(dir.path()).exists());
    }
    #[test]
    fn a_run_that_ended_without_quitting_is_reported_once_it_is_seen() {
        let dir = tempfile::tempdir().expect("a folder");
        let found = after_last_run(dir.path(), &before(Some(last(90_000)), 10));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, "exit");
        assert_eq!(found[0].summary, "Orden ended without quitting, 89 s after it started");
        assert_eq!(found[0].at, 90_000);
    }
    #[test]
    fn a_run_ended_by_a_restart_an_update_or_a_quit_is_not_reported() {
        let dir = tempfile::tempdir().expect("a folder");
        assert!(after_last_run(dir.path(), &before(Some(last(90_000)), 100_000)).is_empty());
        let mut leaving = last(90_000);
        leaving.leaving = true;
        assert!(after_last_run(dir.path(), &before(Some(leaving), 10)).is_empty());
        let mut older = last(90_000);
        older.version = "0.9.0".to_owned();
        assert!(after_last_run(dir.path(), &before(Some(older), 10)).is_empty());
        assert!(after_last_run(dir.path(), &before(None, 10)).is_empty());
        assert!(!marker(dir.path()).exists());
    }
    #[test]
    fn a_freeze_the_last_run_was_killed_in_is_reported_as_killed_and_alone() {
        let dir = tempfile::tempdir().expect("a folder");
        let freeze = Report {
            v: 1,
            id: "00112233445566778899aabbccddeeff".to_owned(),
            kind: "freeze".to_owned(),
            held: Some(41_000),
            ..Report::default()
        };
        keep_in(dir.path(), &freeze, true).expect("kept");
        let found = after_last_run(dir.path(), &before(Some(last(90_000)), 10));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, "freeze");
        assert_eq!(found[0].killed, Some(true));
    }
    #[test]
    fn a_native_crash_the_last_run_wrote_is_reported_in_place_of_its_exit() {
        let dir = tempfile::tempdir().expect("a folder");
        orden_base::paths::put(
            dir.path().join(crate::crashes::native::STUB),
            "orden-crash 1\nat 5000\nversion 1.0.0\nwhat SIGSEGV\ncode 0x1\naddress 0x0\nthread main\nmain 1\nframe orden\t0x10\t\n",
        )
        .expect("a stub");
        let found = after_last_run(dir.path(), &before(Some(last(90_000)), 10));
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, "crash");
        assert_eq!(found[0].app.version, "1.0.0");
        assert!(!dir.path().join(crate::crashes::native::STUB).exists());
    }
}
