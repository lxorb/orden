use orden_base::wire::Wire;
use orden_base::Held as _;
use orden_reminders::notices::{self, Notice};
use std::collections::HashMap;
use std::sync::mpsc::Sender;
use std::sync::{Mutex, Once, OnceLock};
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::{AppHandle, Manager as _};

use crate::grants::Lease;
use crate::verbs::{Approval, Category, Event};

const AGENT: Wire<Event> = Wire::new("orden://agent");
const CONNECTED_FOR: Duration = Duration::from_secs(10 * 60);
const LOOK_EVERY: Duration = Duration::from_secs(30);
const LET_GO_AFTER: Duration = Duration::from_secs(2);
const NOWHERE: &str = "null";
const HIDDEN: &str = "agents-hidden";
const STOPPED: &str = "agents-stopped";
#[derive(Default)]
struct Shell {
    last: HashMap<(String, String), Instant>,
    said: Vec<String>,
    key: Option<String>,
    hidden: Option<String>,
    told_hidden: bool,
    kept: bool,
}
static SHELL: Mutex<Option<Shell>> = Mutex::new(None);
static STARTED: Once = Once::new();
fn with<T>(run: impl FnOnce(&mut Shell) -> T) -> T {
    run(SHELL.held().get_or_insert_with(Shell::default))
}
pub fn hosts(app: &AppHandle, window: &tauri::Window) -> bool {
    orden_base::labels::host(app).is_some_and(|host| host.label() == window.label())
}
pub fn start(app: &AppHandle) {
    STARTED.call_once(|| {
        let looking = app.clone();
        orden_base::lane::aside(move || loop {
            std::thread::sleep(LOOK_EVERY);
            changed(&looking);
            crate::approvals::expire(&looking);
            crate::questions::expire(&looking);
        });
    });
}
pub fn heard(app: &AppHandle, agent: &str, session: &str, lease: Option<&Lease>) {
    start(app);
    let fresh = with(|shell| heard_in(shell, agent, session, lease, Instant::now()));
    if fresh {
        changed(app);
    }
}
fn heard_in(
    shell: &mut Shell,
    agent: &str,
    session: &str,
    lease: Option<&Lease>,
    now: Instant,
) -> bool {
    if lease.is_some_and(Lease::ended) {
        return false;
    }
    shell.last.retain(|_, at| now.saturating_duration_since(*at) < CONNECTED_FOR);
    let before = connected_in(shell, now);
    shell.last.insert((agent.to_owned(), session.to_owned()), now);
    connected_in(shell, now) != before
}
pub fn gone(agent: &str) {
    with(|shell| shell.last.retain(|(one, _), _| one != agent));
    if let Some(host) = crate::host() {
        (host.left)(agent);
    }
}
pub fn bye(app: &AppHandle, agent: &str, session: &str) -> bool {
    let last = with(|shell| left_in(shell, agent, session, Instant::now()));
    changed(app);
    last
}
fn left_in(shell: &mut Shell, agent: &str, session: &str, now: Instant) -> bool {
    shell.last.remove(&(agent.to_owned(), session.to_owned()));
    !connected_in(shell, now).iter().any(|one| one == agent)
}
pub fn connected() -> Vec<String> {
    with(|shell| connected_in(shell, Instant::now()))
}
fn connected_in(shell: &Shell, now: Instant) -> Vec<String> {
    let mut connected: Vec<String> = shell
        .last
        .iter()
        .filter(|(_, at)| now.saturating_duration_since(**at) < CONNECTED_FOR)
        .map(|((id, _), _)| id.clone())
        .collect();
    connected.sort();
    connected.dedup();
    connected
}
fn changed(app: &AppHandle) {
    let now = with(|shell| {
        let now = connected_in(shell, Instant::now());
        if now == shell.said {
            return None;
        }
        shell.said.clone_from(&now);
        Some(now)
    });
    let Some(agents) = now else {
        return;
    };
    crate::process::keep_only(&agents);
    crate::questions::keep_only(app, &agents);
    tell(app, Event::Connected { agents });
    settle(app);
}
fn settle(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let (agents, kept) = with(|shell| (!shell.said.is_empty(), shell.kept));
        tray(&handle, agents || kept, agents);
        key(&handle, agents);
        if !agents && !kept {
            let_go(&handle);
        }
    });
}
#[tauri::command]
pub fn tray_keep(app: AppHandle, on: bool) {
    with(|shell| shell.kept = on);
    settle(&app);
}
pub fn in_tray() -> bool {
    cfg!(any(windows, target_os = "macos")) && with(|shell| shell.kept || !shell.said.is_empty())
}
#[tauri::command]
pub fn agents_shell(app: AppHandle, key: Option<String>) {
    with(|shell| shell.key = key);
    settle(&app);
}
#[tauri::command]
pub fn agents_hold(webview: tauri::Webview, app: AppHandle, hide: bool) -> bool {
    let window = webview.window();
    let holds = cfg!(any(windows, target_os = "macos")) && hosts(&app, &window);
    if !hide {
        return holds;
    }
    if !holds || !in_tray() {
        return false;
    }
    let _ = window.hide();
    let say = with(|shell| {
        shell.hidden = Some(window.label().to_string());
        let say = !shell.told_hidden && !shell.said.is_empty();
        shell.told_hidden |= say;
        say
    });
    if say {
        in_turn(move || {
            if !connected().is_empty() {
                show(&app, notice(HIDDEN, "Orden is still running for your agents"));
            }
        });
    }
    true
}
fn let_go(app: &AppHandle) {
    let Some(label) = with(|shell| shell.hidden.take()) else {
        return;
    };
    let handle = app.clone();
    orden_base::lane::aside(move || {
        std::thread::sleep(LET_GO_AFTER);
        if in_tray() {
            return;
        }
        if let Some(window) = handle.get_window(&label) {
            if !window.is_visible().unwrap_or(true) {
                let _ = window.close();
            }
        }
    });
}
pub fn tell(app: &AppHandle, event: Event) {
    let _ = AGENT.tell_all(app, &event);
    let app = app.clone();
    in_turn(move || match about(event) {
        Some((tag, None)) => notices::clear(&app, &tag),
        Some((_, Some(notice))) if notice.lead != NOWHERE || !in_front(&app) => show(&app, notice),
        _ => {}
    });
}
fn in_turn(work: impl FnOnce() + Send + 'static) {
    type Work = Box<dyn FnOnce() + Send>;
    static LANE: OnceLock<Sender<Work>> = OnceLock::new();
    let lane = LANE.get_or_init(|| orden_base::lane::lane(|work: Work| work()));
    let _ = lane.send(Box::new(work));
}
fn in_front(app: &AppHandle) -> bool {
    orden_base::labels::document_windows(app).iter().any(orden_base::labels::in_front)
}
fn about(event: Event) -> Option<(String, Option<Notice>)> {
    match event {
        Event::Asked { approval } => {
            let waits = crate::approvals::waits(&approval.id);
            Some((approval.id.clone(), waits.then(|| asking(approval))))
        }
        Event::Answered { approval } => Some((approval.id, None)),
        Event::Stopped { closed } => {
            let title = if closed { "Agent tabs closed" } else { "Agents stopped" };
            let stopped = crate::stop::stopped().then(|| notice(STOPPED, title));
            Some((STOPPED.to_owned(), stopped))
        }
        Event::Resumed { .. } if !crate::stop::stopped() => Some((STOPPED.to_owned(), None)),
        Event::Connected { agents } if agents.is_empty() => Some((HIDDEN.to_owned(), None)),
        _ => None,
    }
}
fn asking(approval: Approval) -> Notice {
    if approval.category == Category::Pairing {
        return notice(&approval.id, &format!("{} wants to connect", approval.summary));
    }
    Notice {
        body: approval.summary,
        lead: json!({ "to": "agent", "agent": approval.agent }).to_string(),
        ..notice(&approval.id, &approval.name)
    }
}
pub(crate) fn notice(tag: &str, title: &str) -> Notice {
    Notice {
        tag: tag.to_owned(),
        title: title.to_owned(),
        body: String::new(),
        from: String::new(),
        silent: false,
        lead: NOWHERE.to_owned(),
        reply: None,
    }
}
pub(crate) fn show(app: &AppHandle, notice: Notice) {
    let window = orden_base::labels::host(app).map(|one| one.label().to_owned());
    let _ = notices::show(app, &window.unwrap_or_default(), notice);
}
fn key(app: &AppHandle, on: bool) {
    let wanted = with(|shell| if on { shell.key.clone() } else { None });
    if let Some(host) = crate::host() {
        let _ = (host.hold_stop)(app, wanted);
    }
}
#[cfg(any(windows, target_os = "macos"))]
const TRAY: &str = "orden-agents";
#[cfg(any(windows, target_os = "macos"))]
const OPEN: &str = "orden-agents-open";
#[cfg(any(windows, target_os = "macos"))]
const STOP: &str = "orden-agents-stop";
#[cfg(any(windows, target_os = "macos"))]
const QUIT: &str = "orden-agents-quit";
#[cfg(any(windows, target_os = "macos"))]
fn tray(app: &AppHandle, on: bool, agents: bool) {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

    if !on || orden_placement::placement::away().is_some() {
        let _ = app.remove_tray_by_id(TRAY);
        return;
    }
    let Ok(menu) = rows(app, agents) else {
        return;
    };
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_menu(Some(menu));
        return;
    }
    let mut built = TrayIconBuilder::with_id(TRAY)
        .tooltip("Orden")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => open(app),
            STOP => {
                crate::stop::stop(app);
            }
            QUIT => {
                if let Some(host) = crate::host() {
                    (host.quit)(app);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                open(tray.app_handle());
            }
        });
    #[cfg(target_os = "macos")]
    if let Some(icon) = menu_bar_mark() {
        built = built.icon(icon).icon_as_template(true);
    }
    #[cfg(windows)]
    if let Some(icon) = taskbar_mark(app) {
        built = built.icon(icon);
    }
    let _ = built.build(app);
}
#[cfg(windows)]
fn taskbar_mark(app: &AppHandle) -> Option<tauri::image::Image<'static>> {
    let scale = app.primary_monitor().ok().flatten().map_or(1.0, |screen| screen.scale_factor());
    let icon = tauri::LogicalSize::new(16, 16).to_physical::<u32>(scale);
    let app_icon = tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID;
    tauri::image::Image::from_icon_resource(app_icon, icon.width, icon.height).ok()
}
#[cfg(any(test, target_os = "macos"))]
fn menu_bar_mark() -> Option<tauri::image::Image<'static>> {
    let bytes: &[u8] = include_bytes!("../../../icons/tray.png");
    let mut reader = png::Decoder::new(std::io::Cursor::new(bytes)).read_info().ok()?;
    let mut pixels = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut pixels).ok()?;
    Some(tauri::image::Image::new_owned(pixels, info.width, info.height))
}
#[cfg(any(windows, target_os = "macos"))]
fn rows<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    agents: bool,
) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{IsMenuItem, Menu, MenuItem, PredefinedMenuItem};

    let open = MenuItem::with_id(app, OPEN, "Open", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, STOP, "Stop agents", true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, QUIT, "Quit", true, None::<&str>)?;
    let mut items: Vec<&dyn IsMenuItem<R>> = vec![&open];
    if agents {
        items.push(&stop);
    }
    items.push(&line);
    items.push(&quit);
    Menu::with_items(app, &items)
}
#[cfg(any(windows, target_os = "macos"))]
pub fn open(app: &AppHandle) {
    if let Some(host) = crate::host() {
        (host.shown)(app);
    }
    with(|shell| shell.hidden = None);
}
#[cfg(not(any(windows, target_os = "macos")))]
fn tray(_app: &AppHandle, _on: bool, _agents: bool) {}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_menu_bar_mark_is_black_on_clear_so_macos_tints_it_like_its_own() {
        let mark = menu_bar_mark().expect("the mark decodes");
        assert_eq!((mark.width(), mark.height()), (36, 36));
        let (pixels, _) = mark.rgba().as_chunks::<4>();
        assert!(pixels.iter().all(|one| one[..3] == [0, 0, 0]));
        let drawn = pixels.iter().filter(|one| one[3] > 128).count();
        assert!(drawn > 36 * 36 / 4 && drawn < 36 * 36 * 3 / 4, "{drawn} pixels drawn");
    }
    #[test]
    fn the_app_is_kept_in_a_tray_only_where_there_is_one() {
        with(|shell| shell.kept = true);
        let kept = in_tray();
        with(|shell| shell.kept = false);
        assert_eq!(kept, cfg!(any(windows, target_os = "macos")));
    }
    #[test]
    fn a_question_stands_as_a_notice_that_leads_to_its_agent_only_while_it_waits() {
        use crate::approvals::{answer_telling, key, unless_allowed_telling, Asking};
        use std::cell::RefCell;

        let told = RefCell::new(Vec::new());
        let ask = |category, summary: &str| {
            let key = key("noted", &[summary]);
            let asking = Asking::by("noted", "Codex", category, summary.to_owned(), key);
            assert!(unless_allowed_telling(asking, &[], |one| told.borrow_mut().push(one)).is_err());
            told.borrow().last().cloned().expect("told")
        };
        let paying = ask(Category::Paying, "Pay 5 EUR");
        let stands = |event| about(event).expect("about a notice").1;
        let pays = stands(paying.clone()).expect("a notice");
        let lead = json!({ "to": "agent", "agent": "noted" }).to_string();
        assert_eq!((pays.title, pays.body, pays.lead), ("Codex".into(), "Pay 5 EUR".into(), lead));
        let pairs = stands(ask(Category::Pairing, "Cursor")).expect("a notice");
        assert_eq!(
            (pairs.title.as_str(), pairs.lead.as_str()),
            ("Cursor wants to connect", NOWHERE)
        );
        answer_telling(&pays.tag, true, |_| {}, |one| told.borrow_mut().push(one)).expect("known");
        let answered = told.borrow().last().cloned().expect("told");
        let (tag, gone) = about(answered).expect("about a notice");
        assert!(tag == pays.tag && gone.is_none());
        assert!(stands(paying).is_none());
        let goes = |event| about(event).filter(|(_, notice)| notice.is_none()).map(|(tag, _)| tag);
        assert_eq!(goes(Event::Resumed { agent: String::new() }).as_deref(), Some(STOPPED));
        assert_eq!(goes(Event::Connected { agents: Vec::new() }).as_deref(), Some(HIDDEN));
    }
    #[test]
    fn an_agent_is_connected_for_ten_minutes_after_its_last_call() {
        let now = Instant::now();
        let mut shell = Shell::default();
        assert!(heard_in(&mut shell, "claude", "s1", None, now));
        assert!(heard_in(&mut shell, "codex", "s1", None, now));
        assert!(!heard_in(&mut shell, "claude", "s2", None, now));
        assert_eq!(connected_in(&shell, now), ["claude", "codex"]);
        let later = now + CONNECTED_FOR;
        assert!(heard_in(&mut shell, "codex", "s1", None, later));
        assert_eq!(connected_in(&shell, later), ["codex"]);
        assert_eq!(shell.last.len(), 1, "the sessions gone quiet are let go");
    }
    #[test]
    fn a_session_that_leaves_leaves_the_others_of_its_agent_connected() {
        let now = Instant::now();
        let mut shell = Shell::default();
        heard_in(&mut shell, "claude", "s1", None, now);
        heard_in(&mut shell, "claude", "s2", None, now);
        heard_in(&mut shell, "codex", "s1", None, now);
        assert!(!left_in(&mut shell, "claude", "s2", now));
        assert_eq!(connected_in(&shell, now), ["claude", "codex"]);
        assert!(left_in(&mut shell, "claude", "s1", now));
        assert_eq!(connected_in(&shell, now), ["codex"]);
    }
    #[test]
    fn an_agent_that_is_gone_leaves_with_all_its_sessions_and_no_withdrawn_call_brings_it_back() {
        let now = Instant::now();
        let lease = Lease::default();
        let here = |agent: &str| connected().iter().any(|one| one == agent);
        with(|shell| {
            heard_in(shell, "leaving", "s1", Some(&lease), now);
            heard_in(shell, "leaving", "s2", Some(&lease), now);
            heard_in(shell, "staying", "s1", None, now);
        });
        assert!(here("leaving") && here("staying"));
        lease.end();
        gone("leaving");
        assert!(!here("leaving") && here("staying"));
        assert!(!with(|shell| heard_in(shell, "leaving", "s1", Some(&lease), now)));
        assert!(!here("leaving"));
    }
}
