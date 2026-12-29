use orden_base::watched::Watched;
use std::collections::BTreeMap;
use std::time::Duration;
use tauri::{Manager as _, Webview};

const ANSWERS_WITHIN: Duration = Duration::from_secs(10);
const LOOK: Duration = Duration::from_millis(200);
static LOADS: Watched<Loads> = Watched::new(Loads { last: 0, unanswered: BTreeMap::new() });
struct Loads {
    last: u64,
    unanswered: BTreeMap<String, u64>,
}
impl Loads {
    fn ended(&mut self, label: &str) -> Option<u64> {
        if self.unanswered.contains_key(label) {
            return None;
        }
        self.last += 1;
        self.unanswered.insert(label.to_owned(), self.last);
        Some(self.last)
    }
    fn is_unanswered(&self, label: &str, load: u64) -> bool {
        self.unanswered.get(label) == Some(&load)
    }
    fn given_up(&mut self, label: &str, load: u64) -> bool {
        let unanswered = self.is_unanswered(label, load);
        if unanswered {
            self.over(label);
        }
        unanswered
    }
    fn over(&mut self, label: &str) {
        self.unanswered.remove(label);
    }
}
pub fn ended(page: &Webview) {
    if page.label().starts_with(orden_base::labels::PRINT) {
        let _ = page.reload();
        return;
    }
    let Some(load) = LOADS.change(|loads| loads.ended(page.label())) else {
        return;
    };
    let _ = page.reload();
    let page = page.clone();
    orden_base::lane::aside(move || {
        let label = page.label();
        if LOADS.until(ANSWERS_WITHIN, |loads| !loads.is_unanswered(label, load)) {
            return;
        }
        let say = |said: &str| orden_base::logs::say(page.app_handle(), "error", said);
        say(&format!("the page of {label} ended and did not come back"));
        let again = load_again(label, load).unwrap_or_else(|error| {
            say(&format!("nobody can be asked about {label}, so its window closes: {error}"));
            false
        });
        if !LOADS.change(|loads| loads.given_up(label, load)) {
            return;
        }
        if again {
            ended(&page);
        } else {
            orden_web::web_cookies::end(&page.window());
        }
    });
}
fn load_again(label: &str, load: u64) -> std::io::Result<bool> {
    let mut question = crate::handover::asked(LOAD_IT, true)?;
    while !LOADS.until(LOOK, |loads| !loads.is_unanswered(label, load)) {
        if let Some(said) = question.try_wait()? {
            return Ok(said.success());
        }
    }
    let _ = question.kill();
    question.wait().map(|_| false)
}
const LOAD_IT: &str = "This page crashed.\n\nReload it? Cancel closes its window.";
#[tauri::command]
pub fn page_ready(webview: Webview) {
    over(webview.label());
}
pub fn over(label: &str) {
    LOADS.change(|loads| loads.over(label));
}
#[cfg(test)]
mod tests {
    use super::Loads;

    #[test]
    fn a_page_that_ended_is_loaded_again_each_time_and_once_until_it_answers() {
        let mut loads = Loads { last: 0, unanswered: std::collections::BTreeMap::new() };
        assert_eq!(loads.ended("main"), Some(1));
        assert_eq!(loads.ended("orden-2"), Some(2));
        assert_eq!(loads.ended("main"), None);
        assert!(loads.is_unanswered("main", 1));
        loads.over("main");
        assert_eq!(loads.ended("main"), Some(3));
        assert!(!loads.given_up("main", 1), "the wait for the first load speaks for the second");
        assert!(loads.given_up("orden-2", 2));
        assert_eq!(loads.ended("orden-2"), Some(4));
    }
}
