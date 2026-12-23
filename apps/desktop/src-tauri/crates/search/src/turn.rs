use std::cell::Cell;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use orden_base::Held as _;
use serde::Deserialize;

#[derive(Deserialize)]
pub struct Asked {
    pub(crate) id: u32,
    pub(crate) lane: Option<String>,
}
#[derive(Default, Clone)]
pub struct Turn {
    latest: Arc<AtomicU32>,
    mine: u32,
}
impl Turn {
    pub(crate) fn of(asked: Asked) -> Self {
        static LANES: Mutex<BTreeMap<String, Arc<AtomicU32>>> = Mutex::new(BTreeMap::new());
        let Some(lane) = asked.lane else {
            return Self::default();
        };
        let mut lanes = LANES.held();
        lanes.retain(|_, latest| Arc::strong_count(latest) > 1);
        let latest = Arc::clone(lanes.entry(lane).or_default());
        latest.fetch_max(asked.id, Ordering::Relaxed);
        Self { latest, mine: asked.id }
    }
    pub(crate) fn over(&self) -> bool {
        self.latest.load(Ordering::Relaxed) > self.mine
    }
}
pub(crate) struct Budget {
    pub(crate) left: Cell<usize>,
    pub(crate) turn: Turn,
}
impl Budget {
    pub(crate) fn new(left: usize, turn: &Turn) -> Self {
        Self { left: Cell::new(left), turn: turn.clone() }
    }
}
#[cfg(test)]
mod tests {
    use super::{Asked, Turn};
    use crate::matcher::{Matcher, Note};
    use crate::query::Query;

    #[test]
    fn a_later_search_of_the_same_lane_ends_the_earlier_one_in_the_middle_of_a_note() {
        let ask = |id, lane: Option<&str>| Turn::of(Asked { id, lane: lane.map(str::to_owned) });
        let searches = |turn: &Turn| {
            let query = Query::Regex { source: "a+!".to_owned(), fold: false, refused: false };
            let note = Note::new("/a.md", "a.md", "a", "aa!");
            !Matcher::in_turn(query, turn.clone()).hits(&note, 1).is_empty()
        };
        let (alone, other) = (ask(1, None), ask(1, Some("other page")));
        let first = ask(1, Some("page"));
        assert!(searches(&first));
        let second = ask(2, Some("page"));
        assert!(first.over() && !searches(&first));
        let late = ask(1, Some("page"));
        assert!(late.over(), "a search heard late does not end the one after it");
        for turn in [alone, other, second] {
            assert!(!turn.over() && searches(&turn));
        }
    }
}
