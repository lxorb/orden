use crate::web_load::Load;
use crate::web_tabs::Moved;
use orden_base::wire::Wire;
use orden_base::Held as _;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const STEADY: Duration = Duration::from_millis(100);
struct Kept<L, T> {
    last: Instant,
    load: L,
    held: Option<T>,
    waiting: bool,
}
pub struct Steady<L, T> {
    tabs: HashMap<String, Kept<L, T>>,
}
impl<L, T> Default for Steady<L, T> {
    fn default() -> Self {
        Self { tabs: HashMap::new() }
    }
}
impl<L: PartialEq, T> Steady<L, T> {
    #[cfg(test)]
    pub fn told(&mut self, tab: &str, load: L, one: T, now: Instant) -> (Vec<T>, Option<Duration>) {
        self.told_over(tab, load, one, now, |_, newer| newer)
    }
    pub fn told_over(
        &mut self,
        tab: &str,
        load: L,
        one: T,
        now: Instant,
        over: impl FnOnce(T, T) -> T,
    ) -> (Vec<T>, Option<Duration>) {
        let Some(kept) = self.tabs.get_mut(tab) else {
            self.tabs.insert(tab.to_string(), Kept { last: now, load, held: None, waiting: false });
            return (vec![one], None);
        };
        if kept.load != load {
            let mut out: Vec<T> = kept.held.take().into_iter().collect();
            out.push(one);
            kept.last = now;
            kept.load = load;
            return (out, None);
        }
        let since = now.saturating_duration_since(kept.last);
        if !kept.waiting && since >= STEADY {
            kept.last = now;
            return (vec![one], None);
        }
        kept.held = Some(match kept.held.take() {
            Some(older) => over(older, one),
            None => one,
        });
        if kept.waiting {
            return (Vec::new(), None);
        }
        kept.waiting = true;
        (Vec::new(), Some(STEADY.saturating_sub(since)))
    }
    pub fn due(&mut self, tab: &str, now: Instant) -> Option<T> {
        let kept = self.tabs.get_mut(tab)?;
        kept.waiting = false;
        let one = kept.held.take()?;
        kept.last = now;
        Some(one)
    }
    pub fn forget(&mut self, tab: &str) {
        self.tabs.remove(tab);
    }
}
const MOVED: Wire<Moved> = Wire::new("orden://web-tab");
type Said = (String, Moved);
fn said_over((_, older): Said, (window, mut newer): Said) -> Said {
    for (now, was) in [(&mut newer.url, older.url), (&mut newer.title, older.title)] {
        if now.is_empty() {
            *now = was;
        }
    }
    (window, newer)
}
static TOLD: LazyLock<Mutex<Steady<Load, Said>>> = LazyLock::new(Mutex::default);
fn told<R>(look: impl FnOnce(&mut Steady<Load, Said>) -> R) -> R {
    look(&mut TOLD.held())
}
pub fn say(app: &tauri::AppHandle, window: &str, moved: Moved) {
    let (tab, load) = (moved.tab.clone(), moved.load.clone());
    let (now, later) = told(|all| {
        all.told_over(&tab, load, (window.to_string(), moved), Instant::now(), said_over)
    });
    for (window, one) in now {
        let _ = MOVED.tell(app, &window, &one);
    }
    let Some(wait) = later else {
        return;
    };
    let app = app.clone();
    orden_base::lane::aside(move || {
        std::thread::sleep(wait);
        if let Some((window, one)) = told(|all| all.due(&tab, Instant::now())) {
            let _ = MOVED.tell(&app, &window, &one);
        }
    });
}
pub fn forget(tab: &str) {
    told(|all| all.forget(tab));
}
#[cfg(test)]
mod tests {
    use super::{said_over, Load, Moved, Steady, STEADY};
    use std::time::{Duration, Instant};

    #[test]
    fn a_page_s_first_word_and_each_after_a_quiet_spell_go_at_once() {
        let mut steady = Steady::default();
        let at = Instant::now();
        assert_eq!(steady.told("t", false, 1, at), (vec![1], None));
        assert_eq!(steady.told("t", false, 2, at + STEADY), (vec![2], None));
    }
    #[test]
    fn a_storm_of_titles_reaches_the_window_as_its_last_one_each_tenth_of_a_second() {
        let mut steady = Steady::default();
        let at = Instant::now();
        let mut sent = vec![];
        let mut waits = 0;
        sent.extend(steady.told("t", false, 0, at).0);
        for one in 1..=1000 {
            let now = at + Duration::from_micros(50 * one);
            let (out, wait) = steady.told("t", false, one, now);
            sent.extend(out);
            if let Some(wait) = wait {
                waits += 1;
                assert!(wait <= STEADY);
            }
        }
        assert_eq!(sent, vec![0]);
        assert_eq!(waits, 1);
        assert_eq!(steady.due("t", at + STEADY), Some(1000));
        assert_eq!(steady.due("t", at + STEADY), None);
    }
    #[test]
    fn a_load_starting_or_ending_is_never_held_back_nor_merged_away() {
        let mut steady = Steady::default();
        let at = Instant::now();
        steady.told("t", false, "titled", at);
        assert_eq!(steady.told("t", false, "retitled", at).0, Vec::<&str>::new());
        assert_eq!(steady.told("t", true, "loading", at), (vec!["retitled", "loading"], None));
        assert_eq!(steady.told("t", false, "loaded", at), (vec!["loaded"], None));
        assert_eq!(steady.due("t", at + STEADY), None);
    }
    #[test]
    fn a_title_held_back_is_not_lost_to_a_later_word_that_carries_none() {
        let mut steady = Steady::default();
        let at = Instant::now();
        let word = |url: &str, title: &str| {
            let (tab, url, title) = ("t".into(), url.into(), title.into());
            (
                "main".into(),
                Moved { tab, url, title, back: false, forward: false, load: Load::Waiting },
            )
        };
        steady.told_over("t", false, word("http://a/", "carry"), at, said_over);
        let held = steady.told_over("t", false, word("http://a/", "carried {}"), at, said_over);
        assert!(held.0.is_empty());
        let after = steady.told_over("t", false, word("http://a/b", ""), at, said_over);
        assert!(after.0.is_empty());
        let (_, sent) = steady.due("t", at + STEADY).unwrap();
        assert_eq!(sent.title, "carried {}");
        assert_eq!(sent.url, "http://a/b");
    }
    #[test]
    fn each_tab_keeps_its_own_pace_and_a_closed_one_is_forgotten() {
        let mut steady = Steady::default();
        let at = Instant::now();
        steady.told("a", false, 1, at);
        assert_eq!(steady.told("b", false, 2, at), (vec![2], None));
        steady.forget("a");
        assert_eq!(steady.told("a", false, 3, at), (vec![3], None));
    }
}
