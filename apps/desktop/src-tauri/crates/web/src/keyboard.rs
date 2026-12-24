use orden_base::labels::in_front;
use orden_base::Held as _;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter as _, Manager as _, Webview};

#[derive(Clone, Debug, Default, PartialEq, Eq, PartialOrd, Ord)]
struct Keyboard {
    holds: Option<String>,
    wants: Option<String>,
    due: bool,
    shown: BTreeSet<String>,
    layers: usize,
    down: bool,
    press: u32,
    told: bool,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
struct Word {
    press: u32,
    page: bool,
}
#[derive(Clone, Copy, Debug)]
enum Event<'a> {
    Holds(Option<&'a str>),
    Took(&'a str),
    Here,
    Own,
    Back(Option<&'a str>, bool),
    Down(u32),
    Up,
    Watch(u32, usize),
    Layers(usize, bool),
    Placed(&'a str, bool),
    Closed(&'a str),
    Front,
}
#[derive(Clone, Debug, PartialEq, Eq)]
enum Give {
    Nothing,
    Own,
    Page(String),
}
impl Keyboard {
    fn hear(&mut self, event: Event<'_>, press_holds: bool) -> (Give, Option<Word>) {
        let before = self.told;
        let given = self.next(event, press_holds);
        let said = self.told != before || matches!(event, Event::Took(_));
        (given, said.then_some(Word { press: self.press, page: self.told }))
    }
    fn next(&mut self, event: Event<'_>, press_holds: bool) -> Give {
        match event {
            Event::Holds(page) => self.holds = page.map(str::to_string),
            Event::Took(page) => {
                self.want(Some(page));
                self.told = true;
            }
            Event::Here => self.want(None),
            Event::Own => {
                self.want(None);
                return Give::Own;
            }
            Event::Back(page, front) => {
                if page.is_some() {
                    self.want(page);
                }
                if front {
                    self.due = self.wants.is_some();
                }
            }
            Event::Down(press) => {
                self.press = press;
                self.down = press_holds;
                self.due = false;
                return Give::Own;
            }
            Event::Up => self.down = false,
            Event::Watch(press, layers) => {
                (self.press, self.layers, self.down) = (press, layers, false);
            }
            Event::Layers(layers, here) => {
                let opened = layers > self.layers;
                self.layers = layers;
                if opened && !(here && self.wants.is_none()) {
                    return Give::Own;
                }
            }
            Event::Placed(page, true) => {
                self.shown.insert(page.to_string());
            }
            Event::Placed(page, false) => {
                self.shown.remove(page);
            }
            Event::Closed(page) => {
                self.shown.remove(page);
                self.holds.take_if(|one| one == page);
                self.due &= self.wants.take_if(|one| one == page).is_none();
                self.told &= self.wants.is_some();
            }
            Event::Front => return self.open().map_or(Give::Own, Give::Page),
        }
        if !self.due || self.down {
            return Give::Nothing;
        }
        let Some(page) = self.open() else {
            return Give::Nothing;
        };
        self.due = false;
        Give::Page(page)
    }
    fn want(&mut self, page: Option<&str>) {
        if page.is_none_or(crate::web_tabs::is_page) {
            self.due &= self.down && self.wants.as_deref() == page;
            self.told &= page.is_some();
            self.wants = page.map(str::to_string);
        }
    }
    fn open(&self) -> Option<String> {
        self.wants.clone().filter(|page| self.layers == 0 && self.shown.contains(page))
    }
}
static KEYBOARDS: Mutex<BTreeMap<String, Keyboard>> = Mutex::new(BTreeMap::new());
fn keyboard<T>(window: &str, look: impl FnOnce(&mut Keyboard) -> T) -> T {
    look(KEYBOARDS.held().entry(window.to_string()).or_default())
}
fn step(app: &AppHandle, window: &str, event: Event<'_>) -> Give {
    let (given, word) = keyboard(window, |one| one.hear(event, cfg!(windows)));
    if let Some(word) = word {
        let _ = app.emit_to(window, IN_PAGE, word);
    }
    given
}
fn give(app: &AppHandle, window: &str, given: &Give) -> bool {
    match given {
        Give::Nothing => false,
        Give::Own => native::take(app, window),
        Give::Page(page) => native::take(app, page),
    }
}
fn front(app: &AppHandle, window: &str) -> bool {
    app.get_webview(window).is_some_and(|own| in_front(&own.window()))
}
fn give_in_front(app: &AppHandle, window: &str, given: &Give) -> bool {
    *given != Give::Nothing && front(app, window) && give(app, window, given)
}
fn own_may_take(window: &str) -> bool {
    !cfg!(windows) || native::holding(window).is_some()
}
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn overlaps(page: [i32; 4], window: [i32; 4]) -> bool {
    let [left, top, right, bottom] = page;
    let [from_x, from_y, to_x, to_y] = window;
    left < right && top < bottom && left < to_x && right > from_x && top < to_y && bottom > from_y
}
const IN_PAGE: &str = "orden://keyboard-in-page";
pub fn page_pressed(window: &str, page: &str) {
    if native::holding(window).as_deref() != Some(page) {
        native::hand_over(page);
    }
}
pub fn placed(app: &AppHandle, view: &Webview, visible: bool) {
    let (window, page) = (view.window().label().to_string(), view.label());
    let came = visible && !keyboard(&window, |one| one.shown.contains(page));
    if cfg!(windows) && came {
        tell(app, &window);
    }
    give_in_front(app, &window, &step(app, &window, Event::Placed(page, visible)));
}
pub fn covered(app: &AppHandle, window: &str, page: &str) {
    if native::holding(window).as_deref() == Some(page) {
        let _ = native::take(app, window);
    }
}
pub fn closed(app: &AppHandle, page: &str) {
    let windows: Vec<String> = KEYBOARDS.held().keys().cloned().collect();
    for window in windows {
        step(app, &window, Event::Closed(page));
    }
    native::let_go_of(page);
}
pub fn window_came_back(app: &AppHandle, window: &str) {
    if !give(app, window, &step(app, window, Event::Front)) {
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
    let Some(app) = APP.get() else {
        return;
    };
    let Some(window) = app.get_webview(label).map(|view| view.window().label().to_string()) else {
        return;
    };
    step(app, &window, Event::Holds((label != window).then_some(label)));
    let _ = app.run_on_main_thread(move || tell(app, &window));
}
fn tell(app: &AppHandle, window: &str) {
    let Some(page) = native::holding(window) else {
        return;
    };
    step(app, window, Event::Took(&page));
    crate::web_tabs::page_chosen(app, window, &page);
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
        if let Some(tab) = tab {
            let _ = telling.emit_to(window.as_str(), LEFT, Left { tab, next });
        }
        give(&telling, &window, &step(&telling, &window, Event::Own));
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
    step(webview.app_handle(), &window, Event::Took(&label));
    let _ = page.eval(format!("globalThis.ordenIntoLast = {last};\n{INTO_SCRIPT}"));
    true
}
fn own_window(webview: &Webview) -> Option<String> {
    let window = webview.window().label().to_string();
    (webview.label() == window).then_some(window)
}
#[tauri::command]
pub fn keyboard_pressed(webview: Webview, press: u32) {
    if let Some(window) = own_window(&webview) {
        let app = webview.app_handle();
        let given = step(app, &window, Event::Down(press));
        if own_may_take(&window) {
            give(app, &window, &given);
        }
    }
}
#[tauri::command]
pub fn keyboard_released(webview: Webview) {
    if let Some(window) = own_window(&webview) {
        let app = webview.app_handle();
        give(app, &window, &step(app, &window, Event::Up));
    }
}
#[tauri::command]
pub fn keyboard_watch(webview: Webview, press: u32, layers: usize) {
    let app = webview.app_handle();
    let _ = APP.set(app.clone());
    if let Some(window) = own_window(&webview) {
        give_in_front(app, &window, &step(app, &window, Event::Watch(press, layers)));
        tell(app, &window);
    }
}
#[tauri::command]
pub fn keyboard_here(webview: Webview) {
    step(webview.app_handle(), webview.window().label(), Event::Here);
}
#[tauri::command]
pub fn keyboard_layers(webview: Webview, layers: usize, here: bool) {
    if let Some(window) = own_window(&webview) {
        let app = webview.app_handle();
        give_in_front(app, &window, &step(app, &window, Event::Layers(layers, here)));
    }
}
#[tauri::command]
pub fn keyboard_own(webview: Webview) {
    if let Some(window) = own_window(&webview) {
        let app = webview.app_handle();
        let given = step(app, &window, Event::Own);
        if own_may_take(&window) {
            give_in_front(app, &window, &given);
        }
    }
}
#[tauri::command]
pub fn keyboard_back(webview: Webview, tab: Option<String>) -> bool {
    let (app, window) = (webview.app_handle(), webview.window().label().to_string());
    let page = tab.and_then(|tab| crate::web_tabs::label_of(&tab));
    let front = front(app, &window);
    let given = step(app, &window, Event::Back(page.as_deref(), front));
    front && (give(app, &window, &given) || keyboard(&window, |one| one.due))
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
        {
            let mut pages = PAGES.held();
            pages.retain(|(one, _, _)| one != label);
            pages.push((label.to_string(), window.to_string(), x11));
        }
        #[cfg(target_os = "linux")]
        if holding(window).as_deref() == Some(label) {
            super::tell(app, window);
        }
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
    #[cfg(not(any(windows, target_os = "linux")))]
    pub fn seen(_label: &str) -> bool {
        true
    }
    #[cfg(target_os = "linux")]
    pub fn x11_took(app: &AppHandle, x11: u32) {
        let found = PAGES.held().iter().find(|(_, _, one)| *one == x11).map(|one| one.1.clone());
        if let Some(window) = found {
            let telling = app.clone();
            let _ = app.run_on_main_thread(move || super::tell(&telling, &window));
        }
    }
    #[cfg(not(target_os = "linux"))]
    pub fn holding(window: &str) -> Option<String> {
        let page = super::keyboard(window, |one| one.holds.clone())?;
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
        orden_placement::placement::away().is_none()
            && app.get_webview(label).is_some_and(|page| page.set_focus().is_ok())
    }
}
pub use native::page;
#[cfg(target_os = "linux")]
pub use native::x11_took;

#[cfg(test)]
mod tests {
    use super::{Event, Give, Keyboard};
    use std::collections::BTreeSet;

    const A: &str = "web-a";
    const B: &str = "web-b";
    const POPUP: &str = "own-extension-popup-0";

    fn every_event() -> Vec<Event<'static>> {
        let mut all = vec![Event::Holds(None), Event::Here, Event::Own];
        all.extend([
            Event::Down(1),
            Event::Up,
            Event::Front,
            Event::Watch(0, 0),
            Event::Took(POPUP),
            Event::Closed(POPUP),
        ]);
        for yes in [true, false] {
            all.push(Event::Back(None, yes));
            all.extend((0..3).map(|layers| Event::Layers(layers, yes)));
            for page in [A, B] {
                all.extend([Event::Back(Some(page), yes), Event::Placed(page, yes)]);
            }
        }
        for page in [A, B] {
            all.extend([Event::Holds(Some(page)), Event::Took(page), Event::Closed(page)]);
        }
        all
    }
    fn after(events: &[Event<'_>], press_holds: bool) -> (Keyboard, Give) {
        let mut keyboard = Keyboard::default();
        let given = events.iter().map(|event| keyboard.next(*event, press_holds)).last();
        (keyboard, given.unwrap_or(Give::Nothing))
    }
    #[test]
    fn whatever_happened_before_a_page_is_given_the_keyboard_only_where_it_may_have_it() {
        for press_holds in [true, false] {
            let mut known = BTreeSet::from([Keyboard::default()]);
            let mut open = vec![Keyboard::default()];
            while let Some(before) = open.pop() {
                for event in every_event() {
                    let mut now = before.clone();
                    let (given, word) = now.hear(event, press_holds);
                    let told = format!("{before:?} {event:?} {now:?} {given:?} {word:?}");
                    let heard = word.map_or(before.told, |word| word.page);
                    let page = match event {
                        Event::Took(_) => true,
                        Event::Here | Event::Own | Event::Closed(_) => {
                            before.told && now.wants.is_some()
                        }
                        _ => before.told,
                    };
                    assert_eq!((heard, now.told), (page, page), "{told}");
                    assert!(word.is_none_or(|word| word.press == now.press), "{told}");
                    assert!(word.is_some() || !matches!(event, Event::Took(_)), "{told}");
                    let may = |page: &String| now.layers == 0 && now.shown.contains(page);
                    if let Give::Page(page) = &given {
                        assert!(may(page) && now.wants.as_ref() == Some(page), "{told}");
                        let paid = !now.due && !now.down;
                        assert!(paid || matches!(event, Event::Front), "{told}");
                    }
                    assert!(!now.down || press_holds, "{told}");
                    if matches!(event, Event::Up) && before.due {
                        let page = before.wants.clone().unwrap_or_default();
                        assert!(now.due || given == Give::Page(page), "{told}");
                    }
                    assert!(!now.due || now.down || !now.wants.as_ref().is_some_and(may), "{told}");
                    assert!(!now.due || now.wants.is_some(), "{told}");
                    if matches!(event, Event::Here | Event::Own | Event::Down(_)) {
                        assert!(!now.due, "{told}");
                    }
                    let press = match event {
                        Event::Down(press) | Event::Watch(press, _) => press,
                        _ => before.press,
                    };
                    assert_eq!(now.press, press, "{told}");
                    if matches!(event, Event::Up | Event::Watch(..)) {
                        assert!(!now.down, "{told}");
                    }
                    if matches!(event, Event::Back(_, false)) {
                        assert!(!now.due || before.due, "{told}");
                    }
                    if matches!(event, Event::Layers(_, true)) && before.wants.is_none() {
                        assert_eq!(given, Give::Nothing, "{told}");
                    }
                    if let Event::Closed(page) = event {
                        let left = [now.holds.as_deref(), now.wants.as_deref()];
                        assert!(!left.contains(&Some(page)) && !now.shown.contains(page), "{told}");
                    }
                    if known.insert(now.clone()) {
                        open.push(now);
                    }
                }
            }
            assert!(known.len() > 100, "{}", known.len());
        }
    }
    #[test]
    fn a_page_that_cannot_have_the_keyboard_yet_is_given_it_the_moment_it_can() {
        let page = Give::Page(A.into());
        let late = [Event::Back(Some(A), true), Event::Placed(B, true), Event::Took(POPUP)];
        assert_eq!(after(&late, false).1, Give::Nothing);
        assert_eq!(after(&[&late[..], &[Event::Placed(A, true)]].concat(), false).1, page);
        let layer = [Event::Placed(A, true), Event::Took(A), Event::Layers(1, false)];
        assert_eq!(after(&layer, false).1, Give::Own);
        let under = [&layer[..], &[Event::Back(None, true)]].concat();
        assert_eq!(after(&under, false).1, Give::Nothing);
        assert_eq!(after(&[&under[..], &[Event::Layers(0, false)]].concat(), false).1, page);
        let press = [Event::Placed(A, true), Event::Down(1), Event::Back(Some(A), true)];
        assert_eq!(after(&press, false).1, page);
        assert_eq!(after(&press, true).1, Give::Nothing);
        assert_eq!(after(&[&press[..], &[Event::Up]].concat(), true).1, page);
    }
    #[test]
    fn a_window_that_comes_back_gives_it_to_the_page_that_had_it_if_that_is_shown() {
        let had = [Event::Placed(A, true), Event::Took(A), Event::Front];
        assert_eq!(after(&had, false).1, Give::Page(A.into()));
        for gone in [Event::Placed(A, false), Event::Closed(A), Event::Here, Event::Layers(1, true)]
        {
            assert_eq!(after(&[had[0], had[1], gone, Event::Front], false).1, Give::Own);
        }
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
}
