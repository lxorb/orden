use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Serialize;
use zbus::blocking::Connection;
use zbus::zvariant::{DynamicType, Value};

const SERVER: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";
pub fn show(title: &str, body: &str) {
    static BUS: OnceLock<Option<Connection>> = OnceLock::new();
    if let Some(bus) = BUS.get_or_init(|| Connection::session().ok()) {
        let _ = shown(bus, title, body);
    }
}
fn shown(bus: &Connection, title: &str, body: &str) -> zbus::Result<()> {
    let exe = std::env::current_exe().unwrap_or_default();
    let name = exe.file_name().unwrap_or_default().to_string_lossy();
    let can = bus.call_method(Some(SERVER), PATH, Some(SERVER), "GetCapabilities", &())?;
    let can: Vec<String> = can.body().deserialize()?;
    let body = as_written(body, can.iter().any(|one| one == "body-markup"));
    let asked = asked(&name, title, &body);
    bus.call_method(Some(SERVER), PATH, Some(SERVER), "Notify", &asked)?;
    Ok(())
}
fn as_written(body: &str, marks: bool) -> String {
    if !marks {
        return body.to_owned();
    }
    body.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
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
    #[test]
    fn a_notice_shows_its_words_as_they_were_written() {
        let words = "a < b && <b>c</b> &amp;";
        let marked = "a &lt; b &amp;&amp; &lt;b&gt;c&lt;/b&gt; &amp;amp;";
        assert_eq!(super::as_written(words, true), marked);
        assert_eq!(super::as_written(words, false), words);
    }
}
