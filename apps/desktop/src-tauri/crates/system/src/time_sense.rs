use orden_base::Held as _;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::device;
use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sensed {
    idle_ms: Option<u64>,
    front: bool,
    app: Option<String>,
    #[serde(flatten)]
    now: device::Now,
    #[serde(flatten)]
    slow: Slow,
}
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
struct Slow {
    lid: Option<bool>,
    locked: Option<bool>,
    #[serde(flatten)]
    device: device::State,
}
static SLOW: Mutex<Option<(Instant, Slow)>> = Mutex::new(None);
const SLOW_EVERY: Duration = Duration::from_secs(30);
const LONGEST_APP: usize = 80;
#[tauri::command]
pub async fn time_sense(window: tauri::Window) -> Sensed {
    orden_base::lane::off_the_runtime(move || sensed(orden_base::labels::in_front(&window))).await
}
fn sensed(front: bool) -> Sensed {
    Sensed {
        idle_ms: crate::presence::input_idle().map(|one| one.idle_ms),
        front,
        app: platform::front_app().and_then(|(name, source)| {
            let app = app_name(&name)?;
            crate::app_icon::seen(&app, source);
            Some(app)
        }),
        now: device::now(),
        slow: kept(&SLOW, || Slow {
            lid: platform::lid(),
            locked: platform::locked(),
            device: device::state(),
        }),
    }
}
fn kept(held: &Mutex<Option<(Instant, Slow)>>, ask: impl FnOnce() -> Slow) -> Slow {
    let mut last = held.held();
    let known = match *last {
        Some((at, slow)) if at.elapsed() < SLOW_EVERY => return slow,
        Some((_, slow)) => slow,
        None => Slow::default(),
    };
    *last = Some((Instant::now(), known));
    drop(last);
    let slow = ask();
    *held.held() = Some((Instant::now(), slow));
    slow
}
fn app_name(path: &str) -> Option<String> {
    let file = path.rsplit(['/', '\\']).next().unwrap_or(path);
    let bare = file
        .strip_suffix(".exe")
        .or_else(|| file.strip_suffix(".EXE"))
        .or_else(|| file.strip_suffix(".app"))
        .unwrap_or(file);
    crate::presence::shown(bare, LONGEST_APP)
}
#[cfg(target_os = "linux")]
mod platform {
    use std::time::Duration;

    use zbus::blocking::{connection::Builder, Connection};
    use zbus::zvariant::{DynamicDeserialize, DynamicType, OwnedObjectPath, OwnedValue};

    use crate::app_icon::Source;

    pub fn lid() -> Option<bool> {
        let mut lids = std::fs::read_dir("/proc/acpi/button/lid").ok()?.flatten();
        let state = lids.find_map(|lid| std::fs::read_to_string(lid.path().join("state")).ok())?;
        Some(!state.contains("closed"))
    }
    const LOGIND: &str = "org.freedesktop.login1";
    const ANSWERS_WITHIN: Duration = Duration::from_secs(1);
    fn ask<R: for<'d> DynamicDeserialize<'d>>(
        bus: &Connection,
        name: &str,
        path: &str,
        interface: &str,
        method: &str,
        body: &(impl serde::Serialize + DynamicType),
    ) -> Option<R> {
        let said = bus.call_method(Some(name), path, Some(interface), method, body).ok()?;
        said.body().deserialize().ok()
    }
    fn property(bus: &Connection, path: &str, interface: &str, name: &str) -> Option<OwnedValue> {
        ask(bus, LOGIND, path, "org.freedesktop.DBus.Properties", "Get", &(interface, name))
    }
    fn own_session(bus: &Connection) -> Option<String> {
        let id = std::env::var("XDG_SESSION_ID").ok()?;
        let manager = "org.freedesktop.login1.Manager";
        let path: OwnedObjectPath =
            ask(bus, LOGIND, "/org/freedesktop/login1", manager, "GetSession", &(id,))?;
        Some(path.as_str().to_owned())
    }
    fn display_session(bus: &Connection) -> Option<String> {
        let shown = property(
            bus,
            "/org/freedesktop/login1/user/self",
            "org.freedesktop.login1.User",
            "Display",
        )?;
        let (_, path): (String, OwnedObjectPath) = shown.try_into().ok()?;
        (path.as_str() != "/").then(|| path.as_str().to_owned())
    }
    fn locked_hint(bus: &Connection, path: &str) -> Option<bool> {
        bool::try_from(property(bus, path, "org.freedesktop.login1.Session", "LockedHint")?).ok()
    }
    fn logind_locked() -> Option<bool> {
        let bus = Builder::system().ok()?.method_timeout(ANSWERS_WITHIN).build().ok()?;
        [own_session(&bus), display_session(&bus)]
            .into_iter()
            .flatten()
            .chain(std::iter::once("/org/freedesktop/login1/session/auto".to_owned()))
            .find_map(|path| locked_hint(&bus, &path))
    }
    fn screensaver_locked() -> Option<bool> {
        let bus = Builder::session().ok()?.method_timeout(ANSWERS_WITHIN).build().ok()?;
        [
            ("org.freedesktop.ScreenSaver", "/org/freedesktop/ScreenSaver"),
            ("org.gnome.ScreenSaver", "/org/gnome/ScreenSaver"),
            ("org.cinnamon.ScreenSaver", "/org/cinnamon/ScreenSaver"),
            ("org.mate.ScreenSaver", "/org/mate/ScreenSaver"),
        ]
        .into_iter()
        .filter(|(name, _)| {
            let bus_itself = "org.freedesktop.DBus";
            let path = "/org/freedesktop/DBus";
            ask(&bus, bus_itself, path, bus_itself, "NameHasOwner", &(*name,)) == Some(true)
        })
        .find_map(|(name, path)| ask(&bus, name, path, name, "GetActive", &()))
    }
    pub fn locked() -> Option<bool> {
        match logind_locked() {
            Some(true) => Some(true),
            hint => screensaver_locked().filter(|active| *active).or(hint),
        }
    }
    pub fn front_app() -> Option<(String, Source)> {
        let (class, pid) = crate::front_x::front_window()?;
        let path = pid.and_then(|pid| std::fs::read_link(format!("/proc/{pid}/exe")).ok());
        Some((class.clone(), Source { path, class: Some(class) }))
    }
}
#[cfg(windows)]
mod platform {
    use windows::Win32::System::StationsAndDesktops::{
        CloseDesktop, OpenInputDesktop, DESKTOP_CONTROL_FLAGS, DESKTOP_SWITCHDESKTOP,
    };

    use crate::app_icon::Source;

    pub fn lid() -> Option<bool> {
        None
    }
    #[allow(unsafe_code, clippy::unnecessary_wraps)]
    pub fn locked() -> Option<bool> {
        let desk =
            unsafe { OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_SWITCHDESKTOP) };
        Some(desk.map(|desk| unsafe { CloseDesktop(desk) }).is_err())
    }
    pub fn front_app() -> Option<(String, Source)> {
        let (window, process) = crate::presence::front();
        (process != 0).then(|| crate::win_apps::front(window, process)).flatten()
    }
}
#[cfg(target_os = "macos")]
#[allow(deprecated)]
mod platform {
    use objc2_app_kit::NSWorkspace;
    use orden_base::printed::words;

    use crate::app_icon::Source;

    pub fn lid() -> Option<bool> {
        let text = words("ioreg", &["-r", "-k", "AppleClamshellState", "-d", "1"])?;
        let line = text.lines().find(|one| one.contains("\"AppleClamshellState\""))?;
        Some(!line.contains("Yes"))
    }
    pub fn locked() -> Option<bool> {
        words("ioreg", &["-n", "Root", "-d", "1"])
            .map(|text| text.contains("\"CGSSessionScreenIsLocked\"=Yes"))
    }
    pub fn front_app() -> Option<(String, Source)> {
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        let path = app.bundleURL().and_then(|url| url.path()).map(|path| path.to_string().into());
        Some((app.localizedName()?.to_string(), Source { path, class: None }))
    }
}
#[cfg(test)]
mod tests {
    use super::{app_name, kept, Sensed, Slow, SLOW_EVERY};
    use std::sync::Mutex;
    use std::time::Instant;

    #[test]
    fn an_app_is_named_by_its_file_without_the_ending() {
        assert_eq!(
            app_name(r"C:\Program Files\Mozilla Firefox\firefox.exe").as_deref(),
            Some("firefox")
        );
        assert_eq!(app_name("/Applications/Zed.app").as_deref(), Some("Zed"));
        assert_eq!(app_name("Code").as_deref(), Some("Code"));
        assert_eq!(app_name("  "), None);
        assert_eq!(app_name(&"x".repeat(200)).map(|one| one.len()), Some(80));
    }
    #[test]
    fn the_tracker_is_sent_its_app_and_the_device_s_state() {
        let sent = serde_json::to_value(Sensed::default()).expect("json");
        let mut keys: Vec<&str> =
            sent.as_object().expect("an object").keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "ac", "app", "battery", "boot", "charging", "cpu", "front", "idleMs", "lid",
                "locked", "memory", "network", "online", "screen"
            ]
        );
    }
    #[test]
    fn while_one_window_asks_anew_another_hears_what_was_last_known() {
        let locked = |locked| Slow { locked: Some(locked), ..Slow::default() };
        let before = Instant::now().checked_sub(SLOW_EVERY).expect("half a minute ago");
        let held = Mutex::new(Some((before, locked(true))));
        let now = kept(&held, || {
            assert_eq!(kept(&held, || unreachable!("asked twice")), locked(true));
            locked(false)
        });
        assert_eq!(now, locked(false));
        assert_eq!(kept(&held, || unreachable!("asked again")), locked(false));
    }
    #[test]
    fn the_system_is_asked_without_trouble() {
        let first = super::sensed(true);
        let again = super::sensed(true);
        assert_eq!(first.slow, again.slow);
    }
}
