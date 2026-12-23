use orden_base::Held as _;
use std::sync::{LazyLock, Mutex};

use x11rb::connection::Connection as _;
use x11rb::properties::WmClass;
use x11rb::protocol::screensaver::ConnectionExt as _;
use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _, Window};
use x11rb::rust_connection::RustConnection;

use crate::presence::Input;

struct X {
    connection: RustConnection,
    root: Window,
    active: u32,
    pid: u32,
}
static X: LazyLock<Mutex<Option<X>>> = LazyLock::new(|| Mutex::new(opened()));
fn opened() -> Option<X> {
    std::env::var_os("DISPLAY")?;
    let (connection, screen) = x11rb::connect(None).ok()?;
    let root = connection.setup().roots.get(screen)?.root;
    let atom = |name: &[u8]| Some(connection.intern_atom(false, name).ok()?.reply().ok()?.atom);
    let active = atom(b"_NET_ACTIVE_WINDOW")?;
    let pid = atom(b"_NET_WM_PID")?;
    Some(X { connection, root, active, pid })
}
fn asked<T>(ask: impl Fn(&X) -> Option<T>) -> Option<T> {
    let mut held = X.held();
    let found = held.as_ref().and_then(&ask);
    if found.is_none() && held.as_ref().is_none_or(|x| x.connection.flush().is_err()) {
        *held = opened();
    }
    found
}
fn number(x: &X, of: Window, name: u32, kind: AtomEnum) -> Option<u32> {
    let said = x.connection.get_property(false, of, name, kind, 0, 1).ok()?.reply().ok()?;
    let mut words = said.value32()?;
    words.next()
}
fn active(x: &X) -> Option<Window> {
    number(x, x.root, x.active, AtomEnum::WINDOW).filter(|one| *one != 0)
}
pub fn front_window() -> Option<(String, Option<u32>)> {
    asked(|x| {
        let window = active(x)?;
        let said = WmClass::get(&x.connection, window).ok()?.reply().ok()??;
        let named = [said.class(), said.instance()].into_iter().find(|one| !one.is_empty())?;
        let pid = number(x, window, x.pid, AtomEnum::CARDINAL);
        Some((String::from_utf8_lossy(named).into_owned(), pid))
    })
}
pub fn input() -> Option<Input> {
    asked(|x| {
        let idle_ms =
            x.connection.screensaver_query_info(x.root).ok()?.reply().ok()?.ms_since_user_input;
        let front = active(x).and_then(|window| number(x, window, x.pid, AtomEnum::CARDINAL));
        Some(Input { idle_ms: u64::from(idle_ms), front: front == Some(std::process::id()) })
    })
}
