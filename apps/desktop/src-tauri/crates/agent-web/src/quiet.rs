use orden_base::watched::Watched;
use orden_base::Held as _;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::AppHandle;

use crate::cdp::{self, Answered, Heard};
use orden_agents::verbs::{Dialog, DialogKind, Download, DownloadState};

const DIALOG_PATIENCE: Duration = Duration::from_secs(30);
pub const MOST_DOWNLOAD: i64 = 500 * 1024 * 1024;
pub const STUBS: &str = r"(() => {
  const nothing = () => undefined
  try { Object.defineProperty(window, 'print', { value: nothing, writable: false, configurable: false }) } catch (_) {}
  for (const kind of [window.HTMLInputElement, window.HTMLSelectElement]) {
    try { if (kind && kind.prototype.showPicker) Object.defineProperty(kind.prototype, 'showPicker', { value: nothing, writable: false, configurable: false }) } catch (_) {}
  }
})()";
pub(crate) struct Asks {
    number: u64,
    dialog: Dialog,
    since: Instant,
    answer: Box<dyn FnOnce(Said) + Send>,
}
static DOWNLOADS: Mutex<Vec<(String, Download)>> = Mutex::new(Vec::new());
#[derive(Clone, Debug, Default)]
pub struct Said {
    pub accept: bool,
    pub text: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
}
impl Said {
    pub fn only(accept: bool) -> Self {
        Said { accept, ..Said::default() }
    }
    pub fn chosen<'a>(&self, offered: impl IntoIterator<Item = &'a str>) -> Option<usize> {
        if !self.accept {
            return None;
        }
        let wanted = self
            .text
            .as_deref()
            .map(str::trim)
            .filter(|one| !one.is_empty())
            .map(str::to_lowercase);
        let mut first = None;
        for (at, words) in offered.into_iter().enumerate() {
            first.get_or_insert(at);
            if wanted.as_deref().is_some_and(|wanted| words.to_lowercase().contains(wanted)) {
                return Some(at);
            }
        }
        if wanted.is_some() {
            None
        } else {
            first
        }
    }
}
#[derive(Clone)]
pub struct Owner {
    pub agent: String,
    pub tab: String,
    pub label: String,
}
pub fn dialog_of(label: &str) -> Option<(u64, Dialog)> {
    let page = cdp::known(label)?;
    let heard = page.seen();
    let held = heard.dialog.as_ref()?;
    let open_ms = orden_base::clock::millis(held.since.elapsed());
    Some((held.number, Dialog { open_ms, ..held.dialog.clone() }))
}
pub fn answer_dialog(page: &Watched<Heard>, number: u64, said: Said) -> Result<(), String> {
    let held = page.change(|heard| heard.dialog.take_if(|one| one.number == number));
    (held.ok_or("the page is holding no dialog")?.answer)(said);
    Ok(())
}
pub fn hold(label: &str, dialog: Dialog, answer: impl FnOnce(Said) + Send + 'static) {
    static NUMBER: AtomicU64 = AtomicU64::new(1);
    let number = NUMBER.fetch_add(1, Ordering::Relaxed);
    let late = Said::only(dialog.kind == DialogKind::Alert);
    let held = Asks { number, dialog, since: Instant::now(), answer: Box::new(answer) };
    let page = cdp::heard(label);
    let before = page.change(|heard| {
        heard.asked.iter().filter_map(Weak::upgrade).for_each(|one| nothing(&one));
        heard.dialog.replace(held)
    });
    if let Some(before) = before {
        (before.answer)(Said::only(false));
    }
    orden_base::lane::aside(move || {
        page.until(DIALOG_PATIENCE, |heard| {
            heard.dialog.as_ref().is_none_or(|one| one.number != number)
        });
        let _ = answer_dialog(&page, number, late);
    });
}
pub fn answers_too(label: &str, answered: &Arc<Answered>) {
    cdp::heard(label).change(|heard| {
        heard.asked.retain(|one| one.strong_count() > 0);
        heard.asked.push(Arc::downgrade(answered));
        if heard.dialog.is_some() {
            nothing(answered);
        }
    });
}
fn nothing(answered: &Answered) {
    let _ = answered.try_send(Ok(Value::Null));
}
pub fn release(label: &str) {
    drop(cdp::known(label).and_then(|page| page.change(|heard| heard.dialog.take())));
}
pub fn destination(app: &AppHandle, agent: &str, suggested: &str) -> Option<PathBuf> {
    let name = std::path::Path::new(suggested)
        .file_name()
        .map_or_else(|| std::ffi::OsString::from("download"), ToOwned::to_owned);
    let folder = orden_web::downloads::folder(app).ok()?.join("Orden agents").join(agent);
    orden_base::paths::made(&folder).ok()?;
    let name = orden_web::downloads::clean_name(&name);
    let taken: Vec<String> = DOWNLOADS
        .held()
        .iter()
        .filter(|(_, one)| one.state == DownloadState::Going)
        .map(|(_, one)| one.path.clone())
        .collect();
    Some(orden_web::downloads::free_path(&folder, &name, |path| {
        orden_web::downloads::on_disk(path)
            || taken.iter().any(|one| std::path::Path::new(one) == path)
    }))
}
pub fn noted(agent: &str, download: Download) {
    let mut all = DOWNLOADS.held();
    all.push((agent.to_string(), download));
    if all.len() > 500 {
        all.remove(0);
    }
}
pub fn moved(agent: &str, path: &str, state: DownloadState) {
    let mut all = DOWNLOADS.held();
    if let Some((_, one)) =
        all.iter_mut().rev().find(|(owner, one)| owner == agent && one.path == path)
    {
        if one.state == DownloadState::Going {
            one.state = state;
        }
    }
}
pub fn downloads_of(agent: &str, tab: Option<&str>) -> Vec<Download> {
    DOWNLOADS
        .held()
        .iter()
        .filter(|(owner, one)| owner == agent && tab.is_none_or(|tab| one.tab == tab))
        .map(|(_, one)| one.clone())
        .collect()
}
pub fn signing_in(realm: &str) -> String {
    let realm = realm.trim();
    if realm.is_empty() {
        "The site asks to sign in: answer with username and password".to_string()
    } else {
        format!("The site asks to sign in to {realm}: answer with username and password")
    }
}
pub fn certificates<'a>(offered: impl IntoIterator<Item = &'a str>) -> String {
    let all: Vec<&str> = offered.into_iter().collect();
    if all.is_empty() {
        "The site asks for a client certificate, and none is installed that it takes: accept to go on without one"
            .to_string()
    } else {
        format!(
            "The site asks for a client certificate: accept to present the first, or name one in text. Offered: {}",
            all.join("; ")
        )
    }
}
pub fn say(label: &str, level: &str, text: String) {
    cdp::heard(label).change(|heard| heard.say(level, text));
}
#[cfg(test)]
mod tests {
    use super::{answer_dialog, answers_too, certificates, dialog_of, hold};
    use super::{release, signing_in, Said, STUBS};
    use orden_agents::verbs::{AnswerDialog, Dialog, DialogKind};
    use serde_json::Value;
    use std::sync::{mpsc::sync_channel, Arc};

    fn alert(message: &str) -> Dialog {
        Dialog {
            kind: DialogKind::Alert,
            message: message.into(),
            default_text: None,
            url: String::new(),
            open_ms: 0,
        }
    }
    #[test]
    fn an_answer_reaches_the_dialog_it_was_meant_for_and_no_later_one() {
        let (said, heard) = sync_channel(4);
        let answers = |name: &'static str| {
            let said = said.clone();
            move |answer: Said| said.send((name, answer.accept)).expect("the test")
        };
        let page = crate::cdp::heard("answered");
        hold("answered", alert("one"), answers("one"));
        let (one, _) = dialog_of("answered").expect("held");
        hold("answered", alert("two"), answers("two"));
        assert_eq!(heard.try_recv(), Ok(("one", false)));
        assert!(answer_dialog(&page, one, Said::only(true)).is_err());
        let (two, dialog) = dialog_of("answered").expect("held");
        assert_eq!(dialog.message, "two");
        assert!(answer_dialog(&page, two, Said::only(true)).is_ok());
        assert_eq!(heard.try_recv(), Ok(("two", true)));
        assert!(dialog_of("answered").is_none());
    }
    #[test]
    fn a_dialog_answers_every_call_its_page_is_asked_before_and_while_it_is_held() {
        let ask = |label: &str| {
            let (answered, answer) = sync_channel(1);
            let answered = Arc::new(answered);
            answers_too(label, &answered);
            (answered, answer)
        };
        let (before, other) = (ask("held"), ask("other"));
        assert!(before.1.try_recv().is_err());
        hold("held", alert("Hello"), |_| ());
        assert_eq!(before.1.try_recv(), Ok(Ok(Value::Null)));
        assert_eq!(ask("held").1.try_recv(), Ok(Ok(Value::Null)));
        assert!(other.1.try_recv().is_err());
        release("held");
        assert!(ask("held").1.try_recv().is_err());
    }

    #[test]
    fn a_certificate_is_the_one_named_or_the_first() {
        let offered = ["CN=Ada Lovelace, O=Example", "CN=Build bot, O=Example"];
        let yes = Said::only(true);
        assert_eq!(yes.chosen(offered), Some(0));
        let named = Said { text: Some("build BOT".into()), ..Said::only(true) };
        assert_eq!(named.chosen(offered), Some(1));
        let missing = Said { text: Some("nobody".into()), ..Said::only(true) };
        assert_eq!(missing.chosen(offered), None);
        assert_eq!(Said::only(false).chosen(offered), None);
        assert_eq!(yes.chosen(std::iter::empty()), None);
    }
    #[test]
    fn the_agent_is_told_how_to_answer_a_sign_in_and_a_certificate() {
        assert!(signing_in("Staff").contains("sign in to Staff"));
        assert!(signing_in(" ").contains("username and password"));
        assert!(certificates(["CN=A", "CN=B"]).ends_with("CN=A; CN=B"));
        assert!(certificates(std::iter::empty()).contains("go on without one"));
    }
    #[test]
    fn browser_dialog_takes_a_user_name_and_a_password() {
        let answer: AnswerDialog = serde_json::from_value(serde_json::json!({
            "tab": "a1", "accept": true, "username": "ada", "password": "secret"
        }))
        .expect("an answer");
        assert_eq!(answer.username.as_deref(), Some("ada"));
        assert_eq!(answer.password.as_deref(), Some("secret"));
        assert_eq!(serde_json::to_value(DialogKind::SignIn).expect("json"), "sign_in");
        assert_eq!(serde_json::to_value(DialogKind::Certificate).expect("json"), "certificate");
        assert!(DialogKind::SignIn.signs_in() && DialogKind::Certificate.signs_in());
        assert!(!DialogKind::Prompt.signs_in());
    }
    #[test]
    fn the_stubs_touch_nothing_but_print_and_the_pickers() {
        assert!(STUBS.contains("'print'"));
        assert!(STUBS.contains("'showPicker'"));
        assert!(!STUBS.contains("alert"));
    }
}
