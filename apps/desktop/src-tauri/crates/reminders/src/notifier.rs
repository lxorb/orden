use orden_base::Held as _;
use std::cell::RefCell;
use std::collections::HashMap;
use std::io::{Read as _, Write as _};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::notices::{self, macos as notice_names, Notice};
use crate::reminders::link::Act;
use crate::reminders::schedule::{self, System};
use crate::reminders::{macos as reminder_names, Planned, Words};

const ASKED: &str = "ORDEN_NOTIFY";
const NOTIFIER: [&str; 4] = ["orden-notify.app", "Contents", "MacOS", "orden-notify"];
const LINK: &str = "orden://notified";
const RUN_FOR: Duration = Duration::from_secs(660);
const KEPT: usize = 64;
const LONGEST: usize = 160;
const UNREAD: &str = "notifications: a click link that does not read as one was left alone";

#[derive(Debug, Default, Serialize)]
struct Job {
    allow: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    categories: Option<Vec<Category>>,
    gone: Vec<String>,
    unplanned: Vec<String>,
    add: Vec<Request>,
    pending: bool,
}
#[derive(Debug, PartialEq, Eq, Serialize)]
struct Category {
    id: String,
    actions: Vec<Action>,
}
#[derive(Debug, PartialEq, Eq, Serialize)]
struct Action {
    id: String,
    title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    placeholder: Option<String>,
}
#[derive(Debug, PartialEq, Eq, Serialize)]
struct Request {
    id: String,
    title: String,
    body: String,
    thread: Option<String>,
    category: Option<String>,
    sound: bool,
    at: Option<i64>,
}
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Answer {
    allowed: Option<bool>,
    added: usize,
    pending: Vec<String>,
}
#[derive(Default)]
struct Held {
    reminders: Option<Words>,
    reply: Option<(String, String)>,
    showing: HashMap<String, String>,
    nonces: HashMap<String, String>,
}
static HELD: Mutex<Option<Held>> = Mutex::new(None);
fn held<T>(alter: impl FnOnce(&mut Held) -> T) -> T {
    alter(HELD.held().get_or_insert_with(Held::default))
}
type Queued = (Job, Option<mpsc::Sender<Option<Answer>>>);
static QUEUE: OnceLock<Mutex<mpsc::Sender<Queued>>> = OnceLock::new();

fn notifier() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let frameworks = exe.parent()?.parent()?.parent()?.parent()?;
    (frameworks.file_name()? == "Frameworks")
        .then(|| NOTIFIER.iter().fold(frameworks.to_path_buf(), |path, part| path.join(part)))
        .filter(|path| path.is_file())
}
fn queued(job: Job, answer: Option<mpsc::Sender<Option<Answer>>>) {
    let queue = QUEUE.get_or_init(|| {
        let (send, heard) = mpsc::channel::<Queued>();
        std::thread::spawn(move || {
            for (job, answer) in heard {
                let said = ran(&job);
                if let Some(answer) = answer {
                    let _ = answer.send(said);
                }
            }
        });
        Mutex::new(send)
    });
    let _ = queue.held().send((job, answer));
}
fn asked(job: Job) -> Option<Answer> {
    let (send, heard) = mpsc::channel();
    queued(job, Some(send));
    heard.recv().ok().flatten()
}
fn ran(job: &Job) -> Option<Answer> {
    let exe = notifier()?;
    let said = serde_json::to_vec(job).ok()?;
    let mut child = orden_base::outside::command(exe)
        .env(ASKED, "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|error| eprintln!("notifications: the notifier did not start: {error}"))
        .ok()?;
    if let Some(mut input) = child.stdin.take() {
        let _ = input.write_all(&said);
    }
    let mut output = child.stdout.take()?;
    let (send, heard) = mpsc::channel();
    std::thread::spawn(move || {
        let mut words = Vec::new();
        let _ = output.read_to_end(&mut words);
        let _ = send.send(words);
    });
    let Ok(words) = heard.recv_timeout(RUN_FOR) else {
        let _ = child.kill();
        let _ = child.wait();
        eprintln!("notifications: the notifier did not end in time");
        return None;
    };
    let ended = child.wait().is_ok_and(|status| status.success());
    let answer = serde_json::from_slice::<Answer>(&words).ok();
    if !ended || answer.is_none() {
        eprintln!("notifications: the notifier did not do its job");
    }
    answer.filter(|_| ended)
}
fn categories(held: &Held) -> Vec<Category> {
    let action = |id: &str, title: String| Action { id: id.into(), title, placeholder: None };
    let mut categories = Vec::new();
    if let Some(words) = &held.reminders {
        categories.push(Category {
            id: reminder_names::CATEGORY.into(),
            actions: vec![
                action(reminder_names::DONE, words.done.clone()),
                action(reminder_names::LATER, format!("{} {}", words.snooze, words.minutes)),
                action(reminder_names::HOUR, format!("{} {}", words.snooze, words.hour)),
            ],
        });
    }
    if let Some((placeholder, send)) = &held.reply {
        categories.push(Category {
            id: notice_names::CATEGORY.into(),
            actions: vec![Action {
                id: notice_names::SEND.into(),
                title: send.clone(),
                placeholder: Some(placeholder.clone()),
            }],
        });
    }
    categories
}
pub(crate) fn show(notice: &Notice) -> Result<(), String> {
    if notifier().is_none() {
        return Err("Orden's notifier is not beside the core".into());
    }
    let nonce = crate::reminders::fresh_nonce();
    let name = format!("{}{}.{nonce}", notice_names::PREFIX, notice.id);
    let (gone, categories) = held(|held| {
        if held.nonces.len() >= KEPT {
            held.nonces.clear();
        }
        held.nonces.insert(notice.id.clone(), nonce);
        if let Some(reply) = &notice.reply {
            held.reply = Some((reply.placeholder.clone(), reply.send.clone()));
        }
        (held.showing.insert(notice.tag.clone(), name.clone()), categories(held))
    });
    let request = Request {
        id: name,
        title: notice.title.clone(),
        body: notice.body.clone(),
        thread: Some(notice.tag.clone()),
        category: notice.reply.is_some().then(|| notice_names::CATEGORY.into()),
        sound: !notice.silent,
        at: None,
    };
    let job = Job {
        allow: true,
        categories: Some(categories),
        gone: gone.into_iter().collect(),
        add: vec![request],
        ..Job::default()
    };
    queued(job, None);
    Ok(())
}
pub(crate) fn clear(tag: &str) {
    if let Some(name) = held(|held| held.showing.remove(tag)) {
        queued(Job { gone: vec![name], ..Job::default() }, None);
    }
}
pub(crate) fn clear_all() {
    let names: Vec<String> = held(|held| held.showing.drain().map(|(_, name)| name).collect());
    if !names.is_empty() {
        queued(Job { gone: names, ..Job::default() }, None);
    }
}
struct Batch {
    held: HashMap<String, Vec<String>>,
    unplanned: RefCell<Vec<String>>,
    add: RefCell<Vec<Request>>,
}
impl Batch {
    fn of(pending: &[String], wanted: &[(Planned, String)]) -> Self {
        let mut grouped: HashMap<String, Vec<String>> = HashMap::new();
        for name in pending {
            if name.contains('-') || name.starts_with(notice_names::PREFIX) {
                continue;
            }
            let id = name.split('.').next().unwrap_or(name);
            grouped.entry(id.to_string()).or_default().push(name.clone());
        }
        let mut stale = Vec::new();
        grouped.retain(|id, names| {
            let fresh = wanted
                .iter()
                .find(|(one, _)| &one.id == id)
                .is_none_or(|(_, nonce)| names.contains(&format!("{id}.{nonce}")));
            if !fresh {
                stale.append(names);
            }
            fresh
        });
        Self { held: grouped, unplanned: RefCell::new(stale), add: RefCell::new(Vec::new()) }
    }
}
impl System for Batch {
    fn scheduled(&self) -> Result<Vec<String>, String> {
        Ok(self.held.keys().cloned().collect())
    }
    fn add(&self, one: &Planned, nonce: &str, _words: &Words) -> Result<(), String> {
        self.add.borrow_mut().push(Request {
            id: format!("{}.{nonce}", one.id),
            title: one.title.clone(),
            body: one.body.clone(),
            thread: None,
            category: Some(reminder_names::CATEGORY.into()),
            sound: true,
            at: Some(one.at),
        });
        Ok(())
    }
    fn remove(&self, id: &str) -> Result<(), String> {
        if let Some(names) = self.held.get(id) {
            self.unplanned.borrow_mut().extend(names.iter().cloned());
        }
        Ok(())
    }
}
pub(crate) fn plan(
    wanted: &[(Planned, String)],
    moved: &[String],
    words: &Words,
    now: i64,
) -> bool {
    if notifier().is_none() {
        eprintln!("orden: reminders: Orden's notifier is not beside the core");
        return false;
    }
    let categories = held(|held| {
        held.reminders = Some(words.clone());
        categories(held)
    });
    let job = Job { allow: true, categories: Some(categories), pending: true, ..Job::default() };
    let Some(held) = asked(job) else {
        return false;
    };
    if held.allowed == Some(false) {
        eprintln!("orden: reminders: notifications are turned off for Orden");
        return false;
    }
    let batch = Batch::of(&held.pending, wanted);
    if let Err(error) = schedule::make_so(&batch, wanted, moved, words, now) {
        eprintln!("orden: reminders: {error}");
        return false;
    }
    let (unplanned, add) = (batch.unplanned.into_inner(), batch.add.into_inner());
    if unplanned.is_empty() && add.is_empty() {
        return true;
    }
    let count = add.len();
    asked(Job { unplanned, add, ..Job::default() }).is_some_and(|answer| answer.added == count)
}
#[derive(Debug, PartialEq, Eq)]
struct Clicked {
    name: String,
    action: String,
    text: Option<String>,
}
fn read(url: &str) -> Option<Result<Clicked, &'static str>> {
    let url = url.trim();
    let start = url.get(..LINK.len()).filter(|start| start.eq_ignore_ascii_case(LINK))?;
    let query = url.get(start.len()..)?.strip_prefix('?')?;
    let (mut name, mut action, mut text) = (None, None, None);
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            return Some(Err(UNREAD));
        };
        let slot = match key {
            "id" => &mut name,
            "act" => &mut action,
            "t" => &mut text,
            _ => continue,
        };
        if slot.is_some() {
            return Some(Err(UNREAD));
        }
        *slot = Some(value.to_string());
    }
    let plain = |value: &str| {
        !value.is_empty()
            && value.len() <= LONGEST
            && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
    };
    let (Some(name), Some(action)) = (name, action) else {
        return Some(Err(UNREAD));
    };
    if !plain(&name) || !plain(&action) {
        return Some(Err(UNREAD));
    }
    let text = match text.map(|hex| unhex(&hex)) {
        Some(None) => return Some(Err(UNREAD)),
        Some(Some(text)) => Some(text),
        None => None,
    };
    Some(Ok(Clicked { name, action, text }))
}
fn unhex(hex: &str) -> Option<String> {
    if !hex.len().is_multiple_of(2) {
        return None;
    }
    let bytes: Option<Vec<u8>> = (0..hex.len())
        .step_by(2)
        .map(|at| hex.get(at..at + 2).and_then(|two| u8::from_str_radix(two, 16).ok()))
        .collect();
    String::from_utf8(bytes?).ok()
}
pub(crate) fn answer_link(app: &AppHandle, url: &str) -> bool {
    let Some(read) = read(url) else {
        return false;
    };
    let Clicked { name, action, text } = match read {
        Ok(clicked) => clicked,
        Err(why) => {
            eprintln!("{why}");
            return true;
        }
    };
    let first = name.split('-').next().unwrap_or(&name);
    let Some(named) = first.strip_prefix(notice_names::PREFIX) else {
        if let Some((id, nonce)) = first.split_once('.') {
            eprintln!("notifications: a click on reminder {id} came back");
            let act = if action == reminder_names::DONE { Act::Done } else { Act::Open };
            crate::reminders::pressed(app, act, id, nonce);
            if act == Act::Open {
                reopened(app);
            }
        }
        return true;
    };
    let Some((id, nonce)) = named.split_once('.') else {
        eprintln!("{UNREAD}");
        return true;
    };
    if held(|held| held.nonces.get(id).cloned()).as_deref() != Some(nonce) {
        eprintln!("notifications: a notice link that Orden did not make was left alone");
        return true;
    }
    eprintln!("notifications: a click on notice {id} came back");
    let act = if action == notice_names::SEND { notices::Act::Reply } else { notices::Act::Open };
    let text = (act == notices::Act::Reply).then(|| text.unwrap_or_default());
    notices::answered(app, id, act, text);
    if act == notices::Act::Open {
        reopened(app);
    }
    true
}
fn reopened(app: &AppHandle) {
    if let (None, Some(host)) = (orden_base::labels::host(app), crate::reminders::host()) {
        (host.reopen)(app);
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn planned(id: &str, at: i64) -> Planned {
        Planned {
            id: id.into(),
            at,
            title: format!("{id} title"),
            body: "body".into(),
            space: "s".into(),
            path: "p".into(),
            hash: "h".into(),
            line: 1,
            tomorrow: None,
        }
    }
    #[test]
    fn a_click_link_reads_back_with_its_words() {
        let read = read("orden://notified?id=notice.aa.bb&act=send&t=6f6b2c20c3a0");
        assert_eq!(
            read,
            Some(Ok(Clicked {
                name: "notice.aa.bb".into(),
                action: "send".into(),
                text: Some("ok, à".into())
            }))
        );
        assert!(read_ok("ORDEN://notified?id=a.b-5&act=done"));
    }
    fn read_ok(url: &str) -> bool {
        matches!(read(url), Some(Ok(_)))
    }
    #[test]
    fn anything_else_is_no_click_or_is_left_alone() {
        assert!(read("orden://reminder?act=done&id=aa&n=bb").is_none());
        assert!(read("orden://notice?id=aa&n=bb&act=open").is_none());
        assert_eq!(read("orden://notified?id=aa"), Some(Err(UNREAD)));
        assert_eq!(read("orden://notified?id=a%20a&act=open"), Some(Err(UNREAD)));
        assert_eq!(read("orden://notified?id=aa&act=send&t=zz"), Some(Err(UNREAD)));
        assert_eq!(read("orden://notified?id=aa&id=cc&act=open"), Some(Err(UNREAD)));
    }
    #[test]
    fn a_plan_keeps_what_is_held_and_sets_what_is_new() {
        let wanted =
            vec![(planned("a1", 2000), "n1".to_string()), (planned("b2", 3000), "n2".into())];
        let pending =
            vec!["a1.n1".to_string(), "c3.n3".into(), "a1.n1-77".into(), "notice.x.y".into()];
        let batch = Batch::of(&pending, &wanted);
        let words = Words::default();
        let changes = schedule::make_so(&batch, &wanted, &[], &words, 1000).expect("a plan");
        assert_eq!(changes.added, vec!["b2".to_string()]);
        assert_eq!(batch.unplanned.into_inner(), vec!["c3.n3".to_string()]);
        let add = batch.add.into_inner();
        assert_eq!(add.len(), 1);
        assert_eq!(add[0].id, "b2.n2");
        assert_eq!(add[0].at, Some(3000));
        assert_eq!(add[0].category.as_deref(), Some(reminder_names::CATEGORY));
    }
    #[test]
    fn a_reminder_held_with_another_nonce_is_set_again() {
        let wanted = vec![(planned("a1", 2000), "fresh".to_string())];
        let batch = Batch::of(&["a1.old".to_string()], &wanted);
        schedule::make_so(&batch, &wanted, &[], &Words::default(), 1000).expect("a plan");
        assert_eq!(batch.unplanned.into_inner(), vec!["a1.old".to_string()]);
        assert_eq!(batch.add.into_inner()[0].id, "a1.fresh");
    }
    #[test]
    fn the_categories_carry_the_words_of_the_page() {
        let held = Held {
            reminders: Some(Words::default()),
            reply: Some(("Reply".into(), "Send".into())),
            ..Held::default()
        };
        let made = categories(&held);
        assert_eq!(made.len(), 2);
        assert_eq!(made[0].actions[1].title, "Snooze 15 min");
        assert_eq!(made[1].actions[0].placeholder.as_deref(), Some("Reply"));
        assert_eq!(
            serde_json::to_value(&made[0].actions[0]).expect("json")["placeholder"],
            serde_json::Value::Null
        );
    }
}
