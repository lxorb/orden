use orden_base::Held as _;
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::report::{self, Report};
use orden_base::clock::millis;

pub const HUNG: Duration = Duration::from_secs(10);
const LATE_TICK: Duration = Duration::from_secs(3);
const REWRITTEN: Duration = Duration::from_secs(5);
struct Page {
    heard: Instant,
    visible: bool,
    whose: String,
    hung: Option<(Instant, Report)>,
    written: Option<Instant>,
}
#[derive(Default)]
pub struct Pages {
    pages: BTreeMap<String, Page>,
    looked: Option<Instant>,
}
pub enum Seen {
    Hung(String, Report),
    Still(Report),
    Answered(Report),
}
impl Pages {
    pub fn heard(&mut self, label: &str, whose: &str, visible: bool, at: Instant) -> Option<Seen> {
        let page = self.pages.entry(label.to_owned()).or_insert_with(|| Page {
            heard: at,
            visible,
            whose: whose.to_owned(),
            hung: None,
            written: None,
        });
        page.heard = at;
        page.visible = visible;
        let (since, mut report) = page.hung.take()?;
        report.held = Some(millis(at.saturating_duration_since(since) + HUNG));
        report.summary = summary(&page.whose, report.held.unwrap_or(0));
        Some(Seen::Answered(report))
    }
    pub fn gone(&mut self, label: &str) -> Option<Seen> {
        let page = self.pages.remove(label)?;
        let (since, mut report) = page.hung?;
        let held = millis(since.elapsed() + HUNG);
        report.held = Some(held);
        report.summary = summary(&page.whose, held);
        report.reason = Some("closed while unresponsive".to_owned());
        Some(Seen::Answered(report))
    }
    pub fn look(&mut self, at: Instant, window_answers: bool) -> Vec<Seen> {
        let late =
            self.looked.is_some_and(|before| at.saturating_duration_since(before) > LATE_TICK);
        self.looked = Some(at);
        let mut seen = Vec::new();
        for (label, page) in &mut self.pages {
            if late || !window_answers {
                page.heard = at;
                continue;
            }
            if let Some((since, report)) = &mut page.hung {
                if page
                    .written
                    .is_some_and(|written| at.saturating_duration_since(written) >= REWRITTEN)
                {
                    let held = at.saturating_duration_since(*since) + HUNG;
                    report.held = Some(millis(held));
                    report.summary = summary(&page.whose, millis(held));
                    page.written = Some(at);
                    seen.push(Seen::Still(report.clone()));
                }
                continue;
            }
            if !page.visible || at.saturating_duration_since(page.heard) < HUNG {
                continue;
            }
            let mut report = report::fresh("engine", &summary(&page.whose, millis(HUNG)));
            report.process = Some("renderer".to_owned());
            report.reason = Some("unresponsive".to_owned());
            report.held = Some(millis(HUNG));
            page.hung = Some((at, report.clone()));
            page.written = Some(at);
            seen.push(Seen::Hung(label.clone(), report));
        }
        seen
    }
}
fn summary(whose: &str, held: u64) -> String {
    format!("{whose} page did not answer for {} s", held / 1000)
}
static PAGES: Mutex<Pages> = Mutex::new(Pages { pages: BTreeMap::new(), looked: None });
fn with<T>(work: impl FnOnce(&mut Pages) -> T) -> T {
    work(&mut PAGES.held())
}
impl Pages {
    pub fn shown(&self, label: &str) -> bool {
        self.pages.get(label).is_none_or(|page| page.visible)
    }
    fn stacked(&mut self, label: &str, id: &str, stack: String) -> Option<Report> {
        let (_, report) = self.pages.get_mut(label)?.hung.as_mut()?;
        if report.id != id {
            return None;
        }
        report.stack = Some(stack);
        Some(report.clone())
    }
}
fn kept(seen: Seen) {
    match seen {
        Seen::Hung(label, report) => {
            report::keep(&report, true);
            orden_base::lane::aside(move || {
                let Some(stack) = crate::crashes::page_stack(&label) else { return };
                if let Some(report) = with(|pages| pages.stacked(&label, &report.id, stack)) {
                    report::keep(&report, true);
                }
            });
        }
        Seen::Still(report) => report::keep(&report, true),
        Seen::Answered(report) => report::keep(&report, false),
    }
}
pub fn heard(label: &str, whose: &str, visible: bool) -> bool {
    let (before, seen, count) = with(|pages| {
        let before = pages.pages.len();
        let seen = pages.heard(label, whose, visible, Instant::now());
        (before, seen, pages.pages.len())
    });
    report::windows(count);
    if let Some(seen) = seen {
        kept(seen);
    }
    count > before
}
pub fn shown(label: &str) -> bool {
    with(|pages| pages.shown(label))
}
pub fn gone(label: &str) {
    let (seen, count) = with(|pages| (pages.gone(label), pages.pages.len()));
    if let Some(seen) = seen {
        kept(seen);
    }
    report::windows(count);
}
pub fn look(window_answers: bool) {
    for seen in with(|pages| pages.look(Instant::now(), window_answers)) {
        kept(seen);
    }
}
#[cfg(test)]
mod tests {
    use super::{Pages, Seen, HUNG};
    use std::time::{Duration, Instant};

    #[test]
    fn a_page_that_stops_answering_while_the_window_answers_is_a_hung_renderer() {
        let mut pages = Pages::default();
        let start = Instant::now();
        assert!(pages.heard("main", "The window’s", true, start).is_none());
        let mut at = start;
        let mut hung = None;
        while at < start + HUNG + Duration::from_secs(4) {
            at += Duration::from_millis(500);
            for seen in pages.look(at, true) {
                if let Seen::Hung(_, report) = seen {
                    assert!(hung.is_none(), "one hang, one report");
                    hung = Some(report);
                }
            }
        }
        let hung = hung.expect("the hang was seen");
        assert_eq!(hung.kind, "engine");
        assert_eq!(hung.process.as_deref(), Some("renderer"));
        assert_eq!(hung.reason.as_deref(), Some("unresponsive"));
        let Some(Seen::Answered(done)) = pages.heard("main", "The window’s", true, at) else {
            panic!("the page answered again");
        };
        assert_eq!(done.id, hung.id);
        assert!(done.held.is_some_and(|held| held >= 13_000));
    }
    #[test]
    fn a_page_is_not_hung_while_hidden_while_the_window_is_stuck_or_after_a_sleep() {
        let mut pages = Pages::default();
        let start = Instant::now();
        pages.heard("hidden", "A document window’s", false, start);
        pages.heard("stuck", "The window’s", true, start);
        let mut at = start;
        for _ in 0..40 {
            at += Duration::from_millis(500);
            assert!(pages.look(at, false).iter().all(|seen| !matches!(seen, Seen::Hung(..))));
        }
        pages.heard("hidden", "A document window’s", false, at);
        assert!(!pages.shown("hidden"));
        assert!(pages.shown("stuck"));
        assert!(pages.shown("never heard"));
        at += Duration::from_secs(60);
        assert!(pages.look(at, true).is_empty(), "a sleep is not a hang");
        for _ in 0..10 {
            at += Duration::from_millis(500);
            assert!(pages.look(at, true).is_empty());
        }
    }
}
