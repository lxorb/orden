use orden_base::Held as _;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Emitter, ExitRequestApi, Manager, RunEvent, WindowEvent};

use crate::launch;
use orden_base::labels::document_windows;
use orden_base::one_app::DataFolder;

const QUIT: &str = "orden://quit";
const QUIT_ASK: &str = "orden://quit-ask";
const UPDATE_SETTLE: &str = "orden://update-settle";
const SETTLE_WAIT: Duration = Duration::from_secs(4);
pub struct Quitting(AtomicU8);
impl Default for Quitting {
    fn default() -> Self {
        Self(AtomicU8::new(RUNNING))
    }
}
const RUNNING: u8 = 0;
const ASKING: u8 = 1;
const LEAVING: u8 = 2;
const CONFIRMING: u8 = 3;
const CLOSING: u8 = 4;
impl Quitting {
    fn now(&self) -> u8 {
        self.0.load(Ordering::SeqCst)
    }
    fn set(&self, to: u8, folder: Option<&DataFolder>) {
        let from = self.0.swap(to, Ordering::SeqCst);
        launch::told(&format!("quit state {from} -> {to}"));
        let Some(folder) = folder else {
            return;
        };
        if decided(to) {
            folder.leaving();
        } else {
            let _ = folder.back();
        }
    }
}
#[derive(Default)]
pub struct Installer {
    taken: AtomicBool,
    closing: Mutex<HashSet<String>>,
    unanswered: Mutex<HashSet<String>>,
    answered: Condvar,
}
impl Installer {
    fn take(&self) -> bool {
        !self.taken.swap(true, Ordering::SeqCst)
    }
    fn release(&self) {
        self.taken.store(false, Ordering::SeqCst);
    }
    fn closing(&self, label: &str, others: impl IntoIterator<Item = String>) -> usize {
        let mut closing = self.closing.held();
        closing.insert(label.to_owned());
        others.into_iter().filter(|other| !closing.contains(other)).count()
    }
    fn expect(&self, labels: impl IntoIterator<Item = String>) {
        *self.lock() = labels.into_iter().collect();
    }
    fn heard(&self, label: &str) {
        if self.lock().remove(label) {
            self.answered.notify_all();
        }
    }
    fn gone(&self, label: &str) {
        self.closing.held().remove(label);
        self.heard(label);
    }
    fn wait(&self, within: Duration) -> Vec<String> {
        let (left, _) = self
            .answered
            .wait_timeout_while(self.lock(), within, |unanswered| !unanswered.is_empty())
            .unwrap_or_else(PoisonError::into_inner);
        left.iter().cloned().collect()
    }
    fn lock(&self) -> std::sync::MutexGuard<'_, HashSet<String>> {
        self.unanswered.held()
    }
}
pub fn managed(builder: tauri::Builder<orden_base::Engine>) -> tauri::Builder<orden_base::Engine> {
    builder.manage(Quitting::default()).manage(Installer::default())
}
pub fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            orden_base::logs::say(
                app,
                "info",
                &format!("the system opened {} item(s) in Orden", urls.len()),
            );
            if leaving(app) {
                let argv: Vec<String> = std::iter::once(String::new())
                    .chain(urls.iter().map(|url| {
                        url.to_file_path().map_or_else(
                            |()| url.to_string(),
                            |path| path.to_string_lossy().into_owned(),
                        )
                    }))
                    .collect();
                let cwd = std::env::current_dir().unwrap_or_default();
                launch::started_again(app, &argv, &cwd.to_string_lossy());
                return;
            }
            launch::hand_over(
                app,
                launch::Handed::Pages,
                orden_web::web_handed::pages_among(&urls),
            );
            let app = app.clone();
            std::thread::spawn(move || {
                let pdfs = orden_documents::handed_pdfs::pdfs_among(&urls);
                launch::hand_over(
                    &app,
                    launch::Handed::Pdfs,
                    orden_documents::handed_pdfs::admit_handed(&app, pdfs),
                );
            });
        }
        #[cfg(target_os = "macos")]
        RunEvent::Ready => asked_to_quit::listen(app),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => launch::reopen(app),
        RunEvent::ExitRequested { code, api, .. } => {
            #[cfg(target_os = "macos")]
            if code == Some(tauri::RESTART_EXIT_CODE) {
                front_to_the_next();
            }
            exit_requested(app, code, &api);
        }
        RunEvent::Exit => {
            orden_crashes::crashes::ended_well();
            orden_pty::terminal::end_all(app);
            orden_ai::ai_cli::end_all(app);
            orden_opencode::stop_all();
            orden_mcp_client::stop_all();
            orden_agents::stop::quitting();
            orden_reminders::notices::clear_all(app);
        }
        RunEvent::WindowEvent {
            event: WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }),
            ..
        } => orden_documents::dropped_paths::dropped(app, &paths),
        RunEvent::WindowEvent { label, event: WindowEvent::Focused(true), .. } => {
            if state(app).now() == CLOSING {
                state(app).set(RUNNING, folder(app).as_deref());
            }
            if let Some(window) = app.get_window(&label) {
                orden_web::keyboard::no_hidden_menu(&window);
            }
            orden_web::keyboard::window_came_back(app, &label);
        }
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { .. }, .. } => {
            close_asked(app, &label);
        }
        RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } => {
            launch::told(&format!("window {label} destroyed"));
            if let Some(pending) = app.try_state::<launch::Pending>() {
                pending.forget(&label);
            }
            app.state::<orden_agents::endpoint::Waiting>().forget(&label);
            app.state::<Installer>().gone(&label);
            orden_crashes::crashes::window_gone(&label);
            orden_pty::terminal::window_gone(
                app,
                &label,
                !leaving(app) && !document_windows(app).is_empty(),
            );
            orden_explorer::explorer::watch::window_gone(app, &label);
            orden_ai::ai_cli::window_gone(app, &label);
            let now = state(app).now();
            let documents = document_windows(app).len();
            if (now == ASKING || now == CONFIRMING || now == CLOSING) && documents == 0 {
                leave(app);
            }
            let tray = orden_agents::shell::in_tray();
            if !helpers_stay(cfg!(target_os = "macos"), now, documents, tray) {
                let_helpers_go(app);
            }
        }
        _ => {}
    }
}
fn helpers_stay(mac: bool, now: u8, documents: usize, tray: bool) -> bool {
    mac || tray || documents > 0 || now != RUNNING
}
fn let_helpers_go(app: &AppHandle) {
    for (label, window) in app.windows() {
        if orden_base::labels::kept_for_the_documents(&label) {
            let _ = window.destroy();
        }
    }
}
fn installer_may_start(closing: bool, now: u8, others: usize) -> bool {
    !closing || now == ASKING || others == 0
}
#[tauri::command]
pub fn update_may_install(webview: tauri::Webview, closing: bool) -> bool {
    if !cfg!(windows) {
        return true;
    }
    let app = webview.app_handle();
    let installer = app.state::<Installer>();
    let others = listening_windows(app, Some(webview.label()))
        .iter()
        .map(|window| window.label().to_owned())
        .collect::<Vec<_>>();
    let others = if closing { installer.closing(webview.label(), others) } else { others.len() };
    installer_may_start(closing, state(app).now(), others) && installer.take()
}
#[tauri::command]
pub fn update_install_failed(app: AppHandle) {
    app.state::<Installer>().release();
}
#[tauri::command]
pub fn update_settled(webview: tauri::Webview) {
    webview.app_handle().state::<Installer>().heard(webview.label());
}
pub fn before_installer(app: &AppHandle, from: &str) {
    orden_placement::placement::note_every_window(app);
    let installer = app.state::<Installer>();
    let others: Vec<String> =
        listening_windows(app, Some(from)).iter().map(|window| window.label().to_owned()).collect();
    installer.expect(others.iter().cloned());
    for label in &others {
        let _ = app.emit_to(label.as_str(), UPDATE_SETTLE, ());
    }
    let left = installer.wait(SETTLE_WAIT);
    if !left.is_empty() {
        orden_base::trace::mark("update: installer starting with a window not settled");
    }
}
pub fn quit(app: &AppHandle) {
    let quitting = state(app);
    if quitting.now() == ASKING || quitting.now() == LEAVING {
        return;
    }
    let windows = listening_windows(app, None);
    let asker = windows
        .iter()
        .find(|window| window.is_focused().unwrap_or(false))
        .or_else(|| windows.iter().find(|window| window.is_visible().unwrap_or(false)))
        .or_else(|| windows.first());
    let Some(asker) = asker else {
        quit_now(app);
        return;
    };
    quitting.set(CONFIRMING, folder(app).as_deref());
    let _ = app.emit_to(asker.label(), QUIT_ASK, ());
}
fn listening_windows(app: &AppHandle, except: Option<&str>) -> Vec<tauri::Window> {
    let pending = app.try_state::<launch::Pending>();
    document_windows(app)
        .into_iter()
        .filter(|window| Some(window.label()) != except)
        .filter(|window| {
            pending.as_ref().is_some_and(|pending| pending.is_listening(window.label()))
        })
        .collect()
}
#[tauri::command(async)]
pub fn quit_confirmed(webview: tauri::Webview) {
    let app = webview.app_handle();
    if orden_base::labels::is_document_window(webview.label()) && state(app).now() == CONFIRMING {
        quit_now(app);
    }
}
pub fn quit_now(app: &AppHandle) {
    let quitting = state(app);
    quitting.set(ASKING, folder(app).as_deref());
    orden_placement::placement::note_every_window(app);
    let windows = document_windows(app);
    if windows.is_empty() {
        leave(app);
        return;
    }
    let pending = app.try_state::<launch::Pending>();
    for window in windows {
        let label = window.label().to_owned();
        let listening = pending.as_ref().is_some_and(|pending| pending.is_listening(&label));
        let (app, going) = (app.clone(), window.clone());
        let ask = move || {
            if listening {
                let _ = app.emit_to(label.as_str(), QUIT, ());
            } else {
                let _ = going.destroy();
            }
        };
        orden_web::web_cookies::kept(&window, ask);
    }
}
#[cfg(target_os = "macos")]
fn front_to_the_next() {
    use objc2::sel;
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSApplication;
    use objc2_foundation::{NSBundle, NSObjectProtocol};

    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    let app = NSApplication::sharedApplication(main);
    let yields = app.respondsToSelector(sel!(yieldActivationToApplicationWithBundleIdentifier:));
    if !yields || !app.isActive() {
        return;
    }
    if let Some(ours) = NSBundle::mainBundle().bundleIdentifier() {
        app.yieldActivationToApplicationWithBundleIdentifier(&ours);
    }
}
#[cfg(target_os = "macos")]
mod asked_to_quit {
    use objc2::runtime::{AnyObject, Imp, Sel};
    use objc2::{ffi, sel, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSEventMask, NSEventModifierFlags, NSEventType};
    use objc2_foundation::{NSDate, NSString};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter as _};

    static APP: OnceLock<AppHandle> = OnceLock::new();
    const CANCEL: usize = 0;
    const NOW: usize = 1;
    const LATER: usize = 2;
    const HOLD: f64 = 1.0;
    const QUIT_HOLD: &str = "orden://quit-hold";
    static WAITING: AtomicBool = AtomicBool::new(false);
    type ShouldTerminate = extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize;
    #[allow(
        unsafe_code,
        reason = "adding a method to a class AppKit owns is the Objective-C runtime's own call, which has no safe wrapper"
    )]
    pub fn listen(app: &AppHandle) {
        if APP.set(app.clone()).is_err() {
            return;
        }
        let Some(main) = MainThreadMarker::new() else {
            return;
        };
        let Some(delegate) = NSApplication::sharedApplication(main).delegate() else {
            return;
        };
        let object: &AnyObject = delegate.as_ref();
        let answer: ShouldTerminate = should_terminate;
        unsafe {
            let class = ffi::object_getClass(std::ptr::from_ref(object)).cast_mut();
            let imp = std::mem::transmute::<ShouldTerminate, Imp>(answer);
            ffi::class_addMethod(class, sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr());
        }
    }
    extern "C-unwind" fn should_terminate(_: &AnyObject, _: Sel, _: *mut AnyObject) -> usize {
        let Some(app) = APP.get() else {
            return NOW;
        };
        if super::state(app).now() == super::LEAVING {
            return NOW;
        }
        if let_go_early() {
            hold_to_quit(app);
            return CANCEL;
        }
        super::quit(app);
        if super::state(app).now() == super::LEAVING {
            return NOW;
        }
        WAITING.store(true, Ordering::SeqCst);
        LATER
    }
    fn let_go_early() -> bool {
        let Some(main) = MainThreadMarker::new() else {
            return false;
        };
        let application = NSApplication::sharedApplication(main);
        let Some(pressed) = application.currentEvent() else {
            return false;
        };
        if pressed.r#type() != NSEventType::KeyDown
            || !pressed.modifierFlags().contains(NSEventModifierFlags::Command)
        {
            return false;
        }
        let key = pressed.keyCode();
        let until = NSDate::dateWithTimeIntervalSinceNow(HOLD);
        let mode = NSString::from_str("kCFRunLoopDefaultMode");
        let heard = NSEventMask::KeyDown | NSEventMask::KeyUp | NSEventMask::FlagsChanged;
        while let Some(event) = application.nextEventMatchingMask_untilDate_inMode_dequeue(
            heard,
            Some(&until),
            &mode,
            true,
        ) {
            let still = match event.r#type() {
                NSEventType::KeyDown => event.isARepeat() && event.keyCode() == key,
                NSEventType::FlagsChanged => {
                    event.modifierFlags().contains(NSEventModifierFlags::Command)
                }
                _ => false,
            };
            if !still {
                application.postEvent_atStart(&event, true);
                return true;
            }
        }
        false
    }
    fn hold_to_quit(app: &AppHandle) {
        if let Some(window) = orden_base::labels::document_windows(app)
            .into_iter()
            .find(|window| window.is_focused().unwrap_or(false))
        {
            let _ = app.emit_to(window.label(), QUIT_HOLD, ());
        }
    }
    pub fn answer(app: &AppHandle, yes: bool) -> bool {
        use tauri::Manager as _;
        if !WAITING.swap(false, Ordering::SeqCst) {
            return false;
        }
        let reply = move || {
            if let Some(main) = MainThreadMarker::new() {
                NSApplication::sharedApplication(main).replyToApplicationShouldTerminate(yes);
            }
        };
        if MainThreadMarker::new().is_some() {
            reply();
        } else {
            let _ = app.run_on_main_thread(reply);
        }
        true
    }
}
fn leave(app: &AppHandle) {
    state(app).set(LEAVING, folder(app).as_deref());
    #[cfg(target_os = "macos")]
    if asked_to_quit::answer(app, true) {
        return;
    }
    app.exit(0);
}
fn exit_requested(app: &AppHandle, code: Option<i32>, api: &ExitRequestApi) {
    let quitting = state(app);
    match on_exit(code, quitting.now(), cfg!(target_os = "macos")) {
        Exit::Pass => {
            quitting.set(LEAVING, folder(app).as_deref());
        }
        Exit::Stay => api.prevent_exit(),
        Exit::Ask => {
            api.prevent_exit();
            quit(app);
        }
    }
}
fn folder(app: &AppHandle) -> Option<tauri::State<'_, DataFolder>> {
    app.try_state::<DataFolder>()
}
fn state(app: &AppHandle) -> tauri::State<'_, Quitting> {
    app.state::<Quitting>()
}
pub fn quit_state(app: &AppHandle) -> u8 {
    app.try_state::<Quitting>().map_or(u8::MAX, |quitting| quitting.now())
}
pub fn leaving(app: &AppHandle) -> bool {
    app.try_state::<Quitting>().is_some_and(|quitting| decided(quitting.now()))
}
fn close_asked(app: &AppHandle, label: &str) {
    launch::told(&format!("window {label} asked to close"));
    let quitting = state(app);
    let documents = document_windows(app);
    let others = documents.iter().filter(|window| window.label() != label).count();
    let tray = orden_agents::shell::in_tray();
    let to = on_close(quitting.now(), cfg!(target_os = "macos"), tray, others);
    if documents.len() > others && to != quitting.now() {
        quitting.set(to, folder(app).as_deref());
    }
}
fn decided(now: u8) -> bool {
    matches!(now, ASKING | LEAVING | CLOSING)
}
fn on_close(now: u8, mac: bool, tray: bool, others: usize) -> u8 {
    if now == RUNNING && !mac && !tray && others == 0 {
        CLOSING
    } else {
        now
    }
}
#[derive(Debug, PartialEq, Eq)]
enum Exit {
    Pass,
    Stay,
    Ask,
}
fn on_exit(code: Option<i32>, now: u8, mac: bool) -> Exit {
    if code == Some(tauri::RESTART_EXIT_CODE) || now == LEAVING {
        return Exit::Pass;
    }
    match code {
        None if now == ASKING || now == CONFIRMING || !mac => Exit::Pass,
        None => Exit::Stay,
        Some(_) if mac => Exit::Ask,
        Some(_) => Exit::Pass,
    }
}
#[cfg(test)]
mod tests {
    use super::{
        helpers_stay, installer_may_start, on_close, on_exit, Exit, Installer, Quitting, ASKING,
        CLOSING, CONFIRMING, LEAVING, RUNNING,
    };
    use orden_base::one_app;
    use std::sync::Arc;
    use std::time::Duration;

    #[test]
    fn the_ready_lock_is_held_exactly_while_orden_is_not_quitting_and_the_folder_always() {
        let dir = tempfile::tempdir().expect("a folder");
        let one_app::Claim::Ours(folder) = one_app::claim(Some(dir.path()), false) else {
            panic!("a new folder held by another");
        };
        folder.ready().expect("ready");
        let free = |name: &str| {
            std::fs::OpenOptions::new()
                .read(true)
                .write(true)
                .open(dir.path().join(name))
                .expect("the lock file")
                .try_lock()
                .is_ok()
        };
        let quitting = Quitting::default();
        for to in [
            RUNNING, CONFIRMING, ASKING, RUNNING, CLOSING, RUNNING, CLOSING, LEAVING, CONFIRMING,
            ASKING, LEAVING,
        ] {
            quitting.set(to, Some(&folder));
            assert_eq!(
                free(one_app::READY),
                matches!(to, ASKING | LEAVING | CLOSING),
                "state {to}"
            );
            assert!(!free(one_app::FILE), "the folder is held in state {to}");
        }
    }
    #[test]
    fn only_the_last_window_closing_starts_the_installer() {
        assert!(!installer_may_start(true, RUNNING, 1));
        assert!(installer_may_start(true, RUNNING, 0));
        assert!(!installer_may_start(true, CONFIRMING, 2));
    }
    #[test]
    fn a_quit_or_a_restart_starts_the_installer_with_windows_open() {
        assert!(installer_may_start(true, ASKING, 2));
        assert!(installer_may_start(false, RUNNING, 2));
    }
    #[test]
    fn the_installer_is_started_once() {
        let installer = Installer::default();
        assert!(installer.take());
        assert!(!installer.take());
    }
    #[test]
    fn an_installer_that_did_not_start_may_be_tried_again() {
        let installer = Installer::default();
        assert!(installer.take());
        installer.release();
        assert!(installer.take());
    }
    #[test]
    fn of_two_windows_closing_together_the_second_is_the_last() {
        let installer = Installer::default();
        assert_eq!(installer.closing("a", ["b".to_owned()]), 1);
        assert_eq!(installer.closing("b", ["a".to_owned()]), 0);
    }
    #[test]
    fn a_window_gone_is_no_longer_closing() {
        let installer = Installer::default();
        installer.closing("a", []);
        installer.gone("a");
        assert_eq!(installer.closing("b", ["a".to_owned()]), 1);
    }
    #[test]
    fn a_window_gone_ends_the_wait_for_it() {
        let installer = Installer::default();
        installer.expect(["a".to_owned()]);
        installer.gone("a");
        assert!(installer.wait(Duration::from_secs(3600)).is_empty());
    }
    #[test]
    fn nothing_to_wait_for_is_not_waited_for() {
        let installer = Installer::default();
        assert!(installer.wait(Duration::from_secs(3600)).is_empty());
    }
    #[test]
    fn every_window_answering_ends_the_wait() {
        let installer = Arc::new(Installer::default());
        installer.expect(["a".to_owned(), "b".to_owned()]);
        installer.heard("a");
        let answering = installer.clone();
        let answer = std::thread::spawn(move || answering.heard("b"));
        assert!(installer.wait(Duration::from_secs(3600)).is_empty());
        answer.join().expect("the answer");
    }
    #[test]
    fn a_window_that_does_not_answer_is_given_up_on() {
        let installer = Installer::default();
        installer.expect(["a".to_owned(), "b".to_owned()]);
        installer.heard("b");
        assert_eq!(installer.wait(Duration::ZERO), vec!["a".to_owned()]);
    }
    #[test]
    fn a_window_not_waited_for_is_ignored() {
        let installer = Installer::default();
        installer.expect(["a".to_owned()]);
        installer.heard("z");
        assert_eq!(installer.wait(Duration::ZERO), vec!["a".to_owned()]);
    }
    #[test]
    fn closing_the_last_window_decides_the_quit_only_where_it_ends_the_app() {
        assert_eq!(on_close(RUNNING, false, false, 0), CLOSING);
        assert_eq!(on_close(RUNNING, false, false, 1), RUNNING);
        assert_eq!(on_close(RUNNING, false, true, 0), RUNNING);
        assert_eq!(on_close(RUNNING, true, false, 0), RUNNING);
        assert_eq!(on_close(ASKING, false, false, 0), ASKING);
        assert_eq!(on_close(CONFIRMING, false, false, 0), CONFIRMING);
    }
    #[test]
    fn a_mac_app_outlives_its_last_window() {
        assert_eq!(on_exit(None, RUNNING, true), Exit::Stay);
    }
    #[test]
    fn elsewhere_the_last_window_still_ends_the_app() {
        assert_eq!(on_exit(None, RUNNING, false), Exit::Pass);
        assert_eq!(on_exit(Some(0), RUNNING, false), Exit::Pass);
    }
    #[test]
    fn quitting_on_a_mac_asks_every_window_first() {
        assert_eq!(on_exit(Some(0), RUNNING, true), Exit::Ask);
        assert_eq!(on_exit(Some(0), ASKING, true), Exit::Ask);
    }
    #[test]
    fn the_exit_after_every_window_said_yes_goes_through() {
        assert_eq!(on_exit(None, ASKING, true), Exit::Pass);
        assert_eq!(on_exit(Some(0), LEAVING, true), Exit::Pass);
        assert_eq!(on_exit(None, LEAVING, true), Exit::Pass);
    }
    #[test]
    fn a_quit_being_confirmed_ends_with_its_last_window() {
        assert_eq!(on_exit(None, CONFIRMING, true), Exit::Pass);
        assert_eq!(on_exit(None, CONFIRMING, false), Exit::Pass);
        assert_eq!(on_exit(Some(0), CONFIRMING, true), Exit::Ask);
    }
    #[test]
    fn the_last_window_closing_takes_quick_add_with_it_where_no_tray_keeps_the_app() {
        assert!(!helpers_stay(false, RUNNING, 0, false));
        assert!(helpers_stay(false, RUNNING, 1, false));
        assert!(helpers_stay(false, RUNNING, 0, true));
        assert!(helpers_stay(true, RUNNING, 0, false));
        assert!(helpers_stay(false, LEAVING, 0, false));
    }
    #[test]
    fn a_restart_is_never_held() {
        assert_eq!(on_exit(Some(tauri::RESTART_EXIT_CODE), RUNNING, true), Exit::Pass);
    }
}
