use orden_base::labels::in_front;
use orden_base::Held as _;
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};

use tauri::{AppHandle, Emitter as _, Manager as _, Webview};

#[derive(Debug, Default)]
struct Homes {
    typing: HashMap<String, String>,
    shown: HashSet<String>,
    layers: HashMap<String, usize>,
    owed: Option<(String, String)>,
}
#[derive(Debug, PartialEq, Eq)]
enum Back {
    Page(String),
    Later,
    Own,
}
impl Homes {
    fn page_took(&mut self, window: &str, page: &str) {
        if crate::web_tabs::is_page(page) {
            self.typing.insert(window.to_string(), page.to_string());
            self.owed = None;
        }
    }
    fn own_took(&mut self, window: &str) {
        self.typing.remove(window);
        self.owed = None;
    }
    fn pressed(&mut self) {
        self.owed = None;
    }
    fn placed(&mut self, page: &str, visible: bool) -> bool {
        if visible {
            return self.shown.insert(page.to_string());
        }
        self.shown.remove(page);
        false
    }
    fn layered(&mut self, window: &str, layers: usize) -> bool {
        layers > self.layers.insert(window.to_string(), layers).unwrap_or(0)
    }
    fn free(&self, window: &str, page: &str) -> bool {
        self.shown.contains(page) && self.layers.get(window).is_none_or(|layers| *layers == 0)
    }
    fn due(&mut self) -> Option<(String, String)> {
        let free = self.owed.as_ref().is_some_and(|(window, page)| self.free(window, page));
        self.owed.take_if(|_| free)
    }
    fn closed(&mut self, page: &str) {
        self.typing.retain(|_, one| one != page);
        self.shown.remove(page);
        self.owed.take_if(|(_, owed)| owed == page);
    }
    fn home(&self, window: &str) -> Option<&str> {
        self.typing.get(window).filter(|page| self.free(window, page)).map(String::as_str)
    }
    fn back(&mut self, window: &str) -> Back {
        let Some(page) = self.typing.get(window) else {
            return Back::Own;
        };
        if self.free(window, page) {
            return Back::Page(page.clone());
        }
        self.owed = Some((window.to_string(), page.clone()));
        Back::Later
    }
}
#[derive(Debug, Default)]
struct Presses {
    down: HashSet<String>,
    waiting: HashMap<String, String>,
}
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
impl Presses {
    fn pressed(&mut self, window: &str) {
        self.down.insert(window.to_string());
        self.waiting.remove(window);
    }
    fn queue(&mut self, window: &str, page: &str) -> bool {
        if !self.down.contains(window) {
            return false;
        }
        self.waiting.insert(window.to_string(), page.to_string());
        true
    }
    fn released(&mut self, window: &str) -> Option<String> {
        self.down.remove(window);
        self.waiting.remove(window)
    }
    fn closed(&mut self, page: &str) {
        self.waiting.retain(|_, one| one != page);
    }
}
static PRESSES: LazyLock<Mutex<Presses>> = LazyLock::new(Mutex::default);
fn presses<T>(look: impl FnOnce(&mut Presses) -> T) -> T {
    look(&mut PRESSES.held())
}
static HOMES: LazyLock<Mutex<Homes>> = LazyLock::new(Mutex::default);
fn homes<T>(look: impl FnOnce(&mut Homes) -> T) -> T {
    look(&mut HOMES.held())
}
#[derive(Debug, Default)]
struct Engine {
    focused: HashMap<String, String>,
}
#[cfg_attr(all(target_os = "linux", not(test)), allow(dead_code))]
impl Engine {
    fn got(&mut self, window: &str, label: &str) {
        if label == window {
            self.focused.remove(window);
        } else {
            self.focused.insert(window.to_string(), label.to_string());
        }
    }
    fn closed(&mut self, page: &str) {
        self.focused.retain(|_, one| one != page);
    }
    fn holding(&self, window: &str) -> Option<&str> {
        self.focused.get(window).map(String::as_str)
    }
}
static ENGINE: LazyLock<Mutex<Engine>> = LazyLock::new(Mutex::default);
fn engine<T>(look: impl FnOnce(&mut Engine) -> T) -> T {
    look(&mut ENGINE.held())
}
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn overlaps(page: [i32; 4], window: [i32; 4]) -> bool {
    let [left, top, right, bottom] = page;
    let [from_x, from_y, to_x, to_y] = window;
    left < right && top < bottom && left < to_x && right > from_x && top < to_y && bottom > from_y
}
const IN_PAGE: &str = "orden://keyboard-in-page";
fn page_took(app: &AppHandle, window: &str, page: &str) {
    homes(|all| all.page_took(window, page));
    let _ = app.emit_to(window, IN_PAGE, ());
    crate::web_tabs::page_chosen(app, window, page);
}
pub fn page_pressed(window: &str, page: &str) {
    if native::holding(window).as_deref() != Some(page) {
        native::hand_over(page);
    }
}
pub fn placed(app: &AppHandle, view: &Webview, visible: bool) {
    let page = view.label();
    if !visible {
        presses(|all| all.closed(page));
    }
    let came = homes(|all| all.placed(page, visible));
    if cfg!(windows) && came {
        tell(app, view.window().label());
    }
    pay(app);
}
fn pay(app: &AppHandle) {
    let Some((window, page)) = homes(Homes::due) else {
        return;
    };
    if orden_placement::placement::away().is_some() {
        return;
    }
    if app.get_webview(&window).is_some_and(|own| in_front(&own.window())) {
        give(app, &window, &page);
    }
}
fn give(app: &AppHandle, window: &str, page: &str) -> bool {
    if cfg!(windows) && presses(|all| all.queue(window, page)) {
        return true;
    }
    native::take(app, page)
}
pub fn covered(app: &AppHandle, window: &str, page: &str) {
    if native::holding(window).as_deref() == Some(page) {
        let _ = native::take(app, window);
    }
}
pub fn closed(page: &str) {
    homes(|all| all.closed(page));
    engine(|all| all.closed(page));
    presses(|all| all.closed(page));
    native::let_go_of(page);
}
pub fn window_came_back(app: &AppHandle, window: &str) {
    if orden_placement::placement::away().is_some() {
        return;
    }
    let home = homes(|all| all.home(window).map(str::to_string));
    if !home.is_some_and(|page| native::take(app, &page)) {
        let _ = native::take(app, window);
    }
}
pub const PRESS_SCRIPT: &str = include_str!("keyboard_press.js");
const INTO_SCRIPT: &str = include_str!("keyboard_into.js");
const LEFT: &str = "orden://keyboard-left-page";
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
    let own = APP
        .get()
        .and_then(|app| app.get_webview(label))
        .filter(|view| view.window().label() == label);
    if own.is_some() {
        engine(|all| all.got(label, label));
        return;
    }
    let Some((app, window)) = page_of(label) else {
        return;
    };
    engine(|all| all.got(&window, label));
    let telling = app.clone();
    let _ = app.run_on_main_thread(move || tell(&telling, &window));
}
fn tell(app: &AppHandle, window: &str) {
    if let Some(page) = native::holding(window).filter(|page| crate::web_tabs::is_page(page)) {
        page_took(app, window, &page);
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
            if let Some(ours) = telling.get_webview(&window) {
                orden_placement::placement::keyboard_to(&ours);
            }
        }
        let _ = telling.emit_to(window.as_str(), crate::web_keys::PRESSED, said);
    });
    true
}
pub fn left(label: &str, next: bool) {
    let Some((app, window)) = page_of(label) else {
        return;
    };
    let (telling, tab) = (app.clone(), crate::web_tabs::tab_of(label));
    let _ = app.run_on_main_thread(move || {
        homes(|all| all.own_took(&window));
        if let Some(ours) = telling.get_webview(&window) {
            orden_placement::placement::keyboard_to(&ours);
        }
        if let Some(tab) = tab {
            let _ = telling.emit_to(window.as_str(), LEFT, Left { tab, next });
        }
    });
}
#[tauri::command]
pub fn keyboard_into(webview: Webview, tab: String, last: bool) -> bool {
    let window = webview.window().label().to_string();
    let Ok(page) = crate::web_tabs::found(webview.app_handle(), &tab) else {
        return false;
    };
    let label = page.label().to_string();
    if page.window().label() != window || !native::take(webview.app_handle(), &label) {
        return false;
    }
    native::hand_over(&label);
    homes(|all| all.page_took(&window, &label));
    let _ = page.eval(format!("globalThis.ordenIntoLast = {last};\n{INTO_SCRIPT}"));
    true
}
#[tauri::command]
pub fn keyboard_pressed(webview: Webview) {
    let window = webview.window().label().to_string();
    if webview.label() != window {
        return;
    }
    presses(|all| all.pressed(&window));
    homes(Homes::pressed);
    if cfg!(windows) && native::holding(&window).is_none() {
        return;
    }
    let _ = native::take(webview.app_handle(), webview.label());
}
#[tauri::command]
pub fn keyboard_released(webview: Webview) {
    let window = webview.window().label().to_string();
    if webview.label() != window {
        return;
    }
    let Some(page) = presses(|all| all.released(&window)) else {
        return;
    };
    let app = webview.app_handle();
    let mine = app.get_webview(&page).is_some_and(|view| view.window().label() == window);
    let free = homes(|all| all.free(&window, &page));
    if mine && free && native::seen(&page) && native::take(app, &page) {
        homes(|all| all.page_took(&window, &page));
    }
}
#[tauri::command]
pub fn keyboard_watch(webview: Webview) {
    homes(|all| all.layered(webview.window().label(), 0));
    pay(webview.app_handle());
    let _ = APP.set(webview.app_handle().clone());
}
#[tauri::command]
pub fn keyboard_here(webview: Webview) {
    homes(|all| all.own_took(webview.window().label()));
}
#[tauri::command]
pub fn keyboard_layers(webview: Webview, layers: usize, here: bool) {
    let window = webview.window();
    let label = window.label();
    if webview.label() != label {
        return;
    }
    let opened = homes(|all| all.layered(label, layers));
    pay(webview.app_handle());
    if orden_placement::placement::away().is_some() || !in_front(&window) {
        return;
    }
    if opened && !(here && homes(|all| !all.typing.contains_key(label))) {
        let _ = native::take(webview.app_handle(), label);
    }
}
#[tauri::command]
pub fn keyboard_own(webview: Webview) {
    let window = webview.window();
    if webview.label() != window.label()
        || orden_placement::placement::away().is_some()
        || !in_front(&window)
        || (cfg!(windows) && native::holding(window.label()).is_none())
    {
        return;
    }
    homes(|all| all.own_took(window.label()));
    let _ = native::take(webview.app_handle(), webview.label());
}
#[tauri::command]
pub fn keyboard_went(webview: Webview) -> bool {
    let window = webview.window().label().to_string();
    let Some(page) = native::holding(&window) else {
        return false;
    };
    homes(|all| all.page_took(&window, &page));
    crate::web_tabs::page_chosen(webview.app_handle(), &window, &page);
    true
}
#[tauri::command]
pub fn keyboard_back(webview: Webview, tab: Option<String>) -> bool {
    let window = webview.window();
    if let Some(page) = tab.and_then(|tab| crate::web_tabs::label_of(&tab)) {
        homes(|all| all.page_took(window.label(), &page));
    }
    if orden_placement::placement::away().is_some() || !in_front(&window) {
        return false;
    }
    match homes(|all| all.back(window.label())) {
        Back::Page(page) => {
            native::seen(&page) && give(webview.app_handle(), window.label(), &page)
        }
        Back::Later => true,
        Back::Own => false,
    }
}
mod native {
    use orden_base::Held as _;
    #[cfg(target_os = "linux")]
    use std::collections::HashMap;
    use std::sync::Mutex;

    use tauri::webview::PlatformWebview;
    use tauri::{AppHandle, Manager};

    static PAGES: Mutex<Vec<(String, String, u32)>> = Mutex::new(Vec::new());
    #[cfg(windows)]
    static WINDOWS: Mutex<Vec<(String, u64)>> = Mutex::new(Vec::new());
    pub fn page(app: &AppHandle, platform: &PlatformWebview, label: &str, window: &str) {
        let _ = super::APP.set(app.clone());
        #[cfg(windows)]
        if let Some(id) = crate::host::page_id(platform) {
            let mut windows = WINDOWS.held();
            windows.retain(|(one, _)| one != label);
            windows.push((label.to_string(), id.0));
        }
        let Some(x11) = crate::host::x11_page(platform) else {
            return;
        };
        let mut pages = PAGES.held();
        pages.retain(|(one, _, _)| one != label);
        pages.push((label.to_string(), window.to_string(), x11));
    }
    pub fn let_go_of(label: &str) {
        PAGES.held().retain(|(one, _, _)| one != label);
        #[cfg(windows)]
        WINDOWS.held().retain(|(one, _)| one != label);
    }
    #[cfg(windows)]
    pub fn window_of(label: &str) -> Option<windows::Win32::Foundation::HWND> {
        let id = WINDOWS.held().iter().find(|(one, _)| one == label).map(|(_, id)| *id)?;
        let id = usize::try_from(id).ok()?;
        Some(windows::Win32::Foundation::HWND(id as *mut _))
    }
    #[cfg(windows)]
    #[allow(unsafe_code, reason = "a page's window is read through Win32")]
    pub fn seen(label: &str) -> bool {
        use windows::Win32::Foundation::RECT;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetAncestor, GetWindowRect, IsWindowVisible, GA_ROOT,
        };
        let Some(page) = window_of(label) else {
            return true;
        };
        let (mut at, mut whole) = (RECT::default(), RECT::default());
        let read = unsafe {
            IsWindowVisible(page).as_bool()
                && GetWindowRect(page, &raw mut at).is_ok()
                && GetWindowRect(GetAncestor(page, GA_ROOT), &raw mut whole).is_ok()
        };
        read && super::overlaps(
            [at.left, at.top, at.right, at.bottom],
            [whole.left, whole.top, whole.right, whole.bottom],
        )
    }
    #[cfg(not(windows))]
    pub fn seen(_label: &str) -> bool {
        true
    }
    #[cfg(target_os = "linux")]
    pub fn x11_took(app: &AppHandle, x11: u32) {
        let found = PAGES
            .held()
            .iter()
            .find(|(_, _, one)| *one == x11)
            .map(|(label, window, _)| (label.clone(), window.clone()));
        if let Some((label, window)) = found {
            super::page_took(app, &window, &label);
        }
    }
    #[cfg(not(target_os = "linux"))]
    pub fn holding(window: &str) -> Option<String> {
        let page = super::engine(|all| all.holding(window).map(str::to_string))?;
        let mine = super::APP
            .get()
            .and_then(|app| app.get_webview(&page))
            .is_some_and(|view| view.window().label() == window);
        (mine && seen(&page)).then_some(page)
    }
    #[cfg(target_os = "linux")]
    pub fn holding(window: &str) -> Option<String> {
        let pages: HashMap<u32, String> = PAGES
            .held()
            .iter()
            .filter(|(_, holder, _)| holder == window)
            .map(|(label, _, x11)| (*x11, label.clone()))
            .collect();
        let found = crate::web_keys::focus_in(&pages.keys().copied().collect::<Vec<_>>())?;
        pages.get(&found).cloned()
    }
    pub fn hand_over(label: &str) {
        let found = PAGES.held().iter().find(|(one, _, _)| one == label).map(|(_, _, x11)| *x11);
        if let Some(x11) = found {
            crate::web_keys::focus_to(x11);
        }
    }
    pub fn take(app: &AppHandle, label: &str) -> bool {
        app.get_webview(label).is_some_and(|page| page.set_focus().is_ok())
    }
}
pub use native::page;
#[cfg(target_os = "linux")]
pub use native::x11_took;

#[cfg(test)]
mod tests {
    use super::{Back, Engine, Homes, Presses};
    use crate::web_tabs::own_page;

    #[test]
    fn the_keyboard_s_home_is_only_ever_a_tab_so_it_goes_back_to_the_tab_under_a_popup() {
        for kind in ["extension-popup", "extensions-control"] {
            let mut homes = Homes::default();
            homes.page_took("main", &own_page(kind));
            assert_eq!(homes.back("main"), Back::Own, "{kind}");
            let tab = "web-a1/global".to_string();
            let mut homes = typing_in("main", &tab);
            homes.page_took("main", &own_page(kind));
            assert_eq!(homes.back("main"), Back::Page(tab), "{kind}");
        }
    }
    fn typing_in(window: &str, page: &str) -> Homes {
        let mut homes = Homes::default();
        homes.placed(page, true);
        homes.page_took(window, page);
        homes
    }
    #[test]
    fn a_page_put_off_the_window_is_not_seen() {
        let window = [0, 0, 1024, 768];
        assert!(super::overlaps([0, 76, 1024, 721], window));
        assert!(super::overlaps([-10, -10, 5, 5], window));
        assert!(!super::overlaps([-20000, -19999, -18976, -19354], window));
        assert!(!super::overlaps([1024, 0, 2048, 768], window));
        assert!(!super::overlaps([10, 10, 10, 400], window));
    }
    #[test]
    fn the_engine_s_last_focused_page_holds_the_keyboard_until_the_app_page_or_its_close_takes_it()
    {
        let mut engine = Engine::default();
        assert_eq!(engine.holding("orden-1"), None);
        engine.got("orden-1", "web-a");
        assert_eq!(engine.holding("orden-1"), Some("web-a"));
        engine.got("orden-1", "web-b");
        assert_eq!(engine.holding("orden-1"), Some("web-b"));
        engine.got("orden-1", "orden-1");
        assert_eq!(engine.holding("orden-1"), None);
        engine.got("orden-1", "web-a");
        engine.got("orden-2", "web-c");
        engine.closed("web-a");
        assert_eq!(engine.holding("orden-1"), None);
        assert_eq!(engine.holding("orden-2"), Some("web-c"));
        engine.got("orden-2", "orden-2");
        assert_eq!(engine.holding("orden-2"), None);
    }
    #[test]
    fn a_page_chosen_by_a_press_in_the_app_takes_the_keyboard_once_the_press_ends() {
        let mut presses = Presses::default();
        assert!(!presses.queue("orden-1", "web-a"));
        presses.pressed("orden-1");
        assert!(presses.queue("orden-1", "web-a"));
        assert!(!presses.queue("orden-2", "web-b"));
        assert_eq!(presses.released("orden-1").as_deref(), Some("web-a"));
        assert_eq!(presses.released("orden-1"), None);
        assert!(!presses.queue("orden-1", "web-a"));
        presses.pressed("orden-1");
        assert!(presses.queue("orden-1", "web-a"));
        presses.closed("web-a");
        assert_eq!(presses.released("orden-1"), None);
        presses.pressed("orden-1");
        assert!(presses.queue("orden-1", "web-a"));
        presses.pressed("orden-1");
        assert_eq!(presses.released("orden-1"), None);
    }
    #[test]
    fn the_keyboard_goes_back_to_the_last_page_of_its_window_that_took_it() {
        let mut homes = typing_in("main", "web-a");
        assert_eq!(homes.home("window-2"), None);
        assert_eq!(homes.back("window-2"), Back::Own);
        assert_eq!(homes.back("main"), Back::Page("web-a".into()));
        homes.placed("web-b", true);
        homes.page_took("main", "web-b");
        assert_eq!(homes.home("main"), Some("web-b"));
        homes.own_took("main");
        assert_eq!(homes.home("main"), None);
    }
    #[test]
    fn a_page_out_of_sight_is_never_handed_it_as_the_window_comes_back() {
        let mut homes = typing_in("main", "web-a");
        assert!(!homes.placed("web-a", false));
        assert_eq!(homes.home("main"), None);
        assert!(homes.placed("web-a", true));
        assert!(!homes.placed("web-a", true));
        assert_eq!(homes.home("main"), Some("web-a"));
    }
    #[test]
    fn a_page_that_closed_is_forgotten() {
        let mut homes = typing_in("main", "web-a");
        homes.closed("web-a");
        assert_eq!(homes.home("main"), None);
        assert_eq!(homes.back("main"), Back::Own);
        homes.page_took("main", "web-a");
        assert_eq!(homes.home("main"), None);
    }
    fn paid(homes: &mut Homes, page: &str, visible: bool) -> bool {
        homes.placed(page, visible);
        homes.due().is_some()
    }
    fn owing(page: &str) -> Homes {
        let mut homes = Homes::default();
        homes.page_took("main", page);
        assert_eq!(homes.back("main"), Back::Later);
        homes
    }
    #[test]
    fn a_page_owed_the_keyboard_is_given_it_as_it_is_shown_however_late() {
        let mut homes = owing("web-a");
        for _ in 0..1_000 {
            assert!(!paid(&mut homes, "web-b", true));
            assert!(!paid(&mut homes, "web-a", false));
            homes.closed("web-c");
            homes.page_took("main", "own-extensions-control-0");
        }
        assert!(paid(&mut homes, "web-a", true));
        assert!(!paid(&mut homes, "web-a", true));
        let mut homes = typing_in("main", "web-a");
        homes.placed("web-a", false);
        assert_eq!(homes.back("main"), Back::Later);
        assert!(paid(&mut homes, "web-a", true));
    }
    #[test]
    fn no_page_is_handed_the_keyboard_while_a_layer_is_open_and_the_last_to_close_pays_the_debt() {
        let mut homes = typing_in("main", "web-a");
        assert!(homes.layered("main", 1));
        assert!(homes.layered("main", 2));
        assert_eq!(homes.home("main"), None);
        assert_eq!(homes.back("main"), Back::Later);
        assert!(!paid(&mut homes, "web-a", true));
        assert!(!homes.layered("main", 1));
        assert_eq!(homes.due(), None);
        assert!(!homes.layered("main", 0));
        assert_eq!(homes.due(), Some(("main".into(), "web-a".into())));
        assert_eq!(homes.due(), None);
        assert_eq!(homes.back("main"), Back::Page("web-a".into()));
        homes.layered("window-2", 1);
        assert_eq!(homes.home("main"), Some("web-a"));
    }
    #[test]
    fn a_debt_ends_as_the_person_gives_the_keyboard_to_anything_else() {
        let mut homes = owing("web-a");
        homes.own_took("main");
        assert!(!paid(&mut homes, "web-a", true));
        let mut homes = owing("web-a");
        homes.pressed();
        assert!(!paid(&mut homes, "web-a", true));
        let mut homes = owing("web-a");
        homes.page_took("main", "web-b");
        assert!(!paid(&mut homes, "web-a", true));
        let mut homes = owing("web-a");
        homes.closed("web-a");
        assert!(!paid(&mut homes, "web-a", true));
    }
}
