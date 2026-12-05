use orden_base::Held as _;
use std::collections::HashMap;
use std::fmt::Write as _;
use std::io::{Read as _, Write as _};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::msg_send;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool};
use objc2_foundation::{NSArray, NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotification, UNNotificationRequest,
    UNNotificationResponse, UNNotificationSound, UNTextInputNotificationResponse,
    UNUserNotificationCenter,
};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::notices::{self, Notice};
use crate::reminders::link;
use crate::reminders::{macos, schedule, Planned};

const ASKED: &str = "ORDEN_NOTIFY";
const NOTICE: &str = "orden://notice";
const RUN_FOR: Duration = Duration::from_secs(660);
const ALLOWED_WITHIN: Duration = Duration::from_secs(600);
const SETTLED_WITHIN: Duration = Duration::from_secs(5);
const CLICK_WITHIN: Duration = Duration::from_secs(4);
const KEPT: usize = 64;
const APPKIT: &str = "/System/Library/Frameworks/AppKit.framework";
const UNREAD: &str = "a notice link that does not read as one was left alone";

#[link(name = "AppKit", kind = "framework")]
unsafe extern "C" {}

#[derive(Serialize, Deserialize)]
#[serde(tag = "job", rename_all = "lowercase")]
enum Job {
    Show {
        name: String,
        title: String,
        body: String,
        thread: String,
        sound: bool,
        reply: bool,
        gone: Option<String>,
    },
    Clear {
        names: Vec<String>,
    },
    Plan {
        wanted: Vec<(Planned, String)>,
        moved: Vec<String>,
        now: i64,
    },
}
#[derive(Serialize, Deserialize)]
struct Asked {
    job: Job,
    said: macos::Said,
}
type Queued = (Asked, Option<mpsc::Sender<bool>>);
static QUEUE: OnceLock<Mutex<mpsc::Sender<Queued>>> = OnceLock::new();
static NONCES: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);
static SHELL: OnceLock<PathBuf> = OnceLock::new();
static TAKEN: AtomicBool = AtomicBool::new(false);

fn queued(job: Job, answer: Option<mpsc::Sender<bool>>) {
    let asked = Asked { job, said: macos::said() };
    let queue = QUEUE.get_or_init(|| {
        let (send, heard) = mpsc::channel::<Queued>();
        std::thread::spawn(move || {
            for (asked, answer) in heard {
                let done = ran(&asked);
                if let Some(answer) = answer {
                    let _ = answer.send(done);
                }
            }
        });
        Mutex::new(send)
    });
    let _ = queue.held().send((asked, answer));
}
fn ran(asked: &Asked) -> bool {
    let (Ok(exe), Ok(said)) = (std::env::current_exe(), serde_json::to_vec(asked)) else {
        return false;
    };
    let started =
        Command::new(exe).env(ASKED, "1").stdin(Stdio::piped()).stdout(Stdio::null()).spawn();
    let mut child = match started {
        Ok(child) => child,
        Err(error) => {
            eprintln!("notifications: the helper did not start: {error}");
            return false;
        }
    };
    if let Some(mut input) = child.stdin.take() {
        let _ = input.write_all(&said);
    }
    let began = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if began.elapsed() < RUN_FOR => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                eprintln!("notifications: the helper did not end in time");
                return false;
            }
        }
    }
}
pub(crate) fn show(notice: &Notice) {
    let nonce = crate::reminders::fresh_nonce();
    {
        let mut nonces = NONCES.held();
        let nonces = nonces.get_or_insert_with(HashMap::new);
        if nonces.len() >= KEPT {
            nonces.clear();
        }
        nonces.insert(notice.id.clone(), nonce.clone());
    }
    let name = format!("{}{}.{nonce}", notices::macos::PREFIX, notice.id);
    let gone = notices::macos::shown_as(&notice.tag, &name);
    if let Some(reply) = &notice.reply {
        macos::reply_words(&reply.placeholder, &reply.send);
    }
    queued(
        Job::Show {
            name,
            title: notice.title.clone(),
            body: notice.body.clone(),
            thread: notice.tag.clone(),
            sound: !notice.silent,
            reply: notice.reply.is_some(),
            gone,
        },
        None,
    );
}
pub(crate) fn clear(names: Vec<String>) {
    queued(Job::Clear { names }, None);
}
pub(crate) fn plan(
    wanted: &[(Planned, String)],
    moved: &[String],
    words: &crate::reminders::Words,
    now: i64,
) -> bool {
    let mut said = macos::said();
    said.0 = Some(words.clone());
    macos::say(said);
    let (answer, heard) = mpsc::channel();
    queued(Job::Plan { wanted: wanted.to_vec(), moved: moved.to_vec(), now }, Some(answer));
    heard.recv().unwrap_or(false)
}
pub fn serve() {
    if std::env::var_os(ASKED).is_none() {
        return;
    }
    std::env::remove_var(ASKED);
    let mut said = Vec::new();
    let asked = std::io::stdin()
        .read_to_end(&mut said)
        .ok()
        .and_then(|_| serde_json::from_slice::<Asked>(&said).ok());
    let done = match asked {
        Some(asked) if macos::bundled() => did(asked),
        Some(_) => {
            eprintln!("notifications: the helper is not in its bundle");
            false
        }
        None => false,
    };
    std::process::exit(i32::from(!done));
}
fn did(asked: Asked) -> bool {
    macos::say(asked.said);
    let centre = UNUserNotificationCenter::currentNotificationCenter();
    if !matches!(asked.job, Job::Clear { .. }) {
        allowed(&centre);
        macos::categorise(&centre);
    }
    let done = match asked.job {
        Job::Show { name, title, body, thread, sound, reply, gone } => {
            if let Some(gone) = gone {
                removed(&centre, &[gone]);
            }
            let content = UNMutableNotificationContent::new();
            content.setTitle(&NSString::from_str(&title));
            content.setBody(&NSString::from_str(&body));
            content.setThreadIdentifier(&NSString::from_str(&thread));
            if reply {
                content.setCategoryIdentifier(&NSString::from_str(notices::macos::CATEGORY));
            }
            if sound {
                let sound = UNNotificationSound::defaultSound();
                content.setSound(Some(&*sound));
            }
            let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
                &NSString::from_str(&name),
                &content,
                None,
            );
            let (said, heard) = mpsc::channel();
            let added = RcBlock::new(move |error: *mut NSError| {
                let _ = said.send(error.is_null());
            });
            centre.addNotificationRequest_withCompletionHandler(&request, Some(&*added));
            heard.recv_timeout(SETTLED_WITHIN).unwrap_or(false)
        }
        Job::Clear { names } => {
            removed(&centre, &names);
            true
        }
        Job::Plan { wanted, moved, now } => {
            let words = macos::said().0.unwrap_or_default();
            macos::Requests::begin(&words)
                .and_then(|system| schedule::make_so(&system, &wanted, &moved, &words, now))
                .map_err(|error| eprintln!("orden: reminders: {error}"))
                .is_ok()
        }
    };
    settled(&centre);
    done
}
fn allowed(centre: &UNUserNotificationCenter) {
    let (said, heard) = mpsc::channel();
    let asked = RcBlock::new(move |_granted: Bool, _error: *mut NSError| {
        let _ = said.send(());
    });
    centre.requestAuthorizationWithOptions_completionHandler(
        UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
        &asked,
    );
    let _ = heard.recv_timeout(ALLOWED_WITHIN);
}
fn removed(centre: &UNUserNotificationCenter, names: &[String]) {
    let names: Vec<Retained<NSString>> =
        names.iter().map(|name| NSString::from_str(name)).collect();
    centre.removeDeliveredNotificationsWithIdentifiers(&NSArray::from_retained_slice(&names));
}
fn settled(centre: &UNUserNotificationCenter) {
    let (said, heard) = mpsc::channel();
    let answer = RcBlock::new(move |_shown: std::ptr::NonNull<NSArray<UNNotification>>| {
        let _ = said.send(());
    });
    centre.getDeliveredNotificationsWithCompletionHandler(&answer);
    let _ = heard.recv_timeout(SETTLED_WITHIN);
}
pub fn take_a_click(shell: &Path) -> ! {
    note(&format!("take_a_click bundled={} shell={}", macos::bundled(), shell.display()));
    let _ = SHELL.set(shell.to_path_buf());
    let waited = shell.to_path_buf();
    std::thread::spawn(move || {
        std::thread::sleep(CLICK_WITHIN);
        if !TAKEN.load(Ordering::SeqCst) {
            opened(&waited, None);
        }
    });
    if macos::bundled() {
        macos::delegated();
        run_app();
    }
    opened(shell, None)
}
fn run_app() {
    if AnyClass::get(c"NSApplication").is_none() {
        let kit = NSBundle::bundleWithPath(&NSString::from_str(APPKIT));
        let _ = kit.is_some_and(|kit| unsafe { kit.load() });
    }
    note(&format!("appkit class {}", AnyClass::get(c"NSApplication").is_some()));
    let Some(class) = AnyClass::get(c"NSApplication") else {
        return;
    };
    let app: *mut AnyObject = unsafe { msg_send![class, sharedApplication] };
    if app.is_null() {
        return;
    }
    let _: Bool = unsafe { msg_send![app, setActivationPolicy: 1isize] };
    let _: () = unsafe { msg_send![app, run] };
}
fn opened(shell: &Path, link: Option<&str>) -> ! {
    note(&format!("opened {link:?}"));
    let mut open = Command::new("/usr/bin/open");
    match link {
        Some(link) => open.arg("-a").arg(shell).arg(link),
        None => open.arg(shell),
    };
    let done = open.status().is_ok_and(|status| status.success());
    std::process::exit(if done { 0 } else { 2 });
}
pub(crate) fn clicked(response: &UNNotificationResponse) -> bool {
    let Some(shell) = SHELL.get() else {
        return false;
    };
    if TAKEN.swap(true, Ordering::SeqCst) {
        return true;
    }
    let request = response.notification().request();
    let name = request.identifier().to_string();
    let action = response.actionIdentifier().to_string();
    note(&format!("clicked {name} {action}"));
    let link = match name.strip_prefix(notices::macos::PREFIX) {
        Some(named) => named.split_once('.').map(|(id, nonce)| {
            let typed = (action == notices::macos::SEND).then(|| {
                response
                    .downcast_ref::<UNTextInputNotificationResponse>()
                    .map(|typed| typed.userText().to_string())
                    .unwrap_or_default()
            });
            notice_link(id, nonce, typed.as_deref())
        }),
        None => {
            if let Some(act) = macos::done_word(&action) {
                let base = name.split('-').next().unwrap_or(&name);
                base.split_once('.').map(|(id, nonce)| link::link(act, id, nonce))
            } else {
                macos::snoozed(&request, &action);
                None
            }
        }
    };
    let shell = shell.clone();
    std::thread::spawn(move || {
        settled(&UNUserNotificationCenter::currentNotificationCenter());
        match link {
            Some(link) => opened(&shell, Some(&link)),
            None => std::process::exit(0),
        }
    });
    true
}
fn notice_link(id: &str, nonce: &str, typed: Option<&str>) -> String {
    let mut link = format!("{NOTICE}?id={id}&n={nonce}&act=");
    match typed {
        Some(text) => {
            link.push_str("reply&t=");
            for byte in text.bytes() {
                let _ = write!(link, "{byte:02x}");
            }
        }
        None => link.push_str("open"),
    }
    link
}
#[derive(Debug, PartialEq, Eq)]
struct Pressed {
    id: String,
    nonce: String,
    act: notices::Act,
    text: Option<String>,
}
fn notice_read(url: &str) -> Option<Result<Pressed, &'static str>> {
    let url = url.trim();
    let start = url.get(..NOTICE.len()).filter(|start| start.eq_ignore_ascii_case(NOTICE))?;
    let query = url.get(start.len()..)?.strip_prefix('?')?;
    let (mut id, mut nonce, mut act, mut text) = (None, None, None, None);
    for pair in query.split('&') {
        let Some((key, value)) = pair.split_once('=') else {
            return Some(Err(UNREAD));
        };
        let slot = match key {
            "id" => &mut id,
            "n" => &mut nonce,
            "act" => &mut act,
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
            && value.len() <= 64
            && value
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    };
    let (Some(id), Some(nonce)) = (id, nonce) else {
        return Some(Err(UNREAD));
    };
    if !plain(&id) || !plain(&nonce) {
        return Some(Err(UNREAD));
    }
    let (act, text) = match (act.as_deref(), text) {
        (Some("open"), None) => (notices::Act::Open, None),
        (Some("reply"), Some(hex)) => match unhex(&hex) {
            Some(text) => (notices::Act::Reply, Some(text)),
            None => return Some(Err(UNREAD)),
        },
        _ => return Some(Err(UNREAD)),
    };
    Some(Ok(Pressed { id, nonce, act, text }))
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
pub fn answer_link(app: &AppHandle, url: &str) -> bool {
    let Some(read) = notice_read(url) else {
        return false;
    };
    let Pressed { id, nonce, act, text } = match read {
        Ok(pressed) => pressed,
        Err(why) => {
            eprintln!("notifications: {why}");
            return true;
        }
    };
    let known = NONCES.held().as_ref().and_then(|nonces| nonces.get(&id).cloned());
    if known.as_deref() != Some(nonce.as_str()) {
        eprintln!("notifications: a notice link that Orden did not make was left alone");
        return true;
    }
    eprintln!("notifications: a click on notice {id} came back");
    notices::answered(app, &id, act, text);
    if let (notices::Act::Open, None, Some(host)) =
        (act, orden_base::labels::host(app), crate::reminders::host())
    {
        (host.reopen)(app);
    }
    true
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_notice_link_reads_back_as_it_was_made() {
        let made = notice_link("00ff00ff00ff0d01", "abcdef0123456789", Some("ok, à demain"));
        assert_eq!(
            notice_read(&made),
            Some(Ok(Pressed {
                id: "00ff00ff00ff0d01".into(),
                nonce: "abcdef0123456789".into(),
                act: notices::Act::Reply,
                text: Some("ok, à demain".into()),
            }))
        );
        let opened = notice_read(&notice_link("aa", "bb", None)).and_then(Result::ok);
        assert_eq!(
            opened.map(|pressed| (pressed.act, pressed.text)),
            Some((notices::Act::Open, None))
        );
    }
    #[test]
    fn anything_else_is_no_notice_or_is_left_alone() {
        assert!(notice_read("orden://reminder?act=done&id=aa&n=bb").is_none());
        assert!(notice_read("orden://notices?id=aa&n=bb&act=open").is_none());
        assert_eq!(notice_read("orden://notice?id=aa&act=open"), Some(Err(UNREAD)));
        assert_eq!(notice_read("orden://notice?id=a%20a&n=bb&act=open"), Some(Err(UNREAD)));
        assert_eq!(notice_read("orden://notice?id=aa&n=bb&act=reply&t=zz"), Some(Err(UNREAD)));
        assert_eq!(notice_read("orden://notice?id=aa&id=cc&n=bb&act=open"), Some(Err(UNREAD)));
    }
}

pub(crate) fn note(said: &str) {
    use std::io::Write as _;
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open("/tmp/orden-click.log") {
        let _ = writeln!(file, "{} pid={} {said}", std::process::id(), std::process::id());
    }
}
