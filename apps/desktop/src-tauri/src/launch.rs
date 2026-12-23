use crate::given::{Given, One};
use orden_base::handed::{BACKGROUND_FLAG, RELAUNCHED_FLAG};
use orden_base::labels::{document_windows, host, in_front, MAIN};
use orden_base::Held as _;
use std::collections::HashSet;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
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
    starts: Vec<Arc<Start>>,
    called: bool,
    over: bool,
}
struct Start {
    argv: Vec<String>,
    cwd: String,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(untagged)]
pub enum Arrived {
    Plain(String),
    Kept { url: String, store: Option<String>, private: bool },
}
#[derive(Default)]
struct Road {
    given: Given<Arrived>,
    listening: HashSet<String>,
}
impl Waiting {
    fn road(&mut self, handed: Handed) -> &mut Road {
        match handed {
            Handed::Pages => &mut self.pages,
            Handed::Pdfs => &mut self.pdfs,
        }
    }
    fn settled(&mut self) {
        self.called &= !self.pages.given.is_over() || !self.pdfs.given.is_over();
    }
}
impl Pending {
    fn hold(&self, handed: Handed, arrived: Vec<String>) {
        self.keep(handed, arrived.into_iter().map(Arrived::Plain));
    }
    fn keep(&self, handed: Handed, arrived: impl IntoIterator<Item = Arrived>) {
        self.0.held().road(handed).given.add(arrived);
    }
    fn heard(&self, start: &Arc<Start>) -> bool {
        let mut waiting = self.0.held();
        if !waiting.over {
            waiting.starts.push(start.clone());
        }
        !waiting.over
    }
    fn begun(&self, start: &Arc<Start>) -> bool {
        let starts = &mut self.0.held().starts;
        let at = starts.iter().position(|one| Arc::ptr_eq(one, start));
        at.map(|at| starts.remove(at)).is_some()
    }
    fn left(&self, links: Vec<String>, cwd: &str) -> Vec<Arc<Start>> {
        let mut waiting = self.0.held();
        waiting.over = true;
        let mut left = std::mem::take(&mut waiting.starts);
        let called = std::mem::take(&mut waiting.called);
        let mut given = waiting.pages.given.left();
        given.extend(waiting.pdfs.given.left());
        let given: Vec<String> = given
            .into_iter()
            .filter_map(|one| match one {
                Arrived::Plain(one) => Some(one),
                Arrived::Kept { .. } => None,
            })
            .collect();
        let given = (called && (links.is_empty() || !given.is_empty())).then_some(given);
        left.extend(links.into_iter().map(|link| vec![link]).chain(given).map(|args| {
            let argv = std::iter::once(String::new()).chain(args).collect();
            Arc::new(Start { argv, cwd: cwd.to_owned() })
        }));
        left
    }
    pub fn launched(&self) {
        self.0.held().launched = true;
    }
    fn page_gone(&self, label: &str) {
        let mut waiting = self.0.held();
        for handed in [Handed::Pages, Handed::Pdfs] {
            let road = waiting.road(handed);
            road.listening.remove(label);
            road.given.page_gone(label);
        }
    }
    pub fn is_listening(&self, label: &str) -> bool {
        self.0.held().pages.listening.contains(label)
    }
    fn take(&self, handed: Handed, label: &str) -> Option<One<Arrived>> {
        let mut waiting = self.0.held();
        let road = waiting.road(handed);
        road.listening.insert(label.to_owned());
        let taken = road.given.take(label);
        waiting.settled();
        taken
    }
    fn shown(&self, handed: Handed, id: Option<u32>) {
        let mut waiting = self.0.held();
        waiting.road(handed).given.shown(id);
        if id.is_some() {
            waiting.settled();
        }
    }
    fn next(&self, handed: Handed, windows: &[Seen]) -> Handover {
        let mut waiting = self.0.held();
        let (launched, called) = (waiting.launched, waiting.called && handed == Handed::Pages);
        let road = waiting.road(handed);
        let carries = road.given.waits();
        if !carries && !called {
            return Handover::Hold;
        }
        match receiver(windows, &road.listening) {
            Some(label) if carries => Handover::To(label),
            Some(label) => Handover::Call(label),
            None if windows.is_empty() && launched => Handover::Open,
            None => Handover::Hold,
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
    shown: Option<u32>,
) -> Option<One<Arrived>> {
    taken(&window, &pending, Handed::Pages, shown)
}
#[tauri::command]
pub fn take_startup_pdfs(
    window: tauri::Window,
    pending: tauri::State<'_, Pending>,
    shown: Option<u32>,
) -> Option<One<Arrived>> {
    taken(&window, &pending, Handed::Pdfs, shown)
}
fn taken(
    window: &tauri::Window,
    pending: &Pending,
    handed: Handed,
    shown: Option<u32>,
) -> Option<One<Arrived>> {
    pending.shown(handed, shown);
    if crate::lifecycle::leaving(window.app_handle()) {
        return None;
    }
    pending.take(handed, window.label())
}
pub fn page_gone(app: &AppHandle, label: &str) {
    if let Some(pending) = app.try_state::<Pending>() {
        pending.page_gone(label);
    }
    if let Some(links) = app.try_state::<crate::uris::Pending>() {
        links.0.held().page_gone(label);
    }
}
pub fn second_launch_heard(app: &AppHandle, argv: Vec<String>, cwd: String) {
    let start = Arc::new(Start { argv, cwd });
    if !app.state::<Pending>().heard(&start) {
        started_again(app, &start);
        return;
    }
    let later = app.clone();
    std::thread::spawn(move || {
        let argv = without_ours(&start.argv);
        let pdfs = orden_documents::handed_pdfs::pdfs_in(&argv, Path::new(&start.cwd));
        let app = later.clone();
        let _ = later.run_on_main_thread(move || {
            if !crate::lifecycle::leaving(&app) && app.state::<Pending>().begun(&start) {
                second_launch(&app, &start.argv, pdfs);
            }
        });
    });
}
pub fn pass_on(app: &AppHandle) {
    let cwd = std::env::current_dir().unwrap_or_default().to_string_lossy().into_owned();
    let links = app.state::<crate::uris::Pending>().0.held().left();
    for start in app.state::<Pending>().left(links, &cwd) {
        started_again(app, &start);
    }
}
fn started_again(app: &AppHandle, start: &Start) {
    use std::process::Stdio;
    let started_in = |cwd: &str| {
        let mut again = orden_base::outside::command(tauri::process::current_binary(&app.env())?);
        if !cwd.is_empty() {
            again.current_dir(cwd);
        }
        again
            .args(start.argv.iter().skip(1))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
    };
    match started_in(&start.cwd).or_else(|_| started_in("")) {
        Ok(child) => orden_base::printed::left_running(child),
        Err(error) => orden_base::logs::say_and_wait(
            app,
            "error",
            &format!("lifecycle: a start that came while Orden was quitting is lost: {error}"),
            std::time::Duration::from_secs(1),
        ),
    }
}
fn second_launch(app: &AppHandle, argv: &[String], pdfs: Vec<std::path::PathBuf>) {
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
    let argv = &without_ours(argv);
    let pending = app.state::<Pending>();
    let reminder = argv.iter().any(|one| orden_reminders::reminders::link::is_reminder(one));
    if !reminder {
        pending.0.held().called = true;
        shown(app);
    }
    crate::uris::hand_over(app, argv);
    pending.hold(Handed::Pages, handed_by(argv));
    pending.hold(Handed::Pdfs, orden_documents::handed_pdfs::admit_handed(app, pdfs));
    deliver(app);
}
pub fn page_up(app: &AppHandle, label: &str) -> bool {
    app.try_state::<Pending>().is_some_and(|pending| pending.is_listening(label))
        && !orden_crashes::stall::page_gone(label)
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
pub fn hand_over_page(app: &AppHandle, url: String, store: Option<String>, private: bool) {
    app.state::<Pending>().keep(Handed::Pages, [Arrived::Kept { url, store, private }]);
    deliver(app);
}
pub fn deliver(app: &AppHandle) {
    if crate::lifecycle::leaving(app) {
        return;
    }
    let pending = app.state::<Pending>();
    for handed in [Handed::Pages, Handed::Pdfs] {
        match pending.next(handed, &seen(app)) {
            Handover::Call(label) => {
                let _ = app.emit_to(label.as_str(), handed.event(), ());
            }
            Handover::To(label) => {
                let _ = app.emit_to(label.as_str(), handed.event(), ());
                if let Some(window) = app.get_window(&label) {
                    bring_forward(&window);
                }
            }
            Handover::Hold => {}
            Handover::Open => {
                let _ = open_again(app);
            }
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
        let _ = sending.try_send(open_again(&building));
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
        .map(|window| Seen { focused: in_front(&window), label: window.label().to_owned() })
        .collect()
}
#[derive(Debug, PartialEq, Eq)]
enum Handover {
    Call(String),
    To(String),
    Hold,
    Open,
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
        handed_by, in_background, receiver, relaunched, restarted_with, without_ours, Arc, Arrived,
        Handed, Handover, Pending, Seen, Start, BACKGROUND_FLAG,
    };
    use orden_base::Held as _;

    fn window(label: &str, focused: bool) -> Seen {
        Seen { label: label.to_owned(), focused }
    }
    fn chosen(windows: &[Seen], listening: &[&str]) -> Option<String> {
        receiver(windows, &listening.iter().map(|one| (*one).to_owned()).collect())
    }
    fn pdf() -> Arrived {
        Arrived::Plain(r"C:\Downloads\a.pdf".to_owned())
    }
    fn taken(pending: &Pending, handed: Handed, page: &str) -> Option<Arrived> {
        pending.take(handed, page).map(|one| one.what)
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
        pending.keep(Handed::Pdfs, [pdf()]);
        assert_eq!(pending.next(Handed::Pdfs, &[]), Handover::Hold);
        pending.launched();
        assert_eq!(pending.next(Handed::Pdfs, &[]), Handover::Open);
        assert_eq!(taken(&pending, Handed::Pdfs, "main"), Some(pdf()));
        assert_eq!(pending.next(Handed::Pdfs, &[]), Handover::Hold);
    }
    #[test]
    fn what_no_page_has_taken_of_a_start_at_the_end_is_started_again() {
        let page = "https://example.com/".to_owned();
        let again = |pending: &Pending, links: &[&str]| -> Vec<Vec<String>> {
            let links = links.iter().map(|one| (*one).to_owned()).collect();
            pending.left(links, "/").iter().map(|start| start.argv[1..].to_vec()).collect()
        };
        let brought = || {
            let pending = Pending::default();
            pending.hold(Handed::Pages, vec![page.clone()]);
            pending.keep(Handed::Pdfs, [pdf()]);
            pending
        };
        let closed = brought();
        closed.0.held().called = true;
        closed.take(Handed::Pages, "main");
        closed.shown(Handed::Pages, Some(1));
        assert_eq!(again(&closed, &[]), [[r"C:\Downloads\a.pdf"]]);
        let given = || {
            let given = brought();
            given.0.held().called = true;
            given.hold(Handed::Pdfs, vec!["b.pdf".into()]);
            for handed in [Handed::Pages, Handed::Pdfs, Handed::Pdfs] {
                given.take(handed, "main");
            }
            given
        };
        assert_eq!(again(&given(), &[]), [[page.as_str(), r"C:\Downloads\a.pdf", "b.pdf"]]);
        let shown = given();
        shown.shown(Handed::Pages, Some(1));
        shown.shown(Handed::Pdfs, Some(1));
        shown.page_gone("main");
        assert_eq!(taken(&shown, Handed::Pdfs, "orden-2"), Some(Arrived::Plain("b.pdf".into())));
        assert!(
            again(&shown, &[]).is_empty(),
            "what two pages went with is not given a third time"
        );
        let shown = given();
        shown.shown(Handed::Pages, Some(1));
        shown.shown(Handed::Pdfs, Some(1));
        shown.shown(Handed::Pdfs, Some(2));
        assert!(again(&shown, &[]).is_empty());
        assert!(again(&brought(), &[]).is_empty(), "its own launch is not started again");
        let quitting = Pending::default();
        quitting.0.held().called = true;
        let start = |arg: &str| {
            Arc::new(Start { argv: vec!["orden".into(), arg.into()], cwd: String::new() })
        };
        assert!(quitting.heard(&start("a.pdf")));
        assert_eq!(again(&quitting, &["orden://search"]), [["a.pdf"], ["orden://search"]]);
        assert!(!quitting.heard(&start("b.pdf")), "a start after the end is not kept");
    }
    #[test]
    fn a_window_is_up_once_it_has_asked_for_its_pages() {
        let pending = Pending::default();
        pending.hold(Handed::Pages, vec!["https://example.com/".into()]);
        assert!(!pending.is_listening("main"));
        let page = Some(Arrived::Plain("https://example.com/".to_owned()));
        assert_eq!(taken(&pending, Handed::Pages, "main"), page);
        assert!(pending.is_listening("main"));
        assert_eq!(taken(&pending, Handed::Pages, "main"), None);
    }
    #[test]
    fn pdfs_wait_on_a_road_of_their_own() {
        let pending = Pending::default();
        let main = [window("main", true)];
        pending.keep(Handed::Pdfs, [pdf()]);
        assert_eq!(taken(&pending, Handed::Pages, "main"), None);
        assert_eq!(pending.next(Handed::Pdfs, &main), Handover::Hold);
        assert_eq!(taken(&pending, Handed::Pdfs, "main"), Some(pdf()));
        pending.keep(Handed::Pdfs, [pdf()]);
        assert_eq!(pending.next(Handed::Pdfs, &main), Handover::To("main".into()));
        pending.page_gone("main");
        assert!(!pending.is_listening("main"));
        assert_eq!(pending.next(Handed::Pdfs, &main), Handover::Hold);
    }
    #[test]
    fn a_page_opened_in_web_data_of_its_own_or_privately_waits_with_where_it_belongs() {
        let pending = Pending::default();
        let page = |store: Option<&str>, private| Arrived::Kept {
            url: "https://account.example/".into(),
            store: store.map(str::to_owned),
            private,
        };
        pending.keep(Handed::Pages, [page(Some("note_3f9a0c17e2b4d685"), false), page(None, true)]);
        let both = [(); 2].map(|()| pending.take(Handed::Pages, "main"));
        let taken = serde_json::to_value(both).expect("said");
        assert_eq!(
            taken,
            serde_json::json!([
                { "id": 1, "what": { "url": "https://account.example/", "store": "note_3f9a0c17e2b4d685", "private": false } },
                { "id": 2, "what": { "url": "https://account.example/", "store": null, "private": true } },
            ])
        );
    }
    #[test]
    fn a_window_that_went_listens_for_nothing() {
        let pending = Pending::default();
        pending.take(Handed::Pages, "orden-2");
        pending.page_gone("orden-2");
        assert!(!pending.is_listening("orden-2"));
    }
    #[test]
    fn a_launch_token_is_taken_off_the_arguments_it_travels_with() {
        let argv: Vec<String> =
            ["orden", "https://orden.so", "--activation-token=abc", "--quick-add"]
                .map(String::from)
                .into();
        assert_eq!(without_ours(&argv), vec!["orden".to_owned(), "https://orden.so".to_owned()]);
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
