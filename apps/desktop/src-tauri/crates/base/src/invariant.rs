use crate::Held as _;
use std::collections::BTreeSet;
use std::sync::{Mutex, OnceLock};

static REPORT: OnceLock<fn(&'static str)> = OnceLock::new();
static SEEN: Mutex<BTreeSet<&'static str>> = Mutex::new(BTreeSet::new());
pub fn reported_by(report: fn(&'static str)) {
    let _ = REPORT.set(report);
}
pub fn stands(holds: bool, name: &'static str) -> bool {
    let first = REPORT.get().filter(|_| !holds && SEEN.held().insert(name));
    if let Some(report) = first {
        report(name);
    }
    assert!(holds || !cfg!(debug_assertions), "the invariant {name} does not hold");
    holds
}
