use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::results::{self, Outcome};

const APPROVAL_WAIT: Duration = Duration::from_secs(7 * 60);
const APPROVAL_LOOK: Duration = Duration::from_millis(400);
const HELPER_WAIT: Duration = Duration::from_secs(9 * 60);
type Once<'a> = &'a dyn Fn(&str, &Value) -> Outcome;
pub fn settled(verb: &str, args: &Value, in_a_chat: bool, once: Once) -> Outcome {
    let started = Instant::now();
    let outcome = once(verb, args);
    if verb == "ask_reader" && in_a_chat {
        return waited(verb, outcome, started + APPROVAL_WAIT, once);
    }
    if verb == "run_agent" || verb == "agent_result" {
        return waited("agent_result", outcome, Instant::now() + HELPER_WAIT, once);
    }
    let Outcome::Asked { approval, .. } = &outcome else {
        return outcome;
    };
    if !in_a_chat {
        return outcome;
    }
    match answered(approval, once) {
        Some(true) => once(verb, args),
        Some(false) => Outcome::failed("denied", "the reader said no"),
        None => outcome,
    }
}
fn waited(verb: &str, mut outcome: Outcome, until: Instant, once: Once) -> Outcome {
    while let Some(args) = results::again(&outcome).filter(|_| Instant::now() < until) {
        outcome = once(verb, &args);
    }
    outcome
}
fn answered(approval: &str, once: Once) -> Option<bool> {
    let started = Instant::now();
    while started.elapsed() < APPROVAL_WAIT {
        let Outcome::Done { result, .. } = once("approval_status", &json!({ "id": approval }))
        else {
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
