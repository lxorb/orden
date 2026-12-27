use orden_base::Held as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::AppHandle;
use tauri::Manager as _;

use crate::crashes::freeze::Freeze;
use orden_base::logs::say;

const STALL: Duration = Duration::from_secs(1);
const HUNG: Duration = Duration::from_secs(5);
const LOOK: Duration = Duration::from_millis(500);
static DOING: Mutex<Vec<String>> = Mutex::new(Vec::new());
const PAGE: &str = "main";
static PAGE_UP: AtomicBool = AtomicBool::new(false);
pub struct Doing(());
pub fn doing(what: &str) -> Doing {
    DOING.held().push(what.to_owned());
    Doing(())
}
impl Drop for Doing {
    fn drop(&mut self) {
        DOING.held().pop();
    }
}
pub fn doing_now() -> Option<String> {
    let held = DOING.held();
    (!held.is_empty()).then(|| held.iter().rev().cloned().collect::<Vec<_>>().join(" < "))
}
pub fn each_doing_now(mut each: impl FnMut(&str)) {
    if let Some(held) = DOING.held_now() {
        for one in held.iter().rev() {
            each(one);
        }
    }
}
pub fn start(app: &AppHandle) {
    let app = app.clone();
    let watched = Watched::this_thread(&app);
    orden_base::lane::aside(move || loop {
        std::thread::sleep(LOOK);
        let answers = watch_once(&app, &watched);
        crate::crashes::tick(answers);
    });
}
fn watch_once(app: &AppHandle, watched: &Watched) -> bool {
    let asked = Instant::now();
    let how = match watched.answers(STALL) {
        Answer::Answered => return true,
        Answer::Gone => return false,
        Answer::Late(how) => how,
    };
    let doing = doing_now().unwrap_or_else(|| "nothing of Orden's own".to_owned());
    let what = match how {
        Late::Stuck => doing,
        Late::Nested => format!("{doing}, in a nested loop"),
        Late::Unknown => format!("{doing}, stuck or in a nested loop"),
        Late::Page => format!("{doing}, its page not answering"),
    };
    say(app, "warn", &format!("stall: the window has not answered for 1 s ({what})"));
    let mut freeze = None;
    while matches!(watched.answers(STALL), Answer::Late(_)) {
        let held = asked.elapsed();
        if held >= HUNG {
            freeze.get_or_insert_with(|| began(&what, held, how)).still(held);
        }
    }
    if let Some(freeze) = freeze {
        freeze.ended(asked.elapsed());
    }
    say(
        app,
        "warn",
        &format!("stall: the window answered after {} ({what})", seconds(asked.elapsed())),
    );
    false
}
fn began(what: &str, held: Duration, how: Late) -> Freeze {
    let mut freeze = crate::crashes::freeze::began(what, held);
    if how == Late::Page {
        if let Some(stack) = crate::crashes::page_stack(PAGE) {
            freeze.page_stack(stack);
        }
    }
    freeze
}
fn seconds(span: Duration) -> String {
    let tenths = span.as_millis() / 100;
    if tenths < 600 {
        format!("{}.{} s", tenths / 10, tenths % 10)
    } else {
        format!("{} s", tenths / 10)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Answer {
    Answered,
    Late(Late),
    Gone,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Late {
    #[cfg_attr(not(windows), allow(dead_code))]
    Stuck,
    Nested,
    Unknown,
    Page,
}
const NOT_LOOPED: Late = if cfg!(windows) { Late::Nested } else { Late::Unknown };
struct Watched {
    app: AppHandle,
    #[cfg(windows)]
    thread: u32,
}
impl Watched {
    #[cfg_attr(windows, allow(unsafe_code))]
    fn this_thread(app: &AppHandle) -> Self {
        Self {
            app: app.clone(),
            #[cfg(windows)]
            thread: unsafe { windows::Win32::System::Threading::GetCurrentThreadId() },
        }
    }
    fn answers(&self, within: Duration) -> Answer {
        let asked = Instant::now();
        #[cfg(windows)]
        match pumps(self.thread, within) {
            Answer::Answered => {}
            other => return other,
        }
        let answer = match self.looped(within.saturating_sub(asked.elapsed())) {
            Answer::Answered => self.paged(within.saturating_sub(asked.elapsed())),
            other => other,
        };
        #[cfg(windows)]
        if matches!(answer, Answer::Late(_)) && self.held_by_the_person() {
            return Answer::Answered;
        }
        answer
    }
    fn paged(&self, within: Duration) -> Answer {
        let Some(page) = self.app.get_webview(PAGE) else {
            return Answer::Answered;
        };
        let (told, heard) = std::sync::mpsc::channel();
        if page
            .eval_with_callback("0", move |_| {
                let _ = told.send(());
            })
            .is_err()
        {
            return Answer::Answered;
        }
        match heard.recv_timeout(within) {
            Ok(()) => {
                PAGE_UP.store(true, Ordering::Relaxed);
                Answer::Answered
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                late_page(PAGE_UP.load(Ordering::Relaxed), crate::crashes::page_shown(PAGE))
            }
            Err(_) => Answer::Answered,
        }
    }
    fn looped(&self, within: Duration) -> Answer {
        let (told, heard) = std::sync::mpsc::channel();
        if self
            .app
            .run_on_main_thread(move || {
                let _ = told.send(());
            })
            .is_err()
        {
            return Answer::Gone;
        }
        match heard.recv_timeout(within) {
            Ok(()) => Answer::Answered,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Answer::Late(NOT_LOOPED),
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => Answer::Gone,
        }
    }
    #[cfg(windows)]
    #[allow(unsafe_code)]
    fn held_by_the_person(&self) -> bool {
        use windows::Win32::UI::WindowsAndMessaging::{GetGUIThreadInfo, GUITHREADINFO};
        let mut info = GUITHREADINFO {
            cbSize: u32::try_from(std::mem::size_of::<GUITHREADINFO>()).unwrap_or(0),
            ..Default::default()
        };
        if unsafe { GetGUIThreadInfo(self.thread, &raw mut info) }.is_err() {
            return false;
        }
        held(info.flags.0, || menu_shown(self.thread))
    }
}
fn late_page(up: bool, shown: bool) -> Answer {
    if up && shown {
        Answer::Late(Late::Page)
    } else {
        Answer::Answered
    }
}
#[cfg_attr(not(windows), allow(dead_code))]
fn held(flags: u32, menu_shown: impl FnOnce() -> bool) -> bool {
    const MOVE_SIZE: u32 = 0x0000_0002;
    const MENUS: u32 = 0x0000_0004 | 0x0000_0008 | 0x0000_0010;
    flags & MOVE_SIZE != 0 || (flags & MENUS != 0 && menu_shown())
}
#[cfg(windows)]
#[allow(unsafe_code)]
fn menu_shown(thread: u32) -> bool {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumThreadWindows, GetClassNameW, IsWindowVisible,
    };

    unsafe extern "system" fn each(window: HWND, found: LPARAM) -> BOOL {
        let mut name = [0u16; 8];
        let length = unsafe { GetClassNameW(window, &mut name) };
        let said = name.get(..usize::try_from(length).unwrap_or(0)).unwrap_or_default();
        let menu = String::from_utf16_lossy(said) == "#32768";
        if menu && unsafe { IsWindowVisible(window) }.as_bool() {
            unsafe { *(found.0 as *mut bool) = true };
            return BOOL(0);
        }
        BOOL(1)
    }
    let mut found = false;
    unsafe {
        let _ = EnumThreadWindows(thread, Some(each), LPARAM(&raw mut found as isize));
    }
    found
}
#[cfg(windows)]
#[allow(unsafe_code)]
fn pumps(thread: u32, within: Duration) -> Answer {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumThreadWindows, IsWindow, SendMessageTimeoutW, SMTO_NORMAL, WM_NULL,
    };

    unsafe extern "system" fn first_window_of_thread(window: HWND, found: LPARAM) -> BOOL {
        unsafe { *(found.0 as *mut isize) = window.0 as isize };
        BOOL(0)
    }
    let mut found: isize = 0;
    unsafe {
        let _ = EnumThreadWindows(
            thread,
            Some(first_window_of_thread),
            LPARAM(&raw mut found as isize),
        );
    }
    if found == 0 {
        return Answer::Gone;
    }
    let window = HWND(found as *mut core::ffi::c_void);
    let mut result = 0usize;
    let wait = u32::try_from(within.as_millis()).unwrap_or(u32::MAX);
    let sent = unsafe {
        SendMessageTimeoutW(
            window,
            WM_NULL,
            WPARAM(0),
            LPARAM(0),
            SMTO_NORMAL,
            wait,
            Some(&raw mut result),
        )
    };
    if sent.0 != 0 {
        Answer::Answered
    } else if unsafe { IsWindow(window) }.as_bool() {
        Answer::Late(Late::Stuck)
    } else {
        Answer::Gone
    }
}
#[cfg(test)]
mod tests {
    use super::{held, late_page, seconds, Answer, Late};
    use std::time::Duration;

    #[test]
    fn a_hidden_page_slow_to_answer_is_throttled_not_stuck() {
        assert_eq!(late_page(true, true), Answer::Late(Late::Page));
        assert_eq!(late_page(true, false), Answer::Answered);
        assert_eq!(late_page(false, true), Answer::Answered);
    }

    #[test]
    fn a_hand_holds_the_thread_in_a_move_or_a_menu_it_can_see_but_not_in_a_menu_with_none_shown() {
        assert!(held(0x2, || false));
        assert!(held(0x4 | 0x10, || true));
        assert!(held(0x4 | 0x8, || true));
        assert!(!held(0x4, || false));
        assert!(!held(0x4 | 0x8, || false));
        assert!(!held(0x0, || true));
    }
    #[test]
    fn a_stall_is_said_in_tenths_below_a_minute() {
        assert_eq!(seconds(Duration::from_millis(1040)), "1.0 s");
        assert_eq!(seconds(Duration::from_millis(3460)), "3.4 s");
        assert_eq!(seconds(Duration::from_secs(41)), "41.0 s");
        assert_eq!(seconds(Duration::from_secs(75)), "75 s");
    }
    #[cfg(windows)]
    #[test]
    #[allow(unsafe_code)]
    fn a_thread_that_stops_pumping_is_late_and_answers_after() {
        use super::{pumps, Answer, Late};
        use std::sync::mpsc;
        use windows::core::w;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, MSG, PM_REMOVE,
            WINDOW_EX_STYLE, WS_OVERLAPPED,
        };

        let (told, heard) = mpsc::channel();
        let (stop, stopping) = mpsc::channel::<()>();
        let (go, going) = mpsc::channel::<()>();
        let worker = orden_base::lane::beside(move || {
            let window = unsafe {
                CreateWindowExW(
                    WINDOW_EX_STYLE(0),
                    w!("STATIC"),
                    w!(""),
                    WS_OVERLAPPED,
                    0,
                    0,
                    0,
                    0,
                    None,
                    None,
                    None,
                    None,
                )
            }
            .expect("a window");
            told.send(unsafe { windows::Win32::System::Threading::GetCurrentThreadId() })
                .expect("told");
            let pump = || {
                let mut message = MSG::default();
                while unsafe { PeekMessageW(&raw mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
                    unsafe {
                        DispatchMessageW(&raw const message);
                    }
                }
            };
            while stopping.try_recv().is_err() {
                pump();
                std::thread::sleep(Duration::from_millis(5));
            }
            going.recv().expect("go");
            for _ in 0..100 {
                pump();
                std::thread::sleep(Duration::from_millis(5));
            }
            let _ = unsafe { DestroyWindow(window) };
        });
        let thread = heard.recv().expect("the worker");
        assert_eq!(pumps(thread, Duration::from_millis(500)), Answer::Answered);
        stop.send(()).expect("stop");
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(pumps(thread, Duration::from_millis(300)), Answer::Late(Late::Stuck));
        go.send(()).expect("go");
        assert_eq!(pumps(thread, Duration::from_secs(2)), Answer::Answered);
        worker.join();
    }
}
