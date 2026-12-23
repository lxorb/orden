use orden_base::Held as _;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;

use tauri::AppHandle;

use crate::shell::tell;
use crate::verbs::Event;

static GENERATION: AtomicU64 = AtomicU64::new(0);
static STOPPED: AtomicBool = AtomicBool::new(false);
static HALTED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
static THREADS: Mutex<BTreeMap<String, Turns>> = Mutex::new(BTreeMap::new());
static NEXT_THREAD: AtomicU64 = AtomicU64::new(1);
#[derive(Clone, Copy)]
struct Turns {
    id: u64,
    ended: u64,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Since {
    all: u64,
    thread: Option<(u64, u64)>,
}
pub fn generation() -> Since {
    Since { all: GENERATION.load(Ordering::SeqCst), thread: None }
}
fn turns_of<R>(thread: &str, then: impl FnOnce(&mut Turns) -> R) -> R {
    let mut all = THREADS.held();
    let fresh = || Turns { id: NEXT_THREAD.fetch_add(1, Ordering::SeqCst), ended: 0 };
    then(all.entry(thread.to_owned()).or_insert_with(fresh))
}
pub fn since_for(caller: &crate::Caller) -> Since {
    let thread = caller.thread().map(|thread| turns_of(thread, |turns| (turns.id, turns.ended)));
    Since { thread, ..generation() }
}
pub fn cancelled(since: Since) -> bool {
    GENERATION.load(Ordering::SeqCst) != since.all
        || since.thread.is_some_and(|(id, ended)| {
            THREADS.held().values().any(|turns| turns.id == id && turns.ended != ended)
        })
}
pub fn end_thread(app: &AppHandle, thread: &str) {
    ended(thread);
    for approval in crate::approvals::ended_in(thread) {
        tell(app, Event::Answered { approval });
    }
    tell(app, Event::Ended { thread: thread.to_owned() });
}
pub fn ended(thread: &str) {
    turns_of(thread, |turns| turns.ended += 1);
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
    if fresh {
        tell(app, Event::Paused { agent: agent.to_string() });
    }
}
pub fn quitting() {
    crate::process::end_for_good();
}
pub fn stop(app: &AppHandle) -> bool {
    GENERATION.fetch_add(1, Ordering::SeqCst);
    let again = STOPPED.swap(true, Ordering::SeqCst);
    crate::process::end_all(None);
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
        let started = generation();
        assert!(!cancelled(started));
        GENERATION.fetch_add(1, Ordering::SeqCst);
        assert!(cancelled(started));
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
