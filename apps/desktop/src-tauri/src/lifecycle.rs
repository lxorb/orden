use orden_base::watched::Watched;
use orden_base::wire::Wire;
use std::time::Duration;
use tauri::{AppHandle, ExitRequestApi, Manager, RunEvent, WindowEvent};

use crate::launch;
use orden_base::labels::document_windows;
use orden_web::web_cookies::{end, kept};
use stage::{Quit, Stage, Then};

mod stage;

const CLOSE: Wire<()> = Wire::new("orden://close");
const QUIT: Wire<()> = Wire::new("orden://quit");
const UPDATE_SETTLE: Wire<()> = Wire::new("orden://update-settle");
const SETTLE_WAIT: Duration = Duration::from_secs(10);
const QUIT_WITHIN: Duration = Duration::from_secs(10);
const INSTALL_WITHIN: Duration = Duration::from_secs(600);
const LOG_WITHIN: Duration = Duration::from_secs(1);
type Quitting = Watched<Quit>;
pub fn managed(builder: tauri::Builder<orden_base::Engine>) -> tauri::Builder<orden_base::Engine> {
    builder.manage(Quitting::default())
}
pub fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            let argv = std::iter::once(String::new()).chain(urls.iter().map(ToString::to_string));
            for start in crate::handover::one_by_one(&argv.collect::<Vec<_>>(), "") {
                launch::started(app, start);
            }
        }
        RunEvent::Ready => {
            #[cfg(target_os = "macos")]
            asked_to_quit::listen(app);
            #[cfg(unix)]
            asked_to_end(app);
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => launch::shown(app),
        RunEvent::ExitRequested { code, api, .. } => exit_requested(app, code, &api),
        RunEvent::Exit => {
            orden_crashes::crashes::ended_well();
            orden_pty::terminal::end_all(app);
            orden_ai::ai_cli::end_all(app);
            orden_opencode::stop_all();
            orden_mcp_client::stop_all();
            orden_agents::stop::quitting();
            orden_reminders::notices::clear_all(app);
            start_again(app);
        }
        RunEvent::WindowEvent { label, event: WindowEvent::DragDrop(said), .. } => {
            if let tauri::DragDropEvent::Drop { paths, .. } = &said {
                orden_documents::dropped_paths::dropped(app, paths);
            }
            orden_web::page_carry::from_the_system(app, &label, &said);
        }
        RunEvent::WindowEvent { label, event: WindowEvent::Focused(true), .. } => {
            orden_web::keyboard::window_came_back(app, &label);
        }
        #[cfg(target_os = "macos")]
        RunEvent::WindowEvent { label, event: WindowEvent::Focused(false), .. } => {
            orden_web::keyboard::window_left(&label);
        }
        RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { api, .. }, .. } => {
            api.prevent_close();
            let guarded = app.state::<launch::Pending>().is_guarded(&label);
            if guarded && app.get_webview(&label).is_some() {
                let _ = CLOSE.tell(app, &label, &());
            } else if let Some(window) = app.get_window(&label) {
                end(&window);
            }
        }
        RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } => {
            launch::page_gone(app, &label);
            orden_reminders::notices::window_gone(app);
            orden_web::keyboard::window_gone(&label);
            crate::own_page::over(&label);
            app.state::<orden_agents::endpoint::Waiting>().forget(&label);
            change(app, |quit| quit.gone(&label));
            orden_crashes::crashes::window_gone(&label);
            orden_pty::terminal::window_gone(
                app,
                &label,
                !leaving(app) && !document_windows(app).is_empty(),
            );
            orden_explorer::explorer::watch::window_gone(app, &label);
            orden_ai::ai_cli::page_gone(app, &label);
            orden_agents::questions::page_gone(app, &label);
            let now = state(app).seen().stage;
            let documents = document_windows(app).len();
            if matches!(now, Stage::Asking(_)) && documents == 0 {
                leave(app);
            }
            let tray = orden_agents::shell::in_tray();
            if helpers_stay(cfg!(target_os = "macos"), now, documents, tray) {
                launch::deliver(app);
                crate::uris::deliver(app);
            } else {
                let_helpers_go(app);
                if app.windows().is_empty() {
                    leave(app);
                }
            }
        }
        _ => {}
    }
}
fn helpers_stay(mac: bool, now: Stage, documents: usize, tray: bool) -> bool {
    mac || tray || documents > 0 || now != Stage::Running
}
fn let_helpers_go(app: &AppHandle) {
    for (label, window) in app.windows() {
        if orden_base::labels::kept_for_the_documents(&label) {
            end(&window);
        }
    }
}
struct Turn(AppHandle);
impl Turn {
    fn taken(webview: &tauri::Webview, closing: bool) -> Option<Self> {
        let (app, label) = (webview.app_handle(), webview.label());
        let mut others = guarded(app);
        others.retain(|other| other != label);
        change(app, |quit| quit.may_install(closing.then_some(label), &others, cfg!(windows)))
            .then(|| Self(app.clone()))
    }
}
impl Drop for Turn {
    fn drop(&mut self) {
        change(&self.0, |quit| quit.installing = false);
    }
}
#[tauri::command]
pub async fn update_install(webview: tauri::Webview, channel: String, closing: bool) -> bool {
    let Some(update) = orden_system::updates::fetched(&channel) else {
        return false;
    };
    orden_base::lane::off_the_runtime(move || {
        let Some(turn) = Turn::taken(&webview, closing) else {
            return false;
        };
        let done = update.install();
        if let Err(error) = &done {
            orden_base::logs::say(&turn.0, "error", &format!("update: {error}"));
        }
        if closing {
            settle(&turn.0, &[webview.label().to_owned()]);
        }
        done.is_ok()
    })
    .await
}
#[tauri::command]
pub fn window_end(window: tauri::Window) {
    end(&window);
}
#[tauri::command]
pub fn update_settled(webview: tauri::Webview) {
    change(webview.app_handle(), |quit| quit.unsettled.remove(webview.label()));
}
pub fn before_installer(app: &AppHandle) {
    orden_placement::placement::note_every_window(app);
    if !settle(app, &guarded(app)) {
        orden_base::trace::mark("update: installer starting with a window not settled");
    }
    let (held, written) = std::sync::mpsc::channel::<()>();
    let pages = document_windows(app).iter().flat_map(tauri::Window::webviews).collect();
    kept(pages, move || drop(held));
    let _ = written.recv_timeout(SETTLE_WAIT);
    orden_crashes::crashes::written();
}
fn settle(app: &AppHandle, windows: &[String]) -> bool {
    change(app, |quit| quit.unsettled = windows.iter().cloned().collect());
    for label in windows {
        let _ = UPDATE_SETTLE.tell(app, label, &());
    }
    state(app).until(SETTLE_WAIT, |quit| quit.unsettled.is_empty())
}
fn guarded(app: &AppHandle) -> Vec<String> {
    let pending = app.try_state::<launch::Pending>();
    document_windows(app)
        .into_iter()
        .map(|window| window.label().to_owned())
        .filter(|label| pending.as_ref().is_some_and(|pending| pending.is_guarded(label)))
        .collect()
}
pub fn quit(app: &AppHandle) {
    quit_and(app, Then::Install);
}
#[tauri::command]
pub fn restart(app: AppHandle) {
    #[cfg(target_os = "macos")]
    front_to_the_next();
    quit_and(&app, Then::Again);
}
fn quit_and(app: &AppHandle, then: Then) {
    if turn(app, |stage| stage.asked(then)) != Stage::Running {
        return;
    }
    orden_placement::placement::note_every_window(app);
    let windows = document_windows(app);
    if windows.is_empty() {
        leave(app);
        return;
    }
    let pending = app.try_state::<launch::Pending>();
    for window in windows {
        let label = window.label().to_owned();
        let guarded = pending.as_ref().is_some_and(|pending| pending.is_guarded(&label));
        if guarded {
            let _ = QUIT.tell(app, &label, &());
            kept(window.webviews(), || ());
        } else {
            end(&window);
        }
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
    use tauri::AppHandle;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    const CANCEL: usize = 0;
    const NOW: usize = 1;
    const LATER: usize = 2;
    const HOLD: f64 = 1.0;
    const QUIT_HOLD: orden_base::wire::Wire<()> = orden_base::wire::Wire::new("orden://quit-hold");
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
        if super::state(app).seen().stage.has_left() {
            return NOW;
        }
        if let_go_early() {
            hold_to_quit(app);
            return CANCEL;
        }
        super::quit(app);
        if super::state(app).seen().stage.has_left() {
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
        if let Some(window) =
            orden_base::labels::document_windows(app).into_iter().find(orden_base::labels::in_front)
        {
            let _ = QUIT_HOLD.tell(app, window.label(), &());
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
#[cfg(unix)]
fn asked_to_end(app: &AppHandle) {
    let app = app.clone();
    let _heard = orden_crashes::crashes::asked_to_end(move || quit_as_the_system_asks(&app));
}
pub fn quit_as_the_system_asks(app: &AppHandle) {
    orden_base::logs::say(app, "info", "lifecycle: asked to end by the system, quitting");
    quit_and(app, Then::End);
}
fn change<R>(app: &AppHandle, change: impl FnOnce(&mut Quit) -> R) -> R {
    let done = state(app).change(change);
    marked(app);
    done
}
fn marked(app: &AppHandle) {
    let app = app.clone();
    orden_crashes::crashes::may_end_unasked(move || state(&app).seen().may_end_unasked());
}
fn turn(app: &AppHandle, next: impl FnOnce(Stage) -> Stage) -> Stage {
    let was = state(app).change(|quit| {
        let next = next(quit.stage);
        std::mem::replace(&mut quit.stage, next)
    });
    if was == Stage::Running {
        let last = app.clone();
        orden_crashes::crashes::end_within(QUIT_WITHIN, move || last_words(&last));
        app.state::<orden_base::one_app::DataFolder>().says(orden_base::one_app::ENDING);
    }
    marked(app);
    was
}
fn start_again(app: &AppHandle) {
    if state(app).change(Quit::takes_the_start) {
        launch::again(app);
    }
}
fn last_words(app: &AppHandle) {
    let was = state(app).change(Quit::cut);
    state(app).until(INSTALL_WITHIN, |quit| !quit.installing);
    let left = if was.has_left() {
        "for the engine to end"
    } else {
        "for a window to close, and what it had not written yet is lost"
    };
    let within = QUIT_WITHIN.as_secs();
    let said =
        format!("lifecycle: the quit did not end within {within} s, so Orden ended waiting {left}");
    orden_base::logs::say_and_wait(app, "error", &said, LOG_WITHIN);
    start_again(app);
}
fn leave(app: &AppHandle) {
    turn(app, Stage::left);
    #[cfg(target_os = "macos")]
    if asked_to_quit::answer(app, true) {
        return;
    }
    app.exit(0);
}
fn exit_requested(app: &AppHandle, code: Option<i32>, api: &ExitRequestApi) {
    let now = state(app).seen().stage;
    match on_exit(code, now, cfg!(target_os = "macos")) {
        Exit::Pass => {
            turn(app, Stage::left);
        }
        Exit::Stay => api.prevent_exit(),
        Exit::Ask => {
            api.prevent_exit();
            quit(app);
        }
    }
}
fn state(app: &AppHandle) -> tauri::State<'_, Quitting> {
    app.state::<Quitting>()
}
pub fn leaving(app: &AppHandle) -> bool {
    app.try_state::<Quitting>().is_some_and(|quitting| quitting.seen().stage != Stage::Running)
}
#[derive(Debug, PartialEq, Eq)]
enum Exit {
    Pass,
    Stay,
    Ask,
}
fn on_exit(code: Option<i32>, now: Stage, mac: bool) -> Exit {
    match (now, code) {
        (Stage::Running, None) if mac => Exit::Stay,
        (Stage::Running | Stage::Asking(_), Some(_)) if mac => Exit::Ask,
        _ => Exit::Pass,
    }
}
#[cfg(test)]
mod tests {
    use super::{helpers_stay, on_exit, Exit, Stage::Running, Then};

    const ASKING: super::Stage = super::Stage::Asking(Then::Install);
    const LEAVING: super::Stage = super::Stage::Leaving(Then::Install);

    #[test]
    fn a_mac_app_outlives_its_last_window() {
        assert_eq!(on_exit(None, Running, true), Exit::Stay);
    }
    #[test]
    fn elsewhere_the_last_window_still_ends_the_app() {
        assert_eq!(on_exit(None, Running, false), Exit::Pass);
        assert_eq!(on_exit(Some(0), Running, false), Exit::Pass);
    }
    #[test]
    fn quitting_on_a_mac_asks_every_window_first() {
        assert_eq!(on_exit(Some(0), Running, true), Exit::Ask);
        assert_eq!(on_exit(Some(0), ASKING, true), Exit::Ask);
    }
    #[test]
    fn the_exit_after_every_window_said_yes_goes_through() {
        assert_eq!(on_exit(None, ASKING, true), Exit::Pass);
        assert_eq!(on_exit(Some(0), LEAVING, true), Exit::Pass);
        assert_eq!(on_exit(None, LEAVING, true), Exit::Pass);
    }
    #[test]
    fn the_last_window_closing_takes_quick_add_with_it_where_no_tray_keeps_the_app() {
        assert!(!helpers_stay(false, Running, 0, false));
        assert!(helpers_stay(false, Running, 1, false));
        assert!(helpers_stay(false, Running, 0, true));
        assert!(helpers_stay(true, Running, 0, false));
        assert!(helpers_stay(false, LEAVING, 0, false));
    }
}
