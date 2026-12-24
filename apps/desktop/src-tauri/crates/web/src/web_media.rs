use orden_base::wire::Wire;

pub const SCRIPT: &str = include_str!("web_media.js");
pub const UNPLAYABLE: &str = "orden-media-unplayable";
const HEARD: Wire<Heard> = Wire::new("orden://web-unplayable");
#[derive(serde::Serialize)]
struct Heard<'a> {
    tab: &'a str,
}
pub fn heard(app: &tauri::AppHandle, window: &str, tab: &str) {
    let _ = HEARD.tell(app, window, &Heard { tab });
}
#[cfg(test)]
mod tests {
    use super::{SCRIPT, UNPLAYABLE};

    #[test]
    fn the_script_asks_under_the_name_the_crate_reads() {
        assert!(SCRIPT.contains(UNPLAYABLE));
    }
}
