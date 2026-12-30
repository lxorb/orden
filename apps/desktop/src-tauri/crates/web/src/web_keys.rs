use orden_base::wire::Wire;
use orden_base::Held as _;
use serde::Serialize;
use std::borrow::Cow;

pub const PRESSED: Wire<Pressed> = Wire::new("orden://web-key");
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Held {
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Pressed {
    key: Cow<'static, str>,
    code: Cow<'static, str>,
    #[serde(flatten)]
    held: Held,
    meta: bool,
    repeat: bool,
    down: bool,
}
impl Pressed {
    fn of(key: &'static str, code: &'static str, held: Held, down: bool, repeat: bool) -> Self {
        Self { key: key.into(), code: code.into(), held, meta: false, repeat, down }
    }
    pub fn keeps_page(&self) -> bool {
        self.code == "F11"
    }
}
pub fn told(press: Press) -> Option<Pressed> {
    let Press { vk, held, altgr, repeat, down, .. } = press;
    let pressed = |key, code| Pressed::of(key, code, held, down, repeat);
    let modifier = match vk {
        0x10 => Some(("Shift", "ShiftLeft")),
        0x11 => Some(("Control", "ControlLeft")),
        0x12 => Some(("Alt", "AltLeft")),
        _ => None,
    };
    if !down {
        return modifier.map(|(key, code)| pressed(key, code));
    }
    if repeat || held.ctrl || altgr {
        return None;
    }
    if vk == 0x12 {
        return (!held.shift).then(|| pressed("Alt", "AltLeft"));
    }
    held.alt.then(|| pressed("Unidentified", ""))
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, serde::Deserialize)]
pub struct ExtensionKey {
    id: String,
    command: String,
}
#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
pub struct AppKey {
    key: String,
    code: String,
    #[serde(flatten)]
    held: Held,
    #[serde(default)]
    meta: bool,
    #[serde(default)]
    yields: bool,
    #[serde(default)]
    extension: Option<ExtensionKey>,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[allow(clippy::struct_excessive_bools)]
pub struct Press {
    pub vk: u32,
    pub held: Held,
    pub meta: bool,
    pub altgr: bool,
    pub repeat: bool,
    pub down: bool,
}
impl AppKey {
    fn chorded(&self) -> bool {
        self.held.ctrl || self.held.alt || self.meta || function_key(&self.code).is_some()
    }
    fn heard(&self, vk: u32, press: Press) -> bool {
        let (asked, held) = (self.held, press.held);
        let shifted = asked.shift == held.shift || (!asked.shift && self.code.starts_with("Digit"));
        vk == press.vk
            && shifted
            && asked.ctrl == held.ctrl
            && asked.alt == held.alt
            && self.meta == press.meta
    }
}
fn function_key(code: &str) -> Option<u32> {
    let at: u32 = code.strip_prefix('F')?.parse().ok()?;
    (1..=24).contains(&at).then_some(0x6F + at)
}
fn vk_of_code(code: &str) -> Option<u32> {
    const NAMED: [(&str, u32); 28] = [
        ("Backspace", 0x08),
        ("Tab", 0x09),
        ("Enter", 0x0D),
        ("Escape", 0x1B),
        ("Space", 0x20),
        ("PageUp", 0x21),
        ("PageDown", 0x22),
        ("End", 0x23),
        ("Home", 0x24),
        ("ArrowLeft", 0x25),
        ("ArrowUp", 0x26),
        ("ArrowRight", 0x27),
        ("ArrowDown", 0x28),
        ("Insert", 0x2D),
        ("Delete", 0x2E),
        ("ContextMenu", 0x5D),
        ("Semicolon", 0xBA),
        ("Equal", 0xBB),
        ("Comma", 0xBC),
        ("Minus", 0xBD),
        ("Period", 0xBE),
        ("Slash", 0xBF),
        ("Backquote", 0xC0),
        ("BracketLeft", 0xDB),
        ("Backslash", 0xDC),
        ("BracketRight", 0xDD),
        ("Quote", 0xDE),
        ("IntlBackslash", 0xE2),
    ];
    if let Some(&(_, vk)) = NAMED.iter().find(|(name, _)| *name == code) {
        return Some(vk);
    }
    if let Some(vk) = function_key(code) {
        return Some(vk);
    }
    let (range, rest) = match code.strip_prefix("Key") {
        Some(letter) => (b'A'..=b'Z', letter),
        None => (b'0'..=b'9', code.strip_prefix("Digit")?),
    };
    match rest.as_bytes() {
        [one] if range.contains(one) => Some(u32::from(*one)),
        _ => None,
    }
}
type Keyed = Vec<(u32, AppKey)>;
static APP_KEYS: std::sync::Mutex<Vec<(String, Keyed)>> = std::sync::Mutex::new(Vec::new());
fn hand_keys(window: &str, keys: Vec<AppKey>) {
    let keys = keys
        .into_iter()
        .filter(AppKey::chorded)
        .filter_map(|one| Some((vk_of_code(&one.code)?, one)))
        .collect();
    let mut all = APP_KEYS.held();
    all.retain(|(one, _)| one != window);
    all.push((window.to_owned(), keys));
}
pub fn app_key(window: &str, press: Press, unused: bool) -> Option<Pressed> {
    if press.altgr || !press.down {
        return None;
    }
    let all = APP_KEYS.held();
    let (_, keys) = all.iter().find(|(one, _)| one == window)?;
    let mut keys = keys.iter().filter(|(_, one)| one.extension.is_none());
    let (_, one) = keys.find(|(vk, one)| one.yields == unused && one.heard(*vk, press))?;
    Some(Pressed {
        key: one.key.clone().into(),
        code: one.code.clone().into(),
        held: press.held,
        meta: press.meta,
        repeat: press.repeat,
        down: true,
    })
}
pub fn extension_key(window: &str, press: Press) -> Option<ExtensionKey> {
    if !press.down {
        return None;
    }
    let all = APP_KEYS.held();
    let (_, keys) = all.iter().find(|(one, _)| one == window)?;
    let heard = keys.iter().filter(|(vk, one)| one.heard(*vk, press));
    heard.min_by_key(|(_, one)| one.extension.is_some())?.1.extension.clone()
}
#[tauri::command(async)]
pub fn web_keys_app(window: tauri::Window, keys: Vec<AppKey>) {
    hand_keys(window.label(), keys);
}
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn page_took_focus(mode: u8, detail: u8) -> bool {
    !matches!(mode, 1 | 2) && !matches!(detail, 5..=7)
}
#[cfg(target_os = "linux")]
pub use x11::{button_down, focus_in, focus_to, follow, page_in_front};

#[cfg(not(target_os = "linux"))]
pub fn follow(_webview: &tauri::webview::PlatformWebview, _app: &tauri::AppHandle) {}
#[cfg(not(target_os = "linux"))]
pub fn focus_to(_page: u32, _time: u32) -> bool {
    true
}
#[cfg(target_os = "linux")]
mod x11 {
    use std::sync::{Arc, OnceLock};

    use tauri::AppHandle;
    use x11rb::connection::Connection as _;
    use x11rb::protocol::xinput::{self, ConnectionExt as _, Device, XIEventMask};
    use x11rb::protocol::xproto::{
        AtomEnum, ChangeWindowAttributesAux, ConnectionExt as _, EventMask, InputFocus, KeyButMask,
        Window,
    };
    use x11rb::protocol::Event;
    use x11rb::rust_connection::RustConnection;

    use super::page_took_focus;

    fn leads(own: &[u32], focused: &[u32], active: Option<u32>) -> bool {
        match focused.last() {
            Some(top) => own.last() == Some(top),
            None => active.is_none_or(|active| own.contains(&active)),
        }
    }
    struct Heard {
        x: RustConnection,
        root: Window,
    }
    static HEARD: OnceLock<Option<Arc<Heard>>> = OnceLock::new();
    impl Heard {
        fn follow(&self, webview: u32) {
            let focus = ChangeWindowAttributesAux::new().event_mask(EventMask::FOCUS_CHANGE);
            let _ = self.x.change_window_attributes(webview, &focus);
            let _ = self.x.flush();
        }
        fn around(&self, inner: u32) -> Vec<u32> {
            let above = |at: &u32| {
                let tree = self.x.query_tree(*at).ok()?.reply().ok()?;
                (tree.parent != 0 && tree.parent != tree.root).then_some(tree.parent)
            };
            std::iter::successors(Some(inner), above).take(16).collect()
        }
        fn under_pointer(&self) -> Vec<u32> {
            let inside = |at: &u32| {
                Some(self.x.query_pointer(*at).ok()?.reply().ok()?.child).filter(|one| *one != 0)
            };
            std::iter::successors(Some(self.root), inside).take(16).collect()
        }
        fn focus(&self) -> Option<u32> {
            Some(self.x.get_input_focus().ok()?.reply().ok()?.focus)
        }
        fn holder(&self, pages: &[u32]) -> Option<u32> {
            self.around(self.focus()?).into_iter().find(|at| pages.contains(at))
        }
        fn active(&self) -> Option<u32> {
            let name = self.x.intern_atom(true, b"_NET_ACTIVE_WINDOW").ok()?.reply().ok()?.atom;
            let asked = self.x.get_property(false, self.root, name, AtomEnum::WINDOW, 0, 1).ok()?;
            asked.reply().ok()?.value32()?.next()
        }
        fn in_front(&self, page: u32) -> bool {
            let nowhere = [InputFocus::NONE, InputFocus::POINTER_ROOT].map(u32::from);
            self.focus().is_some_and(|focus| {
                let (focused, active) = if nowhere.contains(&focus) || focus == self.root {
                    (Vec::new(), self.active())
                } else {
                    (self.around(focus), None)
                };
                leads(&self.around(page), &focused, active)
            })
        }
        fn hear(&self, app: &AppHandle) {
            while let Ok(event) = self.x.wait_for_event() {
                match event {
                    Event::XinputRawButtonPress(press) if !matches!(press.detail, 4..=7) => {
                        crate::keyboard::x11_pressed(app, &self.under_pointer());
                    }
                    Event::FocusIn(focus) | Event::FocusOut(focus)
                        if page_took_focus(u8::from(focus.mode), u8::from(focus.detail)) =>
                    {
                        let here = matches!(event, Event::FocusIn(_));
                        crate::keyboard::x11_moved(app, focus.event, here);
                    }
                    _ => {}
                }
            }
        }
    }
    fn heard(app: &AppHandle) -> Option<Arc<Heard>> {
        HEARD
            .get_or_init(|| {
                let (x, _) = x11rb::connect(None)
                    .map_err(|error| eprintln!("web keys: no X server to hear: {error}"))
                    .ok()?;
                let root = x.setup().roots.first()?.root;
                x.xinput_xi_query_version(2, 2).ok()?.reply().ok()?;
                let presses = xinput::EventMask {
                    deviceid: Device::ALL_MASTER.into(),
                    mask: vec![XIEventMask::RAW_BUTTON_PRESS],
                };
                let _ = x.xinput_xi_select_events(root, &[presses]);
                let heard = Arc::new(Heard { x, root });
                let (hearing, app) = (heard.clone(), app.clone());
                orden_base::lane::aside(move || hearing.hear(&app));
                Some(heard)
            })
            .clone()
    }
    pub fn focus_in(pages: &[u32]) -> Option<u32> {
        HEARD.get()?.as_ref()?.holder(pages)
    }
    pub fn page_in_front(page: u64) -> bool {
        let heard = HEARD.get().and_then(Option::as_ref);
        u32::try_from(page).is_ok_and(|page| heard.is_none_or(|heard| heard.in_front(page)))
    }
    pub fn button_down() -> bool {
        let buttons = KeyButMask::BUTTON1 | KeyButMask::BUTTON2 | KeyButMask::BUTTON3;
        let asked = || {
            let heard = HEARD.get()?.as_ref()?;
            heard.x.query_pointer(heard.root).ok()?.reply().ok()
        };
        asked().is_some_and(|said| said.mask.intersects(buttons))
    }
    pub fn focus_to(page: u32, time: u32) -> bool {
        let Some(Some(heard)) = HEARD.get() else {
            return false;
        };
        let tree = heard.x.query_tree(page).ok().and_then(|asked| asked.reply().ok());
        let typed_in = tree.and_then(|tree| tree.children.last().copied()).unwrap_or(page);
        let given = heard.x.set_input_focus(InputFocus::PARENT, typed_in, time);
        given.is_ok_and(|given| given.check().is_ok())
    }
    pub fn follow(webview: &tauri::webview::PlatformWebview, app: &AppHandle) {
        if let (Some(page), Some(heard)) = (crate::host::x11_page(webview), heard(app)) {
            heard.follow(page);
        }
    }
    #[cfg(test)]
    mod tests {
        use super::leads;

        #[test]
        fn a_window_is_in_front_while_it_has_the_keyboard_or_nothing_has_and_the_desktop_says_so() {
            let (own, frame, other) = ([3, 2, 1], 1, 9);
            assert!(leads(&own, &[4, 2, frame], Some(other)));
            assert!(!leads(&own, &[8, other], Some(2)));
            assert!(leads(&own, &[], Some(2)));
            assert!(!leads(&own, &[], Some(0)));
            assert!(!leads(&own, &[], Some(other)));
            assert!(leads(&own, &[], None));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{
        app_key, extension_key, hand_keys, page_took_focus, told, vk_of_code, AppKey, ExtensionKey,
        Held, Press,
    };

    const ALT: Held = Held { ctrl: false, shift: false, alt: true };
    const SHIFT: Held = Held { ctrl: false, shift: true, alt: false };
    #[test]
    fn alt_held_over_a_page_is_told_and_a_modifier_let_go_of_too() {
        let said = |vk, held, down, repeat| {
            told(Press { vk, held, repeat, down, ..Press::default() }).map(|one| one.key)
        };
        for (vk, held, down, repeat, key) in [
            (0x12, ALT, true, false, Some("Alt")),
            (0x12, ALT, true, true, None),
            (0x12, Held { shift: true, ..ALT }, true, false, None),
            (0x12, Held { ctrl: true, ..ALT }, true, false, None),
            (0x44, ALT, true, false, Some("Unidentified")),
            (0x44, Held::default(), true, false, None),
            (0x12, Held::default(), false, false, Some("Alt")),
            (0x11, Held::default(), false, false, Some("Control")),
            (0x44, Held::default(), false, false, None),
        ] {
            assert_eq!(said(vk, held, down, repeat).as_deref(), key, "{vk:#x} {held:?} {down}");
        }
    }
    #[test]
    fn a_page_takes_the_keyboard_on_a_real_focus_in_only() {
        for mode in [0, 3] {
            for detail in 0..=4 {
                assert!(page_took_focus(mode, detail), "mode {mode}, detail {detail}");
            }
        }
        assert!(!page_took_focus(1, 3));
        assert!(!page_took_focus(2, 3));
        for detail in 5..=7 {
            assert!(!page_took_focus(0, detail));
        }
    }
    const CTRL: Held = Held { ctrl: true, shift: false, alt: false };
    fn held(ctrl: bool, shift: bool, alt: bool) -> Held {
        Held { ctrl, shift, alt }
    }
    fn app_key_of(key: &str, code: &str, held: Held, meta: bool) -> AppKey {
        AppKey { key: key.into(), code: code.into(), held, meta, yields: false, extension: None }
    }
    fn press(vk: u32, held: Held, meta: bool) -> Press {
        Press { vk, held, meta, down: true, ..Press::default() }
    }
    #[test]
    fn a_key_the_app_shares_with_pages_is_taken_only_once_the_page_left_it_unused() {
        let shared: AppKey =
            serde_json::from_str(r#"{"key":"b","code":"KeyB","ctrl":true,"yields":true}"#)
                .expect("a key");
        hand_keys("shared-window", vec![shared, app_key_of("o", "KeyO", CTRL, false)]);
        for (vk, unused, taken) in
            [(0x42, false, false), (0x42, true, true), (0x4F, false, true), (0x4F, true, false)]
        {
            let said = app_key("shared-window", press(vk, CTRL, false), unused);
            assert_eq!(said.is_some(), taken, "{vk:#x} {unused}");
        }
    }
    #[test]
    fn an_extension_s_key_is_its_own_only_while_the_app_has_no_use_for_it() {
        let of = |code: &str, id: &str| AppKey {
            extension: Some(ExtensionKey { id: id.into(), command: "act".into() }),
            ..app_key_of("", code, CTRL, false)
        };
        let shared = AppKey { yields: true, ..app_key_of("b", "KeyB", CTRL, false) };
        let keys = vec![of("KeyK", "a"), of("KeyK", "b"), of("KeyB", "a"), shared];
        hand_keys("extension-window", keys);
        let heard = |vk| extension_key("extension-window", press(vk, CTRL, false));
        assert_eq!(heard(0x4B).map(|one| one.id), Some("a".into()));
        assert_eq!(heard(0x42), None);
        assert_eq!(app_key("extension-window", press(0x4B, CTRL, false), false), None);
    }
    #[test]
    fn every_key_of_the_app_s_table_is_taken_from_a_page_and_said_as_the_app_names_it() {
        let none = Held::default();
        hand_keys(
            "keys-window",
            vec![
                app_key_of("o", "KeyO", CTRL, false),
                app_key_of("p", "KeyP", held(true, true, false), false),
                app_key_of("ArrowDown", "ArrowDown", held(true, false, true), false),
                app_key_of("1", "Digit1", none, true),
                app_key_of("F11", "F11", SHIFT, false),
                app_key_of("Tab", "Tab", CTRL, false),
                app_key_of(",", "Comma", held(true, true, false), false),
                app_key_of("e", "KeyE", none, false),
                app_key_of("Shift Shift", "", none, false),
            ],
        );
        let heard = |vk, held, meta| {
            app_key("keys-window", press(vk, held, meta), false).map(|one| (one.key, one.code))
        };
        let named = |key: &str, code: &str| Some((key.to_owned().into(), code.to_owned().into()));
        assert_eq!(heard(0x4F, CTRL, false), named("o", "KeyO"));
        assert_eq!(heard(0x50, held(true, true, false), false), named("p", "KeyP"));
        assert_eq!(heard(0x50, CTRL, false), None);
        assert_eq!(heard(0x28, held(true, false, true), false), named("ArrowDown", "ArrowDown"));
        assert_eq!(heard(0x31, none, true), named("1", "Digit1"));
        assert_eq!(heard(0x31, SHIFT, true), named("1", "Digit1"));
        assert_eq!(heard(0x31, CTRL, false), None);
        assert_eq!(heard(0x7A, SHIFT, false), named("F11", "F11"));
        assert_eq!(heard(0x09, CTRL, false), named("Tab", "Tab"));
        assert_eq!(heard(0xBC, held(true, true, false), false), named(",", "Comma"));
        assert_eq!(heard(0x45, none, false), None);
        assert_eq!(heard(0x46, CTRL, false), None);
        assert_eq!(app_key("another-window", press(0x4F, CTRL, false), false), None);
        let altgr = Press { altgr: true, ..press(0x4F, CTRL, false) };
        assert_eq!(app_key("keys-window", altgr, false), None);
        let again = Press { repeat: true, ..press(0x4F, CTRL, false) };
        assert!(app_key("keys-window", again, false).is_some_and(|one| one.repeat && one.down));
        let full = app_key("keys-window", press(0x7A, SHIFT, false), false);
        assert!(full.is_some_and(|one| one.keeps_page() && one.held.shift));
        let said = serde_json::to_value(app_key("keys-window", press(0x31, none, true), false))
            .expect("a key");
        assert_eq!(said["meta"], true);
        assert_eq!(said["ctrl"], false);
        let asked: AppKey =
            serde_json::from_str(r#"{"key":"o","code":"KeyO","ctrl":true}"#).expect("a key");
        assert_eq!(asked, app_key_of("o", "KeyO", CTRL, false));
        hand_keys("keys-window", Vec::new());
        assert_eq!(heard(0x4F, CTRL, false), None);
    }
    #[test]
    fn a_key_s_code_names_the_key_the_engine_reports() {
        for (code, vk) in [
            ("KeyA", Some(0x41)),
            ("KeyZ", Some(0x5A)),
            ("Digit0", Some(0x30)),
            ("Digit9", Some(0x39)),
            ("F1", Some(0x70)),
            ("F11", Some(0x7A)),
            ("F24", Some(0x87)),
            ("ArrowLeft", Some(0x25)),
            ("PageDown", Some(0x22)),
            ("Slash", Some(0xBF)),
            ("BracketRight", Some(0xDD)),
            ("F25", None),
            ("F0", None),
            ("Keya", None),
            ("KeyAB", None),
            ("Digit10", None),
            ("", None),
        ] {
            assert_eq!(vk_of_code(code), vk, "{code}");
        }
    }
}
