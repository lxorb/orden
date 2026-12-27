use orden_base::watched::Watched;
use orden_base::Held as _;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::AppHandle;

use crate::shell::tell;
use crate::verbs::Event;

static TURNS: Watched<Turns> = Watched::new(Turns { all: 0, threads: BTreeMap::new() });
static STOPPED: AtomicBool = AtomicBool::new(false);
static HALTED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
struct Turns {
    all: u64,
    threads: BTreeMap<String, Turn>,
}
struct Turn {
    id: usize,
    ended: u64,
}
impl Turns {
    fn of(&mut self, thread: &str) -> &mut Turn {
        let id = self.threads.len();
        self.threads.entry(thread.to_owned()).or_insert(Turn { id, ended: 0 })
    }
    fn past(&self, since: Since) -> bool {
        self.all != since.all
            || since.thread.is_some_and(|(id, ended)| {
                self.threads.values().any(|turn| turn.id == id && turn.ended != ended)
            })
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Since {
    all: u64,
    thread: Option<(usize, u64)>,
}
pub fn generation() -> Since {
    Since { all: TURNS.seen().all, thread: None }
}
pub fn since_for(caller: &crate::Caller) -> Since {
    let thread = caller.thread().map(|thread| {
        TURNS.change(|turns| {
            let turn = turns.of(thread);
            (turn.id, turn.ended)
        })
    });
    Since { thread, ..generation() }
}
pub fn cancelled(since: Since) -> bool {
    TURNS.seen().past(since)
}
pub fn cancelled_within(since: Since, patience: Duration) -> bool {
    TURNS.until(patience, |turns| turns.past(since))
}
pub fn end_thread(app: &AppHandle, thread: &str) {
    ended(thread);
    for approval in crate::approvals::ended_in(thread) {
        tell(app, Event::Answered { approval });
    }
    crate::questions::end_thread(app, thread);
    tell(app, Event::Ended { thread: thread.to_owned() });
}
fn turn(change: impl FnOnce(&mut Turns)) {
    TURNS.change(change);
    if let Some(host) = crate::host() {
        (host.turned)();
    }
}
pub fn ended(thread: &str) {
    turn(|turns| turns.of(thread).ended += 1);
    crate::process::end_thread(thread);
}
pub fn stopped() -> bool {
    STOPPED.load(Ordering::SeqCst)
}
pub fn stopped_for(agent: &str) -> bool {
    stopped() || HALTED.held().contains(agent)
}
pub fn halted() -> Vec<String> {
    HALTED.held().iter().cloned().collect()
}
pub fn halt(app: &AppHandle, agent: &str) {
    let fresh = HALTED.held().insert(agent.to_string());
    crate::process::end_all(Some(agent));
    crate::questions::end_all(app, Some(agent));
    if fresh {
        tell(app, Event::Paused { agent: agent.to_string() });
    }
}
pub fn quitting() {
    crate::process::end_for_good();
}
pub fn stop(app: &AppHandle) -> bool {
    turn(|turns| turns.all += 1);
    let again = STOPPED.swap(true, Ordering::SeqCst);
    crate::process::end_all(None);
    crate::questions::end_all(app, None);
    if again {
        if let Some(host) = crate::host() {
            (host.close_tabs)(app);
        }
    }
    tell(app, Event::Stopped { closed: again });
    again
}
pub fn resume(app: &AppHandle, agent: Option<&str>) {
    let mut halted = HALTED.held();
    if let Some(agent) = agent {
        halted.remove(agent);
    } else {
        STOPPED.store(false, Ordering::SeqCst);
        halted.clear();
    }
    drop(halted);
    tell(app, Event::Resumed { agent: agent.unwrap_or_default().to_string() });
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_is_cancelled_by_the_count_moving_on() {
        let mut turns = Turns { all: 0, threads: BTreeMap::new() };
        let one = turns.of("one").id;
        let started = [None, Some((one, 0)), Some((turns.of("two").id, 0))]
            .map(|thread| Since { all: 0, thread });
        let past = |turns: &Turns| started.map(|since| turns.past(since));
        assert_eq!(past(&turns), [false; 3]);
        turns.of("one").ended += 1;
        assert_eq!(past(&turns), [false, true, false]);
        turns.all += 1;
        assert_eq!(past(&turns), [true; 3]);
    }
    #[test]
    fn one_agent_stopped_is_that_agent_and_nobody_else() {
        HALTED.held().insert("halting".into());
        assert!(stopped_for("halting"));
        assert!(!stopped_for("someone-else"));
        assert!(halted().contains(&"halting".to_string()));
        HALTED.held().remove("halting");
        assert!(!stopped_for("halting"));
    }
}
