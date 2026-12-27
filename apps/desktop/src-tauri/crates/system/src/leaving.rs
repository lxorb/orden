use std::collections::BTreeSet;
use std::time::Duration;

use orden_base::watched::Watched;
use orden_base::wire::Wire;
use tauri::{AppHandle, Manager as _};

const LEFT: Wire<()> = Wire::new("orden://left");
const SLEEP_WAITS: Duration = Duration::from_millis(1500);
type Locks = BTreeSet<(String, String)>;
struct Told {
    hear: Locks,
    owe: Locks,
}
static TOLD: Watched<Told> = Watched::new(Told { hear: Locks::new(), owe: Locks::new() });
#[tauri::command]
pub fn left_heard(webview: tauri::Webview, lock: String) {
    let one = (webview.label().to_owned(), lock);
    TOLD.change(|told| {
        told.owe.remove(&one);
        told.hear.insert(one);
    });
}
pub(crate) fn left(app: &AppHandle) {
    TOLD.change(|told| {
        told.hear.retain(|(page, _)| app.get_webview(page).is_some());
        told.owe.clone_from(&told.hear);
    });
    let _ = LEFT.tell_all(app, &());
}
pub(crate) fn sleeps(app: &AppHandle) {
    left(app);
    #[cfg(target_os = "macos")]
    crate::presence::turn_until(SLEEP_WAITS, || TOLD.seen().owe.is_empty());
    #[cfg(not(target_os = "macos"))]
    TOLD.until(SLEEP_WAITS, |told| told.owe.is_empty());
}
#[cfg(target_os = "linux")]
pub use linux::start;
#[cfg(target_os = "macos")]
pub fn start(app: &AppHandle) {
    let [sleeping, locking] = [app.clone(), app.clone()];
    crate::presence::when_left(move || sleeps(&sleeping), move || left(&locking));
}
#[cfg(target_os = "linux")]
mod linux {
    use std::collections::HashMap;

    use tauri::AppHandle;
    use zbus::blocking::{Connection, MessageIterator};
    use zbus::zvariant::{OwnedFd, OwnedValue};
    use zbus::Message;

    const LOGIND: &str = "org.freedesktop.login1";
    const MANAGER: &str = "org.freedesktop.login1.Manager";
    const BUS: &str = "org.freedesktop.DBus";
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub enum Said {
        Sleeps,
        Woke,
        Locked,
    }
    pub fn start(app: &AppHandle) {
        let [system, session] = [app.clone(), app.clone()];
        orden_base::lane::aside(move || {
            let Ok(bus) = Connection::system() else { return };
            let ours = crate::time_sense::sessions(&bus).map(|path| format!("path='{path}'"));
            let rules: Vec<_> = ours.chain([format!("interface='{MANAGER}'")]).collect();
            let said = asked(&bus, rules.iter().map(|one| format!("sender='{LOGIND}',{one}")));
            hear(said, || hold(&bus), |said| tell(&system, said));
        });
        orden_base::lane::aside(move || {
            let Ok(bus) = Connection::session() else { return };
            let said = asked(&bus, ["member='ActiveChanged'".to_owned()]);
            hear(said, || None::<OwnedFd>, |said| tell(&session, said));
        });
    }
    fn tell(app: &AppHandle, said: Said) {
        match said {
            Said::Sleeps => super::sleeps(app),
            Said::Locked => super::left(app),
            Said::Woke => {}
        }
    }
    fn asked(bus: &Connection, rules: impl IntoIterator<Item = String>) -> MessageIterator {
        let said = MessageIterator::from(bus);
        for rule in rules {
            let rule = format!("type='signal',{rule}");
            let path = "/org/freedesktop/DBus";
            let _ = bus.call_method(Some(BUS), path, Some(BUS), "AddMatch", &(rule,));
        }
        said
    }
    fn hold(bus: &Connection) -> Option<OwnedFd> {
        let why = ("sleep", "Orden", "Locks before sleep", "delay");
        let path = "/org/freedesktop/login1";
        let held = bus.call_method(Some(LOGIND), path, Some(MANAGER), "Inhibit", &why).ok()?;
        held.body().deserialize().ok()
    }
    pub fn hear<H>(said: MessageIterator, hold: impl Fn() -> Option<H>, tell: impl Fn(Said)) {
        let mut delay = hold();
        for said in said.map_while(Result::ok).filter_map(|one| heard(&one)) {
            tell(said);
            match said {
                Said::Sleeps => drop(delay.take()),
                Said::Woke => delay = hold(),
                Said::Locked => {}
            }
        }
    }
    fn heard(message: &Message) -> Option<Said> {
        let (header, body) = (message.header(), message.body());
        let is_true = || body.deserialize::<bool>().ok();
        match (header.interface()?.as_str(), header.member()?.as_str()) {
            (MANAGER, "PrepareForSleep") => {
                Some(if is_true()? { Said::Sleeps } else { Said::Woke })
            }
            ("org.freedesktop.login1.Session", "Lock") => Some(Said::Locked),
            ("org.freedesktop.DBus.Properties", "PropertiesChanged") => {
                type Hinted = (String, HashMap<String, OwnedValue>, Vec<String>);
                let (_, mut now, _) = body.deserialize::<Hinted>().ok()?;
                bool::try_from(now.remove("LockedHint")?).ok()?.then_some(Said::Locked)
            }
            (saver, "ActiveChanged") if saver.ends_with(".ScreenSaver") => {
                is_true()?.then_some(Said::Locked)
            }
            _ => None,
        }
    }
}
#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::linux::{hear, Said};
    use std::collections::HashMap;
    use std::os::unix::net::UnixStream;
    use std::sync::mpsc::{channel, Sender};
    use std::time::Duration;
    use zbus::blocking::{connection::Builder, MessageIterator};
    use zbus::zvariant::Value;
    use zbus::Guid;

    #[derive(Debug, PartialEq)]
    enum Step {
        Held,
        LetGo,
        Told(Said),
    }
    struct Hold(Sender<Step>);
    impl Drop for Hold {
        fn drop(&mut self) {
            let _ = self.0.send(Step::LetGo);
        }
    }
    #[test]
    fn sleep_is_held_until_the_pages_are_told_and_a_locked_screen_tells_them_too() {
        let (ours, theirs) = UnixStream::pair().expect("a socket pair");
        let system = orden_base::lane::beside(move || {
            let end = Builder::async_io_unix_stream(theirs).server(Guid::generate());
            end.expect("a guid").p2p().build().expect("the system's end")
        });
        let bus = Builder::async_io_unix_stream(ours).p2p().build().expect("the app's end");
        let system = system.join();
        let (steps, stepped) = channel();
        let said = MessageIterator::from(&bus);
        orden_base::lane::aside(move || {
            let hold = || {
                let _ = steps.send(Step::Held);
                Some(Hold(steps.clone()))
            };
            hear(said, hold, |said| {
                let _ = steps.send(Step::Told(said));
            });
        });
        let next = || stepped.recv_timeout(Duration::from_secs(10)).expect("a step");
        assert_eq!(next(), Step::Held);
        let manager = "org.freedesktop.login1.Manager";
        let session = "org.freedesktop.login1.Session";
        let none = None::<&str>;
        let prepares = |is_near: bool| {
            system.emit_signal(none, "/a", manager, "PrepareForSleep", &is_near).expect("a signal");
        };
        prepares(true);
        assert_eq!([next(), next()], [Step::Told(Said::Sleeps), Step::LetGo]);
        prepares(false);
        assert_eq!([next(), next()], [Step::Told(Said::Woke), Step::Held]);
        let hint = |is_locked: bool| {
            let now = HashMap::from([("LockedHint", Value::from(is_locked))]);
            let properties = "org.freedesktop.DBus.Properties";
            let body = (session, now, Vec::<String>::new());
            system.emit_signal(none, "/a", properties, "PropertiesChanged", &body).expect("a hint");
        };
        let saver = |is_active: bool| {
            let name = "org.gnome.ScreenSaver";
            system.emit_signal(none, "/a", name, "ActiveChanged", &is_active).expect("a saver");
        };
        hint(false);
        saver(false);
        hint(true);
        saver(true);
        system.emit_signal(none, "/a", session, "Lock", &()).expect("a lock");
        for _ in 0..3 {
            assert_eq!(next(), Step::Told(Said::Locked));
        }
        prepares(true);
        assert_eq!(next(), Step::Told(Said::Sleeps));
    }
}
