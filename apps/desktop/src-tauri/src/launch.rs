use orden_base::handed::{BACKGROUND_FLAG, RELAUNCHED_FLAG};
use orden_base::labels::{document_windows, host, MAIN};
use orden_base::Held as _;
use std::collections::HashSet;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

static WINDOWS: AtomicU32 = AtomicU32::new(0);
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Handed {
    Pages,
    Pdfs,
}
impl Handed {
    fn event(self) -> &'static str {
        match self {
            Self::Pages => "orden://open-pages",
            Self::Pdfs => "orden://open-pdfs",
        }
    }
}
#[derive(Default)]
pub struct Pending(Mutex<Waiting>);
#[derive(Default)]
struct Waiting {
    pages: Road,
    pdfs: Road,
    launched: bool,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(untagged)]
pub enum Arrived {
    Plain(String),
    Kept { url: String, store: Option<String>, private: bool },
}
impl Arrived {
    pub fn page(url: String, store: Option<String>, private: bool) -> Self {
        if store.is_none() && !private {
            Self::Plain(url)
        } else {
            Self::Kept { url, store, private }
        }
    }
}
#[derive(Default)]
struct Road {
    waiting: Vec<Arrived>,
    listening: HashSet<String>,
}
impl Waiting {
    fn road(&mut self, handed: Handed) -> &mut Road {
        match handed {
            Handed::Pages => &mut self.pages,
            Handed::Pdfs => &mut self.pdfs,
        }
    }
}
impl Pending {
    pub fn hold(&self, handed: Handed, arrived: Vec<String>) {
        let mut waiting = self.0.held();
        waiting.road(handed).waiting.extend(arrived.into_iter().map(Arrived::Plain));
    }
    pub fn launched(&self) {
        self.0.held().launched = true;
    }
    pub fn forget(&self, label: &str) {
        let mut waiting = self.0.held();
        waiting.pages.listening.remove(label);
        waiting.pdfs.listening.remove(label);
    }
    pub fn is_listening(&self, label: &str) -> bool {
        self.0.held().pages.listening.contains(label)
    }
    fn take(&self, handed: Handed, label: &str) -> Vec<Arrived> {
        let mut waiting = self.0.held();
        let road = waiting.road(handed);
        road.listening.insert(label.to_owned());
        std::mem::take(&mut road.waiting)
    }
    fn hand(&self, handed: Handed, windows: &[Seen], arrived: Vec<Arrived>) -> Handover {
        let mut waiting = self.0.held();
        let launched = waiting.launched;
        let road = waiting.road(handed);
        if let Some(label) = receiver(windows, &road.listening) {
            return Handover::To(label, arrived);
        }
        road.waiting.extend(arrived);
        if windows.is_empty() && launched {
            Handover::HoldAndOpen
        } else {
            Handover::Hold
        }
    }
}
pub fn handed_by(args: &[String]) -> Vec<String> {
    orden_web::web_handed::pages_in(args)
}
pub fn hold_handed(app: &AppHandle, args: &[std::ffi::OsString], cwd: &std::path::Path) {
    if let Some(pending) = app.try_state::<Pending>() {
        let words: Vec<String> =
            args.iter().map(|one| one.to_string_lossy().into_owned()).collect();
        pending.hold(Handed::Pages, handed_by(&words));
        let pdfs = orden_documents::handed_pdfs::pdfs_in(args, cwd);
        pending.hold(Handed::Pdfs, orden_documents::handed_pdfs::admit_handed(app, pdfs));
    }
}
#[tauri::command]
pub fn take_startup_pages(
    window: tauri::Window,
    pending: tauri::State<'_, Pending>,
) -> Vec<Arrived> {
    pending.take(Handed::Pages, window.label())
}
#[tauri::command]
pub fn take_startup_pdfs(
    window: tauri::Window,
    pending: tauri::State<'_, Pending>,
) -> Vec<Arrived> {
    pending.take(Handed::Pdfs, window.label())
}
pub fn second_launch_heard(app: &AppHandle, argv: Vec<String>, cwd: String) {
    let later = app.clone();
    std::thread::spawn(move || {
        let answering = later.clone();
        let _ = later.run_on_main_thread(move || second_launch(&answering, &argv, &cwd));
    });
}
fn second_launch(app: &AppHandle, argv: &[String], cwd: &str) {
    if in_background(argv) {
        return;
    }
    let pressed = crate::hotkeys::Which::asked_by(argv);
    if !pressed.is_empty() {
        for which in pressed {
            crate::hotkeys::pressed(app, which, None);
        }
        return;
    }
    if let Some(unread) = unread_link(argv) {
        use tauri_plugin_deep_link::DeepLinkExt as _;
        app.deep_link().handle_cli_arguments(unread.iter());
    }
    let argv = &without_ours(argv);
    let reminder = argv.iter().any(|one| orden_reminders::reminders::link::is_reminder(one));
    if !reminder {
        shown(app);
    }
    hand_over(app, Handed::Pages, handed_by(argv));
    let (app, argv, cwd) = (app.clone(), argv.clone(), cwd.to_owned());
    std::thread::spawn(move || {
        let pdfs = orden_documents::handed_pdfs::pdfs_in(&argv, std::path::Path::new(&cwd));
        hand_over(&app, Handed::Pdfs, orden_documents::handed_pdfs::admit_handed(&app, pdfs));
    });
}
pub fn page_up(app: &AppHandle, label: &str) -> bool {
    app.try_state::<Pending>().is_some_and(|pending| pending.is_listening(label))
        && !orden_crashes::stall::page_gone(label)
}
fn token_in(argv: &[String]) -> Option<String> {
    argv.iter()
        .skip(1)
        .find_map(|one| one.strip_prefix(TOKEN_FLAG))
        .filter(|token| !token.is_empty())
        .map(str::to_owned)
}
fn without_ours(argv: &[String]) -> Vec<String> {
    argv.iter()
        .filter(|one| {
            !one.starts_with(TOKEN_FLAG)
                && one.as_str() != BACKGROUND_FLAG
                && one.as_str() != RELAUNCHED_FLAG
                && !crate::hotkeys::Which::is_flag(one)
        })
        .cloned()
        .collect()
}
fn unread_link(argv: &[String]) -> Option<Vec<String>> {
    token_in(argv).map(|_| without_ours(argv))
}
pub const TOKEN_FLAG: &str = "--activation-token=";
pub fn restart_env() -> tauri::Env {
    let mut env = tauri::Env::default();
    env.args_os = restarted_with(&env.args_os);
    env
}
fn restarted_with(args: &[std::ffi::OsString]) -> Vec<std::ffi::OsString> {
    let flags = args
        .iter()
        .skip(1)
        .take_while(|one| one.as_os_str() != orden_base::handed::LINK_FLAG)
        .filter(|one| {
            let said = one.to_string_lossy();
            said.starts_with("--") && without_ours(&[said.into_owned()]).len() == 1
        });
    let relaunched = args.first().map(|_| std::ffi::OsString::from(RELAUNCHED_FLAG));
    args.iter().take(1).chain(flags).cloned().chain(relaunched).collect()
}
pub fn relaunched<A: AsRef<std::ffi::OsStr>>(argv: &[A]) -> bool {
    argv.iter().skip(1).any(|one| one.as_ref() == RELAUNCHED_FLAG)
}
pub fn in_background<A: AsRef<std::ffi::OsStr>>(argv: &[A]) -> bool {
    argv.iter().skip(1).any(|one| one.as_ref() == BACKGROUND_FLAG)
}
pub fn hand_over(app: &AppHandle, handed: Handed, arrived: Vec<String>) {
    handed_over(app, handed, arrived.into_iter().map(Arrived::Plain).collect());
}
pub fn hand_over_page(app: &AppHandle, url: String, store: Option<String>, private: bool) {
    handed_over(app, Handed::Pages, vec![Arrived::page(url, store, private)]);
}
fn handed_over(app: &AppHandle, handed: Handed, arrived: Vec<Arrived>) {
    if arrived.is_empty() {
        return;
    }
    let Some(pending) = app.try_state::<Pending>() else {
        return;
    };
    match pending.hand(handed, &seen(app), arrived) {
        Handover::To(label, arrived) => {
            let _ = app.emit_to(label.as_str(), handed.event(), arrived);
            if let Some(window) = app.get_window(&label) {
                bring_forward(&window);
            }
        }
        Handover::Hold => {}
        Handover::HoldAndOpen => {
            let _ = open_again(app);
        }
    }
}
pub fn brought_up(window: &tauri::Window) {
    if orden_placement::placement::away().is_none() {
        let _ = window.show();
    }
    bring_forward(window);
}
pub fn shown(app: &AppHandle) {
    match host(app) {
        Some(window) => brought_up(&window),
        None => open_for_what_waits(app),
    }
}
pub fn open_for_what_waits(app: &AppHandle) {
    let launched = app.try_state::<Pending>().is_some_and(|pending| pending.0.held().launched);
    if launched && document_windows(app).is_empty() {
        let _ = open_again(app);
    }
}
#[cfg(target_os = "macos")]
pub fn reopen(app: &AppHandle) {
    let windows = document_windows(app);
    let waiting = windows.iter().find(|window| window.label() == MAIN).or_else(|| windows.first());
    match waiting {
        Some(window) => {
            let _ = window.show();
            bring_forward(window);
        }
        None => {
            let _ = open_again(app);
        }
    }
}
#[tauri::command]
pub async fn new_window(app: AppHandle) -> Result<(), String> {
    let (sending, mut waiting) = tauri::async_runtime::channel(1);
    let building = app.clone();
    app.run_on_main_thread(move || {
        let _ = sending.try_send(open_window(&building, &free_label(&building)));
    })
    .map_err(|error| format!("could not open another window: {error}"))?;
    waiting.recv().await.unwrap_or_else(|| Err("could not open another window".to_string()))
}
fn open_window(app: &AppHandle, label: &str) -> Result<(), String> {
    opened(window_builder(app, label))
}
fn open_again(app: &AppHandle) -> Result<(), String> {
    let label = reopened_label(app);
    if label != MAIN {
        return open_window(app, &label);
    }
    opened(orden_placement::placement::reopened(app, window_builder(app, MAIN)))
}
fn window_builder<'a>(
    app: &'a AppHandle,
    label: &str,
) -> WebviewWindowBuilder<'a, orden_base::Engine, AppHandle> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::default())
        .initialization_script(orden_carry::old_home::script())
        .title("Orden")
        .inner_size(1180.0, 760.0)
        .min_inner_size(520.0, 400.0);
    #[cfg(not(any(target_os = "macos", windows)))]
    let builder = builder.disable_drag_drop_handler();
    let builder = match orden_system::ground::worn() {
        Some(colour) => builder.background_color(colour),
        None => builder,
    };
    #[cfg(target_os = "macos")]
    let builder = builder.visible(false);
    let builder = crate::engine::own_window(app, builder);
    builder
}
fn opened(builder: WebviewWindowBuilder<'_, orden_base::Engine, AppHandle>) -> Result<(), String> {
    let building = orden_system::appearance::own_frame(builder);
    let window = orden_placement::placement::built(building)
        .map_err(|error| format!("could not open another window: {error}"))?;
    orden_web::pinch::let_through(window.as_ref());
    #[cfg(target_os = "macos")]
    {
        orden_system::lights::hold(&window);
        if orden_placement::placement::away().is_none() {
            window.show().map_err(|error| format!("could not show the window: {error}"))?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = window;
    Ok(())
}
fn reopened_label(app: &AppHandle) -> String {
    if app.get_window(MAIN).is_none() {
        MAIN.to_owned()
    } else {
        free_label(app)
    }
}
fn bring_forward(window: &tauri::Window) {
    orden_placement::placement::raised(window);
}
#[tauri::command]
pub fn show_window(window: tauri::Window) {
    bring_forward(&window);
}
struct Seen {
    label: String,
    focused: bool,
}
fn seen(app: &AppHandle) -> Vec<Seen> {
    document_windows(app)
        .into_iter()
        .map(|window| Seen {
            focused: window.is_focused().unwrap_or(false),
            label: window.label().to_owned(),
        })
        .collect()
}
#[derive(Debug, PartialEq, Eq)]
enum Handover {
    To(String, Vec<Arrived>),
    Hold,
    HoldAndOpen,
}
fn receiver(windows: &[Seen], listening: &HashSet<String>) -> Option<String> {
    let listeners = || windows.iter().filter(|one| listening.contains(&one.label));
    listeners()
        .find(|one| one.focused)
        .or_else(|| listeners().find(|one| one.label == MAIN))
        .or_else(|| listeners().next())
        .map(|one| one.label.clone())
}
fn free_label(app: &AppHandle) -> String {
    loop {
        let label = format!("orden-{}", WINDOWS.fetch_add(1, Ordering::Relaxed) + 2);
        if app.get_window(&label).is_none() {
            return label;
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{
        handed_by, in_background, receiver, relaunched, restarted_with, token_in, unread_link,
        without_ours, Arrived, Handed, Handover, Pending, Seen, BACKGROUND_FLAG,
    };

    fn window(label: &str, focused: bool) -> Seen {
        Seen { label: label.to_owned(), focused }
    }
    fn chosen(windows: &[Seen], listening: &[&str]) -> Option<String> {
        receiver(windows, &listening.iter().map(|one| (*one).to_owned()).collect())
    }
    fn pdf() -> Vec<Arrived> {
        vec![Arrived::Plain(r"C:\Downloads\a.pdf".to_owned())]
    }
    #[test]
    fn pages_go_to_the_window_in_front() {
        let windows = [window("main", false), window("orden-2", true)];
        assert_eq!(chosen(&windows, &["main", "orden-2"]).as_deref(), Some("orden-2"));
    }
    #[test]
    fn with_nothing_in_front_the_first_window_takes_them() {
        let windows = [window("orden-3", false), window("main", false)];
        assert_eq!(chosen(&windows, &["orden-3", "main"]).as_deref(), Some("main"));
        let windows = [window("orden-3", false)];
        assert_eq!(chosen(&windows, &["orden-3"]).as_deref(), Some("orden-3"));
    }
    #[test]
    fn a_window_still_loading_is_not_handed_anything() {
        let windows = [window("main", true)];
        assert_eq!(chosen(&windows, &[]), None);
        let windows = [window("main", true), window("orden-2", false)];
        assert_eq!(chosen(&windows, &["orden-2"]).as_deref(), Some("orden-2"));
    }
    #[test]
    fn with_no_window_at_all_one_is_opened_once_the_launch_is_through() {
        let pending = Pending::default();
        assert_eq!(pending.hand(Handed::Pdfs, &[], pdf()), Handover::Hold);
        pending.launched();
        assert_eq!(pending.hand(Handed::Pdfs, &[], pdf()), Handover::HoldAndOpen);
        assert_eq!(pending.take(Handed::Pdfs, "main"), [pdf(), pdf()].concat());
    }
    #[test]
    fn a_pdf_handed_as_the_window_starts_listening_reaches_it_once_in_either_order() {
        let pending = Pending::default();
        assert_eq!(pending.hand(Handed::Pdfs, &[window("main", true)], pdf()), Handover::Hold);
        assert_eq!(pending.take(Handed::Pdfs, "main"), pdf());

        let pending = Pending::default();
        let windows = [window("main", true)];
        assert!(pending.take(Handed::Pdfs, "main").is_empty());
        assert_eq!(
            pending.hand(Handed::Pdfs, &windows, pdf()),
            Handover::To("main".to_owned(), pdf())
        );
        assert!(pending.take(Handed::Pdfs, "main").is_empty());
    }
    #[test]
    fn a_window_is_up_once_it_has_asked_for_its_pages() {
        let pending = Pending::default();
        pending.hold(Handed::Pages, vec!["https://example.com/".into()]);
        assert!(!pending.is_listening("main"));
        assert_eq!(
            pending.take(Handed::Pages, "main"),
            vec![Arrived::Plain("https://example.com/".to_owned())]
        );
        assert!(pending.is_listening("main"));
        assert!(pending.take(Handed::Pages, "main").is_empty());
    }
    #[test]
    fn pdfs_wait_on_a_road_of_their_own() {
        let pending = Pending::default();
        let main = [window("main", true)];
        pending.hold(Handed::Pdfs, vec![r"C:\Downloads\a.pdf".into()]);
        assert!(pending.take(Handed::Pages, "main").is_empty());
        assert_eq!(pending.hand(Handed::Pdfs, &main, pdf()), Handover::Hold);
        assert_eq!(
            pending.take(Handed::Pdfs, "main"),
            [vec![Arrived::Plain(r"C:\Downloads\a.pdf".to_owned())], pdf()].concat()
        );
        assert_eq!(pending.hand(Handed::Pdfs, &main, pdf()), Handover::To("main".into(), pdf()));
        pending.forget("main");
        assert!(!pending.is_listening("main"));
        assert_eq!(pending.hand(Handed::Pdfs, &main, pdf()), Handover::Hold);
    }
    #[test]
    fn a_page_opened_in_web_data_of_its_own_or_privately_waits_with_where_it_belongs() {
        let pending = Pending::default();
        let page = |store: Option<&str>, private| {
            Arrived::page("https://account.example/".into(), store.map(str::to_owned), private)
        };
        let kept = [page(Some("note_3f9a0c17e2b4d685"), false), page(None, true)];
        assert_eq!(pending.hand(Handed::Pages, &[], kept.into()), Handover::Hold);
        assert_eq!(pending.hand(Handed::Pages, &[], vec![page(None, false)]), Handover::Hold);
        let taken = serde_json::to_value(pending.take(Handed::Pages, "main")).expect("said");
        assert_eq!(
            taken,
            serde_json::json!([
                { "url": "https://account.example/", "store": "note_3f9a0c17e2b4d685", "private": false },
                { "url": "https://account.example/", "store": null, "private": true },
                "https://account.example/",
            ])
        );
        let source = include_str!("launch.rs").replace('\r', "");
        let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
        assert!(!code.contains("Handover::Hold | Handover::HoldAndOpen => hand_over("));
        assert_eq!(code.matches("app.emit_to(label.as_str(), handed.event(), arrived)").count(), 1);
    }
    #[test]
    fn a_window_that_went_listens_for_nothing() {
        let pending = Pending::default();
        pending.take(Handed::Pages, "orden-2");
        pending.forget("orden-2");
        assert!(!pending.is_listening("orden-2"));
    }
    #[test]
    fn a_launch_token_travels_with_the_arguments_and_is_taken_off_them() {
        let argv: Vec<String> =
            ["orden", "https://orden.so", "--activation-token=abc", "--quick-add"]
                .map(String::from)
                .into();
        assert_eq!(token_in(&argv).as_deref(), Some("abc"));
        assert_eq!(without_ours(&argv), vec!["orden".to_owned(), "https://orden.so".to_owned()]);
        let bare: Vec<String> = ["orden", "--activation-token="].map(String::from).into();
        assert_eq!(token_in(&bare), None);
    }
    #[test]
    fn an_agents_launch_asks_for_no_window() {
        let agent: Vec<String> = ["orden", BACKGROUND_FLAG].map(String::from).into();
        assert!(in_background(&agent));
        assert_eq!(without_ours(&agent), vec!["orden".to_owned()]);
        for reader in [vec!["orden"], vec!["orden", "https://orden.so"], vec![BACKGROUND_FLAG]] {
            let argv: Vec<String> = reader.into_iter().map(String::from).collect();
            assert!(!in_background(&argv), "{argv:?}");
        }
    }
    #[test]
    fn a_link_beside_a_token_is_read_again_without_it() {
        let link = "orden://open?path=Inbox.md";
        let read = Some(vec!["orden".to_owned(), link.to_owned()]);
        let last: Vec<String> = ["orden", link, "--activation-token=abc"].map(String::from).into();
        assert_eq!(unread_link(&last), read);
        let first: Vec<String> = ["orden", "--activation-token=abc", link].map(String::from).into();
        assert_eq!(unread_link(&first), read);
        let bare: Vec<String> = ["orden", link].map(String::from).into();
        assert_eq!(unread_link(&bare), None);
    }
    #[test]
    fn a_command_line_hands_over_pages_and_never_a_note() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Idea.md");
        std::fs::write(&note, "# Idea").expect("a note");
        let note = note.to_string_lossy().to_string();
        assert!(handed_by(&["orden.exe".into(), note.clone()]).is_empty());
        assert_eq!(
            handed_by(&["orden.exe".into(), note.clone(), "https://example.com".into()]),
            vec!["https://example.com/".to_owned()]
        );
        let pages =
            handed_by(&["orden.exe".into(), "--url".into(), "https://example.com/".into(), note]);
        assert_eq!(pages.len(), 1);
        assert!(pages[0].starts_with("https://example.com/"));
    }
    #[test]
    fn every_webview_takes_its_own_drops() {
        let mut taken = Vec::new();
        for (name, path) in crate::sources() {
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            let text = text.split("#[cfg(test)]").next().unwrap_or_default();
            let built = text.matches("WebviewWindowBuilder::new(").count()
                + text.matches("WebviewWindowBuilder::from_config(").count()
                + text.matches("WebviewBuilder::new(").count();
            if text.matches(".disable_drag_drop_handler()").count() < built {
                taken.push(name);
            }
        }
        taken.sort();
        assert!(taken.is_empty(), "a webview built with Tauri's drop handler on: {taken:?}");
    }
    #[test]
    fn a_restart_hands_nothing_over_again() {
        let line = |args: &[&str]| -> Vec<std::ffi::OsString> {
            args.iter().map(std::ffi::OsString::from).collect()
        };
        let bing = "https://www.bing.com/search?q=ordnett&FORM=WSBEDG&PC=WSBREC";
        assert_eq!(
            restarted_with(&line(&["orden.exe", "--url", bing])),
            line(&["orden.exe", "--relaunched"])
        );
        assert_eq!(
            restarted_with(&line(&[
                "orden",
                "--remote-debugging-port=9222",
                "notes/a.md",
                "orden://open?x=1",
                "https://example.com/",
                "--quick-add",
                "--stop-agents",
                "--background",
                "--activation-token=abc",
                "--url",
                "--kept-after-the-link",
            ])),
            line(&["orden", "--remote-debugging-port=9222", "--relaunched"])
        );
        assert_eq!(restarted_with(&[]), line(&[]));
    }
    #[test]
    fn a_restart_is_told_it_is_a_relaunch_once() {
        let line = |args: &[&str]| -> Vec<std::ffi::OsString> {
            args.iter().map(std::ffi::OsString::from).collect()
        };
        let again =
            restarted_with(&line(&["orden", "--relaunched", "--remote-debugging-port=9222"]));
        assert_eq!(again, line(&["orden", "--remote-debugging-port=9222", "--relaunched"]));
        assert!(relaunched(&again));
        assert!(!relaunched(&line(&["orden", "notes/a.md"])));
        assert!(!relaunched(&line(&["--relaunched"])));
    }
}
