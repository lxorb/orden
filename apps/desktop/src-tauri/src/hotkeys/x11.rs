use orden_base::Held as _;
use std::sync::{Mutex, OnceLock};

use tauri::AppHandle;
use x11rb::connection::Connection as _;
use x11rb::protocol::xkb::{BoolCtrl, ConnectionExt as _, PerClientFlag, ID};
use x11rb::protocol::xproto::{ConnectionExt as _, GrabMode, KeyButMask, Keycode, ModMask, Window};
use x11rb::protocol::Event;
use x11rb::rust_connection::RustConnection;

use super::trigger::{self, Combination, Key};
use super::Which;

fn with_locks(modifiers: ModMask) -> [ModMask; 4] {
    let (numbers, capitals) = (modifiers | ModMask::M2, modifiers | ModMask::LOCK);
    [modifiers, numbers, capitals, numbers | capitals]
}
struct Grab {
    which: Which,
    key: Keycode,
    modifiers: ModMask,
    down: bool,
}
struct X {
    connection: RustConnection,
    root: Window,
    grabs: Mutex<Vec<Grab>>,
}
static X: OnceLock<Option<X>> = OnceLock::new();
fn opened(app: &AppHandle) -> Option<&'static X> {
    let mut first = false;
    let x = X.get_or_init(|| {
        first = true;
        X::open()
    });
    let x = x.as_ref()?;
    if first {
        let app = app.clone();
        orden_base::lane::aside(move || {
            while let Ok(event) = x.connection.wait_for_event() {
                if let Some(which) = x.heard(&event) {
                    super::pressed(&app, which);
                }
            }
        });
    }
    Some(x)
}
pub fn hold(app: &AppHandle, which: Which, accelerator: &str) -> bool {
    let held = || opened(app)?.hold(which, &trigger::read(accelerator)?);
    held().is_some()
}
pub fn let_go(which: Which) {
    if let Some(Some(x)) = X.get() {
        x.let_go(which);
    }
}
impl X {
    fn open() -> Option<Self> {
        let (connection, screen) = x11rb::connect(None).ok()?;
        let repeat = PerClientFlag::DETECTABLE_AUTO_REPEAT;
        let none = BoolCtrl::default();
        connection.xkb_use_extension(1, 0).ok()?.reply().ok()?;
        connection
            .xkb_per_client_flags(ID::USE_CORE_KBD.into(), repeat, repeat, none, none, none)
            .ok()?
            .reply()
            .ok()?;
        let root = connection.setup().roots.get(screen)?.root;
        Some(Self { connection, root, grabs: Mutex::default() })
    }
    fn hold(&self, which: Which, asked: &Combination) -> Option<()> {
        let setup = self.connection.setup();
        let (first, last) = (setup.min_keycode, setup.max_keycode);
        let layout =
            self.connection.get_keyboard_mapping(first, last - first + 1).ok()?.reply().ok()?;
        let per_key = usize::from(layout.keysyms_per_keycode);
        let key = keycode_in(&layout.keysyms, per_key, first, &asked.key)?;
        let modifiers = [ModMask::CONTROL, ModMask::M4, ModMask::M1, ModMask::SHIFT]
            .into_iter()
            .zip(asked.held)
            .filter(|(_, held)| *held)
            .fold(ModMask::default(), |all, (one, _)| all | one);
        let mut grabs = self.grabs.held();
        if grabs.iter().any(|one| (one.key, one.modifiers) == (key, modifiers)) {
            return None;
        }
        let mode = GrabMode::ASYNC;
        let grab = |all| {
            self.connection.grab_key(false, self.root, all, key, mode, mode).ok()?.check().ok()
        };
        if with_locks(modifiers).into_iter().any(|all| grab(all).is_none()) {
            self.ungrab(key, modifiers);
            return None;
        }
        grabs.push(Grab { which, key, modifiers, down: false });
        Some(())
    }
    fn let_go(&self, which: Which) {
        self.grabs.held().retain(|one| {
            if one.which == which {
                self.ungrab(one.key, one.modifiers);
            }
            one.which != which
        });
    }
    fn ungrab(&self, key: Keycode, modifiers: ModMask) {
        for all in with_locks(modifiers) {
            let _ = self.connection.ungrab_key(key, self.root, all);
        }
        let _ = self.connection.flush();
    }
    fn heard(&self, event: &Event) -> Option<Which> {
        let (key, down) = match event {
            Event::KeyPress(key) => (key, true),
            Event::KeyRelease(key) => (key, false),
            _ => return None,
        };
        let asked = KeyButMask::CONTROL | KeyButMask::SHIFT | KeyButMask::MOD4 | KeyButMask::MOD1;
        let modifiers = ModMask::from((key.state & asked).bits());
        let mut grabs = self.grabs.held();
        let of_key = grabs.iter_mut().filter(|one| one.key == key.detail);
        if !down {
            of_key.for_each(|one| one.down = false);
            return None;
        }
        let one = of_key.into_iter().find(|one| one.modifiers == modifiers)?;
        (!std::mem::replace(&mut one.down, true)).then_some(one.which)
    }
}
fn keycode_in(keysyms: &[u32], per_key: usize, first: Keycode, key: &Key) -> Option<Keycode> {
    let typed = (per_key > 0)
        .then(|| keysyms.chunks(per_key).position(|one| one.contains(&key.keysym)))
        .flatten();
    match typed {
        Some(at) => u8::try_from(usize::from(first) + at).ok(),
        None => key.place.map(|place| place + 8),
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_layout_without_latin_letters_holds_a_key_where_its_letter_sits_on_a_us_board() {
        let at = |keysyms: &[u32], per_key, name: &str| {
            keycode_in(keysyms, per_key, 8, &trigger::read(name).expect("a key").key)
        };
        let cyrillic: Vec<u32> =
            (8..=255_u32).flat_map(|code| [0x6c0 + code % 32, 0x6e0 + code % 32]).collect();
        assert_eq!(at(&cyrillic, 2, "T"), Some(28));
        assert_eq!(at(&cyrillic, 2, "K"), Some(45));
        let mut colemak = cyrillic.clone();
        colemak[(41 - 8) * 2] = 0x74;
        colemak[(41 - 8) * 2 + 1] = 0x54;
        assert_eq!(at(&colemak, 2, "T"), Some(41));
        let mut us_and_cyrillic: Vec<u32> =
            (8..=255_u32).flat_map(|code| [0, 0, 0x6c0 + code % 32, 0x6e0 + code % 32]).collect();
        us_and_cyrillic[(28 - 8) * 4] = 0x74;
        us_and_cyrillic[(28 - 8) * 4 + 1] = 0x54;
        assert_eq!(at(&us_and_cyrillic, 4, "T"), Some(28));
        assert_eq!(at(&cyrillic, 2, "F5"), None);
    }
}
