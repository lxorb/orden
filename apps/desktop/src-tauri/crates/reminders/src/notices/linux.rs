use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Serialize;
use zbus::blocking::Connection;
use zbus::zvariant::{DynamicType, Value};

const SERVER: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";
pub fn show(title: &str, body: &str) {
    static BUS: OnceLock<Option<Connection>> = OnceLock::new();
    let exe = std::env::current_exe().unwrap_or_default();
    let name = exe.file_name().unwrap_or_default().to_string_lossy();
    if let Some(bus) = BUS.get_or_init(|| Connection::session().ok()) {
        let asked = asked(&name, title, body);
        let _ = bus.call_method(Some(SERVER), PATH, Some(SERVER), "Notify", &asked);
    }
}
fn asked<'a>(name: &'a str, title: &'a str, body: &'a str) -> impl Serialize + DynamicType + 'a {
    (name, 0u32, name, title, body, [""; 0].as_slice(), HashMap::<&str, Value<'_>>::new(), -1i32)
}
#[cfg(test)]
mod tests {
    use zbus::zvariant::DynamicType as _;

    #[test]
    fn a_notice_is_asked_for_in_the_shape_the_desktop_reads() {
        let shape = super::asked("orden", "Codex", "Pay").signature().to_string();
        assert_eq!(shape.trim_matches(['(', ')']), "susssasa{sv}i");
    }
}
