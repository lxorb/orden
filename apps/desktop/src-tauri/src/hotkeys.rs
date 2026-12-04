use orden_base::Held as _;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
#[cfg(any(not(feature = "electron"), target_os = "linux"))]
use std::sync::OnceLock;

use serde::Serialize;
use tauri::{AppHandle, Emitter as _};

#[cfg(any(target_os = "macos", test))]
mod layout;
#[cfg(target_os = "linux")]
mod portal;
#[cfg(any(target_os = "linux", test))]
mod trigger;

const EVENT: &str = "orden://global-keys";
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Which {
    QuickAdd,
    StopAgents,
}
impl Which {
    const ALL: [Self; 2] = [Self::QuickAdd, Self::StopAgents];
    fn id(self) -> &'static str {
        match self {
            Self::QuickAdd => "app.quick-add",
            Self::StopAgents => "agents.stop",
        }
    }
    fn flag(self) -> &'static str {
        match self {
            Self::QuickAdd => "--quick-add",
            Self::StopAgents => "--stop-agents",
        }
    }
    pub fn asked_by<A: AsRef<std::ffi::OsStr>>(argv: &[A]) -> Vec<Self> {
        Self::ALL
            .into_iter()
            .filter(|which| argv.iter().skip(1).any(|one| one.as_ref() == which.flag()))
            .collect()
    }
    pub fn is_flag(arg: &str) -> bool {
        Self::ALL.iter().any(|which| which.flag() == arg)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Reach {
    System,
    Portal,
    #[cfg_attr(
        not(target_os = "linux"),
        allow(dead_code, reason = "only a Wayland session goes without")
    )]
    None,
}
#[derive(Clone, Debug, Serialize)]
pub struct Keys {
    reach: Reach,
    change: bool,
    held: BTreeMap<&'static str, String>,
    refused: Vec<&'static str>,
    run: String,
}
struct State {
    #[cfg_attr(
        not(target_os = "linux"),
        allow(dead_code, reason = "only the portal binds every key at once")
    )]
    wanted: BTreeMap<Which, String>,
    held: BTreeMap<Which, String>,
    placed: BTreeMap<Which, String>,
    refused: BTreeSet<Which>,
    reach: Option<Reach>,
    change: bool,
}
static HELD: Mutex<State> = Mutex::new(State {
    wanted: BTreeMap::new(),
    held: BTreeMap::new(),
    placed: BTreeMap::new(),
    refused: BTreeSet::new(),
    reach: None,
    change: false,
});
fn with_state<T>(on_held: impl FnOnce(&mut State) -> T) -> T {
    on_held(&mut HELD.held())
}
pub fn hold(app: &AppHandle, which: Which, key: Option<String>) -> Option<String> {
    let key = key.filter(|key| !key.trim().is_empty() && allowed(key, cfg!(target_os = "macos")));
    #[cfg(target_os = "linux")]
    if orden_base::linux::wayland_session() {
        return by_portal(app, which, key);
    }
    by_plugin(app, which, key)
}
#[cfg(target_os = "linux")]
fn by_portal(app: &AppHandle, which: Which, key: Option<String>) -> Option<String> {
    let changed = with_state(|held| {
        let was = held.wanted.get(&which).cloned();
        if was == key {
            return None;
        }
        match key {
            Some(key) => held.wanted.insert(which, key),
            None => held.wanted.remove(&which),
        };
        Some(held.wanted.clone())
    });
    if let Some(wanted) = changed {
        portal::want_keys(app, wanted);
    }
    with_state(|held| held.held.get(&which).cloned())
}
fn by_plugin(app: &AppHandle, which: Which, key: Option<String>) -> Option<String> {
    #[cfg(all(target_os = "macos", not(feature = "electron")))]
    watch_layout(app);
    let old = with_state(|held| held.held.get(&which).cloned());
    if old.is_some() && old == key {
        return old;
    }
    let asked = key.is_some();
    if let Some(old) = with_state(|held| held.placed.remove(&which)) {
        unregister(app, &old);
    }
    let now = key.filter(|key| put(app, which, placed_here(key)));
    with_state(|held| settled(held, which, asked, now.clone()));
    told_page(app);
    now
}
fn put(app: &AppHandle, which: Which, placed: String) -> bool {
    let held = register(app, which, &placed);
    if held {
        with_state(|state| state.placed.insert(which, placed));
    }
    held
}
#[cfg(any(not(feature = "electron"), target_os = "linux"))]
fn register(app: &AppHandle, which: Which, placed: &str) -> bool {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt as _, ShortcutState};

    plugin_added(app)
        && app
            .global_shortcut()
            .on_shortcut(placed, move |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    pressed(app, which, None);
                }
            })
            .is_ok()
}
#[cfg(any(not(feature = "electron"), target_os = "linux"))]
fn unregister(app: &AppHandle, placed: &str) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt as _;

    let _ = app.global_shortcut().unregister(placed);
}
#[cfg(all(feature = "electron", not(target_os = "linux")))]
fn register(_app: &AppHandle, _which: Which, placed: &str) -> bool {
    use tauri_plugin_global_shortcut as _;

    crate::engine::shell()
        .and_then(|shell| shell.hotkey(placed.to_owned(), true))
        .unwrap_or_default()
}
#[cfg(all(feature = "electron", not(target_os = "linux")))]
fn unregister(_app: &AppHandle, placed: &str) {
    let _ = crate::engine::shell().and_then(|shell| shell.hotkey(placed.to_owned(), false));
}
#[cfg(feature = "electron")]
pub fn shell_pressed(app: &AppHandle, accelerator: &str) {
    let which = with_state(|state| {
        state
            .placed
            .iter()
            .find(|(_, placed)| placed.as_str() == accelerator)
            .map(|(which, _)| *which)
    });
    if let Some(which) = which {
        pressed(app, which, None);
    }
}
#[cfg(any(target_os = "macos", test))]
fn moved(state: &State, place: impl Fn(&str) -> String) -> Vec<(Which, String, String)> {
    state
        .held
        .iter()
        .filter_map(|(which, key)| {
            let old = state.placed.get(which)?;
            let new = place(key);
            (new != *old).then(|| (*which, old.clone(), new))
        })
        .collect()
}
#[cfg(all(target_os = "macos", feature = "electron"))]
pub fn code_of(letter: char) -> u16 {
    layout::code_of(letter)
}
#[cfg(all(target_os = "macos", not(feature = "electron")))]
fn watch_layout(app: &AppHandle) {
    use tauri::Manager as _;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    if APP.set(app.clone()).is_ok() {
        layout::watch(|| {
            if let Some(app) = APP.get() {
                let _ = app.run_on_main_thread(|| {
                    if let Some(app) = APP.get() {
                        layout_changed(app);
                    }
                });
            }
        });
    }
}
#[cfg(target_os = "macos")]
pub fn layout_changed(app: &AppHandle) {
    for (which, old, new) in with_state(|state| moved(state, placed_here)) {
        unregister(app, &old);
        with_state(|state| state.placed.remove(&which));
        if !put(app, which, new) {
            with_state(|state| settled(state, which, true, None));
        }
    }
    told_page(app);
}
fn placed_here(key: &str) -> String {
    #[cfg(target_os = "macos")]
    {
        layout::placed_here(key)
    }
    #[cfg(not(target_os = "macos"))]
    {
        key.to_owned()
    }
}
fn settled(state: &mut State, which: Which, asked: bool, now: Option<String>) {
    state.reach = Some(Reach::System);
    if let Some(now) = now {
        state.held.insert(which, now);
        state.refused.remove(&which);
    } else {
        state.held.remove(&which);
        if asked {
            state.refused.insert(which);
        } else {
            state.refused.remove(&which);
        }
    }
}
fn allowed(accelerator: &str, mac: bool) -> bool {
    mac || !accelerator.split('+').any(|part| {
        ["super", "meta", "win", "command", "cmd", "logo"]
            .contains(&part.trim().to_ascii_lowercase().as_str())
    })
}
#[cfg(any(not(feature = "electron"), target_os = "linux"))]
fn plugin_added(app: &AppHandle) -> bool {
    static READY: OnceLock<bool> = OnceLock::new();
    *READY.get_or_init(|| app.plugin(tauri_plugin_global_shortcut::Builder::new().build()).is_ok())
}
pub fn pressed(app: &AppHandle, which: Which, token: Option<String>) {
    match which {
        Which::QuickAdd => crate::quick_add::bring_up(app, token),
        Which::StopAgents => {
            orden_agents::stop::stop(app);
        }
    }
}
#[cfg_attr(
    not(target_os = "linux"),
    allow(dead_code, reason = "only a Wayland session asks a portal")
)]
fn reached(app: &AppHandle, reach: Reach, change: bool) {
    with_state(|held| {
        held.reach = Some(reach);
        held.change = change;
    });
    told_page(app);
}
#[cfg_attr(
    not(target_os = "linux"),
    allow(dead_code, reason = "only a Wayland session asks a portal")
)]
fn bound(app: &AppHandle, now: BTreeMap<Which, String>, refused: BTreeSet<Which>) {
    with_state(|held| {
        held.held = now;
        held.refused = refused;
    });
    told_page(app);
}
#[cfg_attr(
    not(target_os = "linux"),
    allow(dead_code, reason = "only a Wayland session asks a portal")
)]
fn changed(app: &AppHandle, shown: BTreeMap<Which, String>) {
    with_state(|held| {
        for (which, said) in shown {
            if let Some(now) = held.held.get_mut(&which) {
                *now = said;
            }
        }
    });
    told_page(app);
}
fn told_page(app: &AppHandle) {
    let _ = app.emit(EVENT, keys_now());
}
fn keys_now() -> Keys {
    with_state(|held| Keys {
        reach: held.reach.unwrap_or(if wayland() { Reach::Portal } else { Reach::System }),
        change: held.change,
        held: held.held.iter().map(|(which, said)| (which.id(), said.clone())).collect(),
        refused: held.refused.iter().map(|which| which.id()).collect(),
        run: started_by(
            std::env::var("FLATPAK_ID").ok(),
            std::env::var("APPIMAGE").ok(),
            std::env::var("SNAP_NAME").ok(),
            std::env::args_os().next().map(|first| first.to_string_lossy().into_owned()),
        ),
    })
}
fn wayland() -> bool {
    #[cfg(target_os = "linux")]
    {
        orden_base::linux::wayland_session()
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}
fn started_by(
    flatpak: Option<String>,
    appimage: Option<String>,
    snap: Option<String>,
    first: Option<String>,
) -> String {
    if let Some(id) = flatpak.filter(|id| !id.is_empty()) {
        return format!("flatpak run {id}");
    }
    if let Some(path) = appimage.filter(|path| !path.is_empty()) {
        return path;
    }
    if let Some(name) = snap.filter(|name| !name.is_empty()) {
        return name;
    }
    first
        .as_deref()
        .and_then(|first| std::path::Path::new(first).file_name())
        .map_or_else(|| "orden".to_owned(), |name| name.to_string_lossy().into_owned())
}
#[tauri::command]
pub fn global_keys(app: AppHandle) -> Keys {
    #[cfg(target_os = "linux")]
    if orden_base::linux::wayland_session() {
        portal::wake(&app);
    }
    let _ = &app;
    keys_now()
}
#[tauri::command]
pub fn global_keys_change(app: AppHandle) {
    #[cfg(target_os = "linux")]
    if orden_base::linux::wayland_session() {
        portal::reconfigure(&app);
    }
    let _ = app;
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_line_presses_the_keys_it_names() {
        let argv: Vec<String> = ["orden", "--quick-add"].map(String::from).into();
        assert_eq!(Which::asked_by(&argv), vec![Which::QuickAdd]);
        let argv: Vec<String> = ["orden", "--stop-agents", "--quick-add"].map(String::from).into();
        assert_eq!(Which::asked_by(&argv), vec![Which::QuickAdd, Which::StopAgents]);
        let argv: Vec<String> = ["--quick-add"].map(String::from).into();
        assert!(Which::asked_by(&argv).is_empty());
        assert!(Which::is_flag("--stop-agents"));
        assert!(!Which::is_flag("https://orden.so"));
    }
    #[test]
    fn the_command_is_the_one_this_install_is_started_by() {
        let some = |text: &str| Some(text.to_owned());
        assert_eq!(
            started_by(some("so.orden.Orden"), None, None, some("/app/bin/orden")),
            "flatpak run so.orden.Orden"
        );
        assert_eq!(
            started_by(None, some("/home/e/Orden.AppImage"), None, some("/tmp/.mount/orden")),
            "/home/e/Orden.AppImage"
        );
        assert_eq!(started_by(None, None, some("orden"), some("/snap/x/orden")), "orden");
        assert_eq!(started_by(None, None, None, some("/usr/bin/orden")), "orden");
        assert_eq!(started_by(None, None, None, some("orden")), "orden");
        assert_eq!(started_by(None, None, None, None), "orden");
    }
    #[test]
    fn the_windows_key_is_never_held_outside_a_mac() {
        assert!(!allowed("Super+Space", false));
        assert!(!allowed("Control+Super+Alt+K", false));
        assert!(!allowed("Meta+Q", false));
        assert!(allowed("Control+Alt+Space", false));
        assert!(allowed("Control+Super+Alt+K", true));
    }
    #[test]
    fn a_key_the_system_turns_down_is_told_as_refused_until_another_is_held() {
        let mut state = State {
            wanted: BTreeMap::new(),
            held: BTreeMap::new(),
            placed: BTreeMap::new(),
            refused: BTreeSet::new(),
            reach: None,
            change: false,
        };
        settled(&mut state, Which::QuickAdd, true, None);
        assert!(state.refused.contains(&Which::QuickAdd));
        assert!(!state.held.contains_key(&Which::QuickAdd));
        settled(&mut state, Which::QuickAdd, true, Some("Control+Alt+K".to_owned()));
        assert!(state.refused.is_empty());
        assert_eq!(state.held.get(&Which::QuickAdd).map(String::as_str), Some("Control+Alt+K"));
        settled(&mut state, Which::QuickAdd, true, None);
        settled(&mut state, Which::QuickAdd, false, None);
        assert!(state.refused.is_empty());
        assert!(state.held.is_empty());
    }
    #[test]
    fn a_new_layout_moves_only_the_keys_it_types_elsewhere() {
        let mut state = State {
            wanted: BTreeMap::new(),
            held: BTreeMap::new(),
            placed: BTreeMap::new(),
            refused: BTreeSet::new(),
            reach: None,
            change: false,
        };
        state.held.insert(Which::QuickAdd, "Control+Alt+T".to_owned());
        state.placed.insert(Which::QuickAdd, "Control+Alt+T".to_owned());
        state.held.insert(Which::StopAgents, "Control+Alt+Space".to_owned());
        state.placed.insert(Which::StopAgents, "Control+Alt+Space".to_owned());
        let colemak = |key: &str| key.replace("+T", "+KeyF");
        assert_eq!(
            moved(&state, colemak),
            [(Which::QuickAdd, "Control+Alt+T".to_owned(), "Control+Alt+KeyF".to_owned())]
        );
        state.placed.insert(Which::QuickAdd, "Control+Alt+KeyF".to_owned());
        assert!(moved(&state, colemak).is_empty());
        assert_eq!(
            moved(&state, str::to_owned),
            [(Which::QuickAdd, "Control+Alt+KeyF".to_owned(), "Control+Alt+T".to_owned())]
        );
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_layout_without_latin_letters_holds_a_key_where_its_letter_sits_on_a_us_board() {
        use global_hotkey::hotkey::Code;
        use global_hotkey::x11_place::keycode_in;

        let cyrillic: Vec<u32> =
            (8..=255_u32).flat_map(|code| [0x6c0 + code % 32, 0x6e0 + code % 32]).collect();
        assert_eq!(keycode_in(&cyrillic, 2, 8, 0x54, Code::KeyT), Some(28));
        assert_eq!(keycode_in(&cyrillic, 2, 8, 0x4b, Code::KeyK), Some(45));
        let mut colemak = cyrillic.clone();
        colemak[(41 - 8) * 2] = 0x74;
        colemak[(41 - 8) * 2 + 1] = 0x54;
        assert_eq!(keycode_in(&colemak, 2, 8, 0x54, Code::KeyT), Some(41));
        let mut us_and_cyrillic: Vec<u32> =
            (8..=255_u32).flat_map(|code| [0, 0, 0x6c0 + code % 32, 0x6e0 + code % 32]).collect();
        us_and_cyrillic[(28 - 8) * 4] = 0x74;
        us_and_cyrillic[(28 - 8) * 4 + 1] = 0x54;
        assert_eq!(keycode_in(&us_and_cyrillic, 4, 8, 0x54, Code::KeyT), Some(28));
        assert_eq!(keycode_in(&cyrillic, 2, 8, 0xffc2, Code::F5), None);
    }
    #[test]
    fn the_page_knows_each_key_by_the_registry_id() {
        assert_eq!(Which::QuickAdd.id(), "app.quick-add");
        assert_eq!(Which::StopAgents.id(), "agents.stop");
    }
}
