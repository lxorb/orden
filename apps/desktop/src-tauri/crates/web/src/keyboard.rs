use orden_base::wire::Wire;
use orden_base::Held as _;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::Sender;
use std::sync::{Mutex, OnceLock};

use tauri::{AppHandle, Manager as _, Webview};

use crate::web_tabs::{is_page, label_of, opened_for, tab_of};

const CHOSEN: Wire<Chosen> = Wire::new("orden://web-chosen");
#[derive(Debug, serde::Serialize)]
struct Chosen {
    tab: String,
    press: u64,
}
#[derive(Debug, Default)]
struct Keyboard {
    wants: Option<String>,
    shown: BTreeSet<String>,
    layers: usize,
    lent: bool,
    over: Option<String>,
    said: u64,
    press: u64,
}
impl Keyboard {
    fn hear(&mut self, wants: Option<String>, layers: usize, said: u64, press: Option<u64>) {
        if said > self.said && press.is_none_or(|heard| heard >= self.press) {
            (self.wants, self.layers, self.lent, self.said) = (wants, layers, false, said);
        }
    }
    fn pressed(&mut self, page: &str, tab: Option<String>) -> Option<Chosen> {
        self.over.take_if(|over| over != page);
        self.lent = false;
        let tab = tab?;
        (self.wants, self.layers, self.press) = (Some(tab.clone()), 0, self.press + 1);
        Some(Chosen { tab, press: self.press })
    }
    fn home<'a>(&'a self, window: &'a str) -> &'a str {
        if let Some(over) = &self.over {
            return over;
        }
        let wants = self.wants.as_deref().filter(|_| self.layers == 0 && !self.lent);
        self.shown
            .iter()
            .find(|page| wants.is_some() && opened_for(page) == wants)
            .map_or(window, String::as_str)
    }
}
static KEYBOARDS: Mutex<BTreeMap<String, Keyboard>> = Mutex::new(BTreeMap::new());
fn keyboard<T>(window: &str, look: impl FnOnce(&mut Keyboard) -> T) -> T {
    look(KEYBOARDS.held().entry(window.to_string()).or_default())
}
static UNSETTLED: OnceLock<Sender<(AppHandle, String)>> = OnceLock::new();
pub fn settle(app: &AppHandle, window: &str) {
    let queue = |(app, window): (AppHandle, String)| {
        let telling = app.clone();
        let _ = app.run_on_main_thread(move || {
            native::meet(&telling, &window, &window);
            settle_now(&telling, &window);
        });
    };
    let unsettled = UNSETTLED.get_or_init(|| orden_base::lane::lane(queue));
    let _ = unsettled.send((app.clone(), window.to_string()));
}
fn pressed_view(window: &str) -> Option<String> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let mut views =
        keyboard(window, |one| one.over.iter().chain(&one.shown).cloned().collect::<Vec<_>>());
    views.push(window.to_string());
    let pressing = native::pressing() && native::in_front(window);
    views.into_iter().find(|view| pressing && native::under_pointer(view))
}
fn settle_now(app: &AppHandle, window: &str) {
    let holding = native::holding(window);
    let pressed = holding.is_none().then(|| pressed_view(window)).flatten();
    let home = keyboard(window, |one| {
        one.lent |= pressed.as_deref() == Some(window);
        one.home(window).to_string()
    });
    let due = pressed.unwrap_or(home);
    if holding.as_ref() != Some(&due)
        && native::in_front(window)
        && (due == window || !native::pressing() || native::under_pointer(&due))
    {
        native::take(app, &due);
    }
}
fn told_of(app: &AppHandle, window: &str, label: &str) {
    let pressing = cfg!(target_os = "macos") && native::pressing();
    if label != window && pressing && native::under_pointer(label) {
        page_pressed(app, window, label);
        return;
    }
    if label == window && pressed_view(window).as_deref() == Some(window) {
        keyboard(window, |one| one.lent = true);
    }
    settle(app, window);
}
pub fn page_pressed(app: &AppHandle, window: &str, page: &str) {
    let chosen = keyboard(window, |one| one.pressed(page, tab_of(page)));
    settle(app, window);
    if let Some(chosen) = chosen {
        let _ = CHOSEN.tell(app, window, &chosen);
    }
}
pub fn page_said_pressed(app: &AppHandle, window: &str, tab: &str, pointer: &str) {
    if pointer != "touch" && native::hears_presses() {
        return;
    }
    if let Some(page) = label_of(tab) {
        page_pressed(app, window, &page);
    }
}
pub fn placed(app: &AppHandle, view: &Webview, visible: bool) {
    let (window, page) = (view.window().label().to_string(), view.label());
    let changed = keyboard(&window, |one| {
        if visible {
            one.shown.insert(page.to_string())
        } else {
            one.shown.remove(page)
        }
    });
    if changed {
        settle(app, &window);
    }
}
pub fn closed(page: &str) {
    for keyboard in KEYBOARDS.held().values_mut() {
        keyboard.shown.remove(page);
        keyboard.over.take_if(|one| one == page);
    }
    native::let_go_of(page);
}
pub fn over(app: &AppHandle, window: &str, popup: &str) {
    keyboard(window, |one| one.over = Some(popup.to_string()));
    native::meet(app, popup, window);
    settle(app, window);
}
#[cfg(not(target_os = "macos"))]
fn view_pressed(app: &AppHandle, window: &str, view: &str) {
    if view == window {
        keyboard(window, |one| one.lent = true);
        settle(app, window);
    } else {
        page_pressed(app, window, view);
    }
}
pub fn window_came_back(app: &AppHandle, window: &str) {
    if !cfg!(target_os = "linux") {
        keyboard(window, |one| one.lent &= native::pressing());
    }
    settle(app, window);
}
pub fn window_gone(window: &str) {
    KEYBOARDS.held().remove(window);
    native::let_go_of(window);
}
const LENT: Wire<()> = Wire::new("orden://keyboard-lent");
pub fn lend(app: &AppHandle, window: &str) {
    keyboard(window, |one| (one.lent, one.over) = (true, None));
    settle(app, window);
    let _ = LENT.tell(app, window, &());
}
const INTO_SCRIPT: &str = include_str!("keyboard_into.js");
const LEFT: Wire<Left> = Wire::new("orden://keyboard-left-page");
static APP: OnceLock<AppHandle> = OnceLock::new();
#[derive(Clone, Debug, serde::Serialize)]
struct Left {
    tab: String,
    next: bool,
}
fn page_of(label: &str) -> Option<(AppHandle, String)> {
    let app = APP.get()?;
    let window = app.get_webview(label)?.window().label().to_string();
    (label != window).then(|| (app.clone(), window))
}
pub fn took(label: &str) {
    if cfg!(target_os = "linux") {
        return;
    }
    let Some(app) = APP.get() else {
        return;
    };
    let Some(window) = app.get_webview(label).map(|view| view.window().label().to_string()) else {
        return;
    };
    if label == window || is_page(label) {
        told_of(app, &window, label);
    }
}
pub fn pressed(label: &str, press: crate::web_keys::Press, unused: bool) -> bool {
    let Some((app, window)) = page_of(label) else {
        return false;
    };
    let Some(said) = crate::web_keys::app_key(&window, press, unused) else {
        return false;
    };
    let telling = app.clone();
    let _ = app.run_on_main_thread(move || {
        if !said.keeps_page() {
            lend(&telling, &window);
        }
        let _ = crate::web_keys::PRESSED.tell(&telling, &window, &said);
    });
    true
}
pub fn left(label: &str, next: bool) {
    let Some((app, window)) = page_of(label) else {
        return;
    };
    let (telling, tab) = (app.clone(), tab_of(label));
    let _ = app.run_on_main_thread(move || {
        lend(&telling, &window);
        if let Some(tab) = tab {
            let _ = LEFT.tell(&telling, &window, &Left { tab, next });
        }
    });
}
#[tauri::command]
pub fn keyboard_into(webview: Webview, tab: String, last: bool) -> bool {
    let window = webview.window().label().to_string();
    let Ok(page) = crate::web_tabs::found(webview.app_handle(), &tab) else {
        return false;
    };
    page.window().label() == window
        && page.eval(format!("globalThis.ordenIntoLast = {last};\n{INTO_SCRIPT}")).is_ok()
}
fn own_window(webview: &Webview) -> Option<String> {
    let window = webview.window().label().to_string();
    (webview.label() == window).then_some(window)
}
#[tauri::command]
pub fn keyboard_wants(
    webview: Webview,
    tab: Option<String>,
    layers: usize,
    said: u64,
    press: Option<u64>,
) {
    let _ = APP.set(webview.app_handle().clone());
    if let Some(window) = own_window(&webview) {
        keyboard(&window, |one| one.hear(tab, layers, said, press));
        settle(webview.app_handle(), &window);
    }
}
mod native {
    use orden_base::Held as _;
    use std::sync::Mutex;

    use tauri::webview::PlatformWebview;
    use tauri::{AppHandle, Manager};

    static PAGES: Mutex<Vec<(String, String, u64)>> = Mutex::new(Vec::new());
    pub fn page(app: &AppHandle, platform: &PlatformWebview, label: &str, window: &str) {
        let _ = super::APP.set(app.clone());
        #[cfg(windows)]
        system::hear();
        let Some(native) = crate::host::page_id(platform) else {
            return;
        };
        let mut pages = PAGES.held();
        pages.retain(|(one, _, _)| one != label);
        pages.push((label.to_string(), window.to_string(), native.0));
    }
    pub fn meet(app: &AppHandle, label: &str, window: &str) {
        if PAGES.held().iter().any(|(one, _, _)| one == label) {
            return;
        }
        let Some(own) = app.get_webview(label) else {
            return;
        };
        let (app, label, window) = (app.clone(), label.to_string(), window.to_string());
        let _ = own.with_webview(move |platform| {
            crate::web_keys::follow(&platform, &app);
            page(&app, &platform, &label, &window);
        });
    }
    fn seen(label: &str, look: impl FnOnce(u64) -> bool) -> bool {
        let found = PAGES.held().iter().find(|(one, _, _)| one == label).map(|(_, _, one)| *one);
        found.is_some_and(look)
    }
    pub fn in_front(window: &str) -> bool {
        seen(window, system::in_front)
    }
    pub fn under_pointer(page: &str) -> bool {
        seen(page, system::under_pointer)
    }
    #[cfg(target_os = "linux")]
    mod system {
        pub use crate::web_keys::{button_down as pressing, hears_raw as hears_presses};
        pub fn holder(pages: &[u64]) -> Option<u64> {
            let pages: Vec<u32> = pages.iter().filter_map(|one| u32::try_from(*one).ok()).collect();
            crate::web_keys::focus_in(&pages).map(u64::from)
        }
        pub fn in_front(own: u64) -> bool {
            u32::try_from(own).is_ok_and(crate::web_keys::in_front)
        }
        pub fn under_pointer(page: u64) -> bool {
            u32::try_from(page).is_ok_and(crate::web_keys::under_pointer)
        }
    }
    #[cfg(target_os = "macos")]
    mod system {
        use objc2::rc::Retained;
        use objc2::MainThreadMarker;
        use objc2_app_kit::{NSApplication, NSEvent, NSView};

        fn in_the_key_window(page: u64) -> Option<Retained<NSView>> {
            let key = NSApplication::sharedApplication(MainThreadMarker::new()?).keyWindow()?;
            let mut views = vec![key.contentView()?];
            while let Some(one) = views.pop() {
                if u64::try_from(Retained::as_ptr(&one).addr()) == Ok(page) {
                    return Some(one);
                }
                views.extend(one.subviews().to_vec());
            }
            None
        }
        pub fn hears_presses() -> bool {
            false
        }
        pub fn pressing() -> bool {
            NSEvent::pressedMouseButtons() != 0
        }
        pub fn holder(pages: &[u64]) -> Option<u64> {
            let key = NSApplication::sharedApplication(MainThreadMarker::new()?).keyWindow()?;
            let typed_in = key.firstResponder()?.downcast::<NSView>().ok()?;
            pages.iter().copied().find(|page| {
                in_the_key_window(*page).is_some_and(|page| typed_in.isDescendantOf(&page))
            })
        }
        pub fn in_front(own: u64) -> bool {
            in_the_key_window(own).is_some()
        }
        pub fn under_pointer(page: u64) -> bool {
            in_the_key_window(page).is_some_and(|page| {
                page.window().is_some_and(|window| {
                    let at = page
                        .convertPoint_fromView(window.mouseLocationOutsideOfEventStream(), None);
                    page.mouse_inRect(at, page.bounds())
                })
            })
        }
    }
    pub fn let_go_of(label: &str) {
        PAGES.held().retain(|(one, _, _)| one != label);
    }
    pub use system::{hears_presses, pressing};
    #[cfg(windows)]
    #[allow(
        unsafe_code,
        reason = "Win32 reads the pointer and the keyboard's window, and a hook hears each message as the window's thread takes it"
    )]
    mod system {
        use orden_base::Held as _;
        use std::sync::OnceLock;

        use windows::Win32::Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
        use windows::Win32::System::Threading::GetCurrentThreadId;
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
        };
        use windows::Win32::UI::WindowsAndMessaging::{
            CallNextHookEx, GetAncestor, GetCursorPos, GetForegroundWindow, GetGUIThreadInfo,
            GetWindowRect, IsChild, SetWindowsHookExW, GA_ROOT, GUITHREADINFO, HC_ACTION, HHOOK,
            MSG, PM_REMOVE, WH_GETMESSAGE, WM_LBUTTONDBLCLK, WM_LBUTTONDOWN, WM_MBUTTONDBLCLK,
            WM_MBUTTONDOWN, WM_POINTERDOWN, WM_RBUTTONDBLCLK, WM_RBUTTONDOWN, WM_XBUTTONDBLCLK,
            WM_XBUTTONDOWN,
        };

        const PRESSES: [u32; 9] = [
            WM_LBUTTONDOWN,
            WM_LBUTTONDBLCLK,
            WM_RBUTTONDOWN,
            WM_RBUTTONDBLCLK,
            WM_MBUTTONDOWN,
            WM_MBUTTONDBLCLK,
            WM_XBUTTONDOWN,
            WM_XBUTTONDBLCLK,
            WM_POINTERDOWN,
        ];
        static HEARD: OnceLock<bool> = OnceLock::new();
        pub fn hear() {
            HEARD.get_or_init(|| {
                let (none, thread) = (HINSTANCE::default(), unsafe { GetCurrentThreadId() });
                unsafe { SetWindowsHookExW(WH_GETMESSAGE, Some(taken), none, thread) }.is_ok()
            });
        }
        pub fn hears_presses() -> bool {
            HEARD.get() == Some(&true)
        }
        unsafe extern "system" fn taken(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
            if u32::try_from(code) == Ok(HC_ACTION) && usize::try_from(PM_REMOVE.0) == Ok(wparam.0)
            {
                if let Some(message) = unsafe { (lparam.0 as *const MSG).as_ref() } {
                    if PRESSES.contains(&message.message) {
                        pressed(message.hwnd);
                    }
                }
            }
            unsafe { CallNextHookEx(HHOOK::default(), code, wparam, lparam) }
        }
        fn pressed(at: HWND) {
            let found = super::PAGES
                .held()
                .iter()
                .find(|(_, _, page)| holds(*page, at))
                .map(|(label, window, _)| (label.clone(), window.clone()));
            if let (Some(app), Some((view, window))) = (super::super::APP.get(), found) {
                super::super::view_pressed(app, &window, &view);
            }
        }
        fn view(page: u64) -> Option<HWND> {
            usize::try_from(page).ok().map(|at| HWND(at as *mut _))
        }
        fn holds(page: u64, at: HWND) -> bool {
            view(page).is_some_and(|page| page == at || unsafe { IsChild(page, at) }.as_bool())
        }
        pub fn in_front(own: u64) -> bool {
            view(own)
                .is_some_and(|own| unsafe { GetAncestor(own, GA_ROOT) == GetForegroundWindow() })
        }
        pub fn under_pointer(page: u64) -> bool {
            let within = || {
                let (page, mut at, mut on) = (view(page)?, POINT::default(), RECT::default());
                unsafe { GetCursorPos(&raw mut at) }.ok()?;
                unsafe { GetWindowRect(page, &raw mut on) }.ok()?;
                Some((on.left..on.right).contains(&at.x) && (on.top..on.bottom).contains(&at.y))
            };
            within().unwrap_or(false)
        }
        pub fn pressing() -> bool {
            let down = |button: i32| unsafe { GetKeyState(button) } < 0;
            [VK_LBUTTON, VK_MBUTTON, VK_RBUTTON].iter().any(|one| down(i32::from(one.0)))
        }
        pub fn holder(pages: &[u64]) -> Option<u64> {
            let mut said = GUITHREADINFO {
                cbSize: u32::try_from(size_of::<GUITHREADINFO>()).ok()?,
                ..Default::default()
            };
            unsafe { GetGUIThreadInfo(0, &raw mut said) }.ok()?;
            pages.iter().copied().find(|page| holds(*page, said.hwndFocus))
        }
    }
    #[cfg(target_os = "linux")]
    pub fn x11_moved(app: &AppHandle, x11: u32, here: bool) {
        let found = PAGES
            .held()
            .iter()
            .find(|(_, _, one)| *one == u64::from(x11))
            .map(|(_, window, _)| window.clone());
        let Some(window) = found else {
            return;
        };
        if here {
            super::settle(app, &window);
        } else if !in_front(&window) {
            super::keyboard(&window, |one| one.lent = false);
        } else if holding(&window).is_none() {
            super::settle_now(app, &window);
        }
    }
    #[cfg(target_os = "linux")]
    pub fn x11_pressed(app: &AppHandle, under: &[u32]) {
        let at = |x11: u64| under.iter().position(|one| u64::from(*one) == x11);
        let found = PAGES
            .held()
            .iter()
            .filter_map(|(label, window, x11)| Some((at(*x11)?, label.clone(), window.clone())))
            .max();
        let Some((_, label, window)) = found else {
            return;
        };
        super::view_pressed(app, &window, &label);
        super::settle_now(app, &window);
    }
    pub fn holding(window: &str) -> Option<String> {
        let pages = PAGES.held();
        let ours = || pages.iter().filter(|(_, holder, _)| holder == window);
        let found = system::holder(&ours().map(|(_, _, page)| *page).collect::<Vec<_>>())?;
        ours().find(|(_, _, page)| *page == found).map(|(label, _, _)| label.clone())
    }
    pub fn hand_over(label: &str) -> bool {
        seen(label, |one| u32::try_from(one).map(crate::web_keys::focus_to).is_ok())
    }
    pub fn take(app: &AppHandle, label: &str) -> bool {
        let took = orden_placement::placement::away().is_none()
            && app.get_webview(label).is_some_and(|page| page.set_focus().is_ok());
        if took {
            hand_over(label);
        }
        took
    }
}
pub use native::page;
#[cfg(target_os = "linux")]
pub use native::{x11_moved, x11_pressed};

#[cfg(test)]
mod tests {
    use super::Keyboard;

    const A: &str = "web-a/global";
    const B: &str = "web-b/global";

    #[test]
    fn the_keyboard_goes_to_the_page_wanted_and_to_the_app_where_none_is_or_can_be() {
        let mut one = Keyboard::default();
        assert_eq!(one.home("main"), "main");
        one.shown.insert(B.into());
        assert_eq!(one.home("main"), "main");
        one.hear(Some("a".into()), 0, 2, None);
        one.hear(None, 0, 1, None);
        assert_eq!(one.home("main"), "main");
        one.shown.insert(A.into());
        assert_eq!(one.home("main"), A);
        one.layers = 1;
        assert_eq!(one.home("main"), "main");
        (one.layers, one.lent) = (0, true);
        assert_eq!(one.home("main"), "main");
        (one.lent, one.wants) = (false, Some("b".into()));
        assert_eq!(one.home("main"), B);
        one.over = Some(A.into());
        assert_eq!(one.home("main"), A);
        (one.over, one.wants) = (None, None);
        assert_eq!(one.home("main"), "main");
    }
    #[test]
    fn a_page_pressed_has_the_keyboard_until_the_app_answers_that_press() {
        let mut one = Keyboard::default();
        one.shown.extend([A.into(), B.into()]);
        one.hear(Some("a".into()), 0, 1, None);
        for (wants, layers) in [(None, 0), (Some("a"), 0), (Some("a"), 1)] {
            one.hear(wants.map(Into::into), layers, one.said + 1, Some(one.press));
            let heard = one.press;
            let press = one.pressed(B, Some("b".into())).map(|chosen| chosen.press);
            assert_eq!(one.home("main"), B);
            one.hear(wants.map(Into::into), 1, one.said + 1, Some(heard));
            assert_eq!(one.home("main"), B);
            one.hear(Some("a".into()), 0, one.said + 1, press);
            assert_eq!(one.home("main"), A);
        }
    }
    #[test]
    fn a_press_the_app_is_not_told_of_leaves_its_word_heard() {
        let mut one = Keyboard::default();
        one.shown.extend([A.into(), B.into()]);
        one.over = Some("own-popup-0".into());
        let heard = one.press;
        assert!(one.pressed("own-popup-0", None).is_none());
        assert_eq!(one.home("main"), "own-popup-0");
        one.over = None;
        one.hear(Some("b".into()), 0, 1, Some(heard));
        assert_eq!(one.home("main"), B);
    }
}
