#![allow(clippy::disallowed_methods, reason = "what a build makes is made again")]
#[cfg(feature = "phone")]
include!("src/commands.rs");

fn main() {
    #[cfg(feature = "phone")]
    {
        let built =
            format!("let probing = {}\n", std::env::var_os("CARGO_FEATURE_PROBE").is_some());
        let path = "ios/Sources/orden-phone-reminders/Built.swift";
        if std::fs::read_to_string(path).ok().as_deref() != Some(built.as_str()) {
            std::fs::write(path, built).expect("the plugin's build constants could not be written");
        }
        tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
    }
}
