use orden_base::Held as _;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex, Weak};
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::AppHandle;

use crate::cdp::{self, Answered};
use orden_agents::verbs::{Dialog, Download, DownloadState};

pub const DIALOG_PATIENCE: Duration = Duration::from_secs(30);
pub const MOST_DOWNLOAD: i64 = 500 * 1024 * 1024;
pub const STUBS: &str = r"(() => {
  const nothing = () => undefined
  try { Object.defineProperty(window, 'print', { value: nothing, writable: false, configurable: false }) } catch (_) {}
  for (const kind of [window.HTMLInputElement, window.HTMLSelectElement]) {
    try { if (kind && kind.prototype.showPicker) Object.defineProperty(kind.prototype, 'showPicker', { value: nothing, writable: false, configurable: false }) } catch (_) {}
  }
})()";
struct Held {
    dialog: Dialog,
    since: Instant,
}
#[derive(Default)]
struct Dialogs {
    held: HashMap<String, Held>,
    asked: Vec<(String, Weak<Answered>)>,
}
static DIALOGS: LazyLock<Mutex<Dialogs>> = LazyLock::new(Mutex::default);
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
pub static NUMBER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
#[derive(Clone)]
pub struct Owner {
    pub agent: String,
    pub tab: String,
    pub label: String,
}
pub fn dialog_of(label: &str) -> Option<Dialog> {
    DIALOGS.held().held.get(label).map(|held| Dialog {
        open_ms: orden_base::clock::millis(held.since.elapsed()),
        ..held.dialog.clone()
    })
}
pub fn answer_dialog(label: &str, said: Said) -> Result<(), String> {
    if dialog_of(label).is_none() {
        return Err("the page is holding no dialog".into());
    }
    (crate::engines::pages()?.page)(label).ok_or("the page has closed")?.answer_dialog(said);
    Ok(())
}
pub fn hold(label: &str, dialog: Dialog) {
    let mut dialogs = DIALOGS.held();
    dialogs.held.insert(label.to_string(), Held { dialog, since: Instant::now() });
    let asked = dialogs.asked.iter().filter(|(of, _)| of == label);
    asked.filter_map(|(_, answered)| answered.upgrade()).for_each(|one| nothing(&one));
}
pub fn answers_too(label: &str, answered: &Arc<Answered>) {
    let mut dialogs = DIALOGS.held();
    dialogs.asked.retain(|(_, one)| one.strong_count() > 0);
    dialogs.asked.push((label.to_string(), Arc::downgrade(answered)));
    if dialogs.held.contains_key(label) {
        nothing(answered);
    }
}
fn nothing(answered: &Answered) {
    let _ = answered.try_send(Ok(Value::Null));
}
pub fn release(label: &str) {
    DIALOGS.held().held.remove(label);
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
    cdp::heard(label).held().say(level, text);
}
pub fn forget(app: &AppHandle, label: &str) {
    release(label);
    let _ = app;
}
#[cfg(test)]
mod tests {
    use super::{answers_too, certificates, hold, release, signing_in, Said, STUBS};
    use orden_agents::verbs::{AnswerDialog, Dialog, DialogKind};
    use serde_json::Value;
    use std::sync::{mpsc::sync_channel, Arc};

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
        let dialog = Dialog {
            kind: DialogKind::Alert,
            message: "Hello".into(),
            default_text: None,
            url: String::new(),
            open_ms: 0,
        };
        hold("held", dialog);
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
