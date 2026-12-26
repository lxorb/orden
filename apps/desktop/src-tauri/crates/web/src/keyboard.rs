use orden_base::labels::in_front;
use orden_base::wire::Wire;
use orden_base::Held as _;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use tauri::{AppHandle, Manager as _, Webview};

use crate::web_tabs::{is_page, opened_for};

#[derive(Debug, Default)]
struct Keyboard {
    holds: Option<String>,
    wants: Option<String>,
    shown: BTreeSet<String>,
    layers: usize,
    lent: bool,
    said: u64,
}
impl Keyboard {
    fn hear(&mut self, wants: Option<String>, layers: usize, said: u64) {
        if said > self.said {
            (self.wants, self.layers, self.lent, self.said) = (wants, layers, false, said);
        }
    }
    fn home<'a>(&'a self, window: &'a str) -> &'a str {
        let wants = self.wants.as_deref().filter(|_| self.layers == 0 && !self.lent);
        self.shown
            .iter()
            .find(|page| wants.is_some() && opened_for(page) == wants)
            .map_or(window, String::as_str)
    }
    fn due(&self, window: &str, holding: Option<&str>) -> Option<String> {
        let home = self.home(window);
        (home != holding.unwrap_or(window)).then(|| home.to_string())
    }
}
static KEYBOARDS: Mutex<BTreeMap<String, Keyboard>> = Mutex::new(BTreeMap::new());
fn keyboard<T>(window: &str, look: impl FnOnce(&mut Keyboard) -> T) -> T {
    look(KEYBOARDS.held().entry(window.to_string()).or_default())
}
fn settle(app: &AppHandle, window: &str) {
    settle_from(app, window, native::holding(window).as_deref());
}
fn settle_from(app: &AppHandle, window: &str, holding: Option<&str>) {
    let Some(home) = keyboard(window, |one| one.due(window, holding)) else {
        return;
    };
    let front = app.get_webview(window).is_some_and(|own| in_front(&own.window()));
    if front && (home == window || !native::pressing() || under_pointer(app, &home)) {
        native::take(app, &home);
    }
}
fn under_pointer(app: &AppHandle, page: &str) -> bool {
    let within = || {
        let view = app.get_webview(page)?;
        let (at, window) = (app.cursor_position().ok()?, view.window().inner_position().ok()?);
        let (from, size) = (view.position().ok()?, view.size().ok()?);
        let (x, y) = (at.x - f64::from(window.x + from.x), at.y - f64::from(window.y + from.y));
        Some(x >= 0.0 && y >= 0.0 && x < f64::from(size.width) && y < f64::from(size.height))
    };
    within().unwrap_or(false)
}
fn told_of(app: &AppHandle, window: &str, label: &str) {
    let page = (label != window).then_some(label);
    if page.is_some() && native::pressing() && under_pointer(app, label) {
        crate::web_tabs::page_chosen(app, window, label);
    } else {
        settle_from(app, window, page);
    }
}
pub fn page_pressed(app: &AppHandle, window: &str, page: &str) {
    if keyboard(window, |one| one.home(window) == page) {
        settle(app, window);
    }
    crate::web_tabs::page_chosen(app, window, page);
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
        keyboard.holds.take_if(|one| one == page);
    }
    native::let_go_of(page);
}
pub fn window_came_back(app: &AppHandle, window: &str) {
    let home = keyboard(window, |one| one.home(window).to_string());
    if (home != window && native::pressing()) || !native::take(app, &home) {
        native::take(app, window);
    }
}
const LENT: Wire<()> = Wire::new("orden://keyboard-lent");
pub fn lend(app: &AppHandle, window: &str) {
    keyboard(window, |one| one.lent = true);
    native::take(app, window);
    let _ = LENT.tell(app, window, &());
}
pub const PRESS_SCRIPT: &str = include_str!("keyboard_press.js");
const INTO_SCRIPT: &str = include_str!("keyboard_into.js");
const LEFT: Wire<Left> = Wire::new("orden://keyboard-left-page");
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();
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
    keyboard(&window, |one| one.holds = (label != window).then(|| label.to_string()));
    if label == window || is_page(label) {
        let label = label.to_string();
        let _ = app.run_on_main_thread(move || told_of(app, &window, &label));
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
    let (telling, tab) = (app.clone(), crate::web_tabs::tab_of(label));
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
pub fn keyboard_released(webview: Webview) {
    if let Some(window) = own_window(&webview) {
        hold_own(webview.app_handle(), &window);
    }
}
fn hold_own(app: &AppHandle, window: &str) {
    if cfg!(target_os = "linux") && keyboard(window, |one| one.home(window) == window) {
        native::take(app, window);
    }
}
#[tauri::command]
pub fn keyboard_wants(webview: Webview, tab: Option<String>, layers: usize, said: u64) {
    let _ = APP.set(webview.app_handle().clone());
    if let Some(window) = own_window(&webview) {
        keyboard(&window, |one| one.hear(tab, layers, said));
        settle(webview.app_handle(), &window);
        hold_own(webview.app_handle(), &window);
    }
}
mod native {
    use orden_base::Held as _;
    #[cfg(target_os = "linux")]
    use std::collections::HashMap;
    use std::sync::Mutex;

    use tauri::webview::PlatformWebview;
    use tauri::{AppHandle, Manager};

    static PAGES: Mutex<Vec<(String, String, u64)>> = Mutex::new(Vec::new());
    pub fn page(app: &AppHandle, platform: &PlatformWebview, label: &str, window: &str) {
        let _ = super::APP.set(app.clone());
        let Some(native) = crate::host::page_id(platform) else {
            return;
        };
        let mut pages = PAGES.held();
        pages.retain(|(one, _, _)| one != label);
        pages.push((label.to_string(), window.to_string(), native.0));
    }
    pub fn let_go_of(label: &str) {
        PAGES.held().retain(|(one, _, _)| one != label);
    }
    #[cfg(windows)]
    pub use win32::{holding, pressing};
    #[cfg(windows)]
    #[allow(unsafe_code, reason = "the buttons and the keyboard's window are read through Win32")]
    mod win32 {
        use orden_base::Held as _;
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
        };
        use windows::Win32::UI::WindowsAndMessaging::{GetGUIThreadInfo, IsChild, GUITHREADINFO};

        pub fn pressing() -> bool {
            let down = |button: i32| unsafe { GetAsyncKeyState(button) } < 0;
            [VK_LBUTTON, VK_MBUTTON, VK_RBUTTON].iter().any(|one| down(i32::from(one.0)))
        }
        pub fn holding(window: &str) -> Option<String> {
            let mut said = GUITHREADINFO {
                cbSize: u32::try_from(size_of::<GUITHREADINFO>()).ok()?,
                ..Default::default()
            };
            unsafe { GetGUIThreadInfo(0, &raw mut said) }.ok()?;
            let has = |page: u64| {
                let Ok(page) = usize::try_from(page).map(|at| HWND(at as *mut _)) else {
                    return false;
                };
                page == said.hwndFocus || unsafe { IsChild(page, said.hwndFocus) }.as_bool()
            };
            let pages = super::PAGES.held();
            let found = pages.iter().find(|(_, holder, page)| holder == window && has(*page));
            found.map(|(label, _, _)| label.clone())
        }
    }
    #[cfg(target_os = "macos")]
    pub fn pressing() -> bool {
        objc2_app_kit::NSEvent::pressedMouseButtons() != 0
    }
    #[cfg(target_os = "linux")]
    pub fn pressing() -> bool {
        crate::web_keys::button_down()
    }
    #[cfg(target_os = "linux")]
    pub fn x11_took(app: &AppHandle, x11: u32) {
        let found = PAGES
            .held()
            .iter()
            .find(|(_, _, one)| *one == u64::from(x11))
            .map(|(label, window, _)| (label.clone(), window.clone()));
        if let Some((label, window)) = found {
            let telling = app.clone();
            let _ = app.run_on_main_thread(move || super::told_of(&telling, &window, &label));
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    pub fn holding(window: &str) -> Option<String> {
        let page = super::keyboard(window, |one| one.holds.clone())?;
        let mine = super::APP
            .get()
            .and_then(|app| app.get_webview(&page))
            .is_some_and(|view| view.window().label() == window);
        mine.then_some(page)
    }
    #[cfg(target_os = "linux")]
    pub fn holding(window: &str) -> Option<String> {
        let pages: HashMap<u32, String> = PAGES
            .held()
            .iter()
            .filter(|(_, holder, _)| holder == window)
            .filter_map(|(label, _, x11)| Some((u32::try_from(*x11).ok()?, label.clone())))
            .collect();
        let found = crate::web_keys::focus_in(&pages.keys().copied().collect::<Vec<_>>())?;
        pages.get(&found).cloned()
    }
    pub fn hand_over(label: &str) -> bool {
        let found = PAGES.held().iter().find(|(one, _, _)| one == label).map(|(_, _, one)| *one);
        found.and_then(|one| u32::try_from(one).ok()).map(crate::web_keys::focus_to).is_some()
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
pub use native::x11_took;

#[cfg(test)]
mod tests {
    use super::Keyboard;

    const A: &str = "web-a/global";
    const B: &str = "web-b/global";

    #[test]
    fn whoever_has_the_keyboard_it_goes_to_the_page_wanted_and_to_the_app_where_none_is_or_can_be()
    {
        let mut one = Keyboard::default();
        let everyone = [None, Some(A), Some(B)];
        let goes = |one: &Keyboard| everyone.map(|holding| one.due("main", holding));
        let to = |home: &str| {
            everyone.map(|now| (now.unwrap_or("main") != home).then(|| home.to_string()))
        };
        assert_eq!(goes(&one), to("main"));
        one.shown.insert(B.into());
        assert_eq!(goes(&one), to("main"));
        one.hear(Some("a".into()), 0, 2);
        one.hear(None, 0, 1);
        assert_eq!(goes(&one), to("main"));
        one.shown.insert(A.into());
        assert_eq!(goes(&one), to(A));
        one.layers = 1;
        assert_eq!(goes(&one), to("main"));
        (one.layers, one.lent) = (0, true);
        assert_eq!(goes(&one), to("main"));
        (one.lent, one.wants) = (false, Some("b".into()));
        assert_eq!(goes(&one), to(B));
        one.wants = None;
        assert_eq!(goes(&one), to("main"));
    }
}
