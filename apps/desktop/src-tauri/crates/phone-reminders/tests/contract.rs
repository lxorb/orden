use orden_phone_reminders::commands::COMMANDS;
use orden_phone_reminders::{NAME, PROBE_ARGUMENT};

const PLUGIN: &str = include_str!("../ios/Sources/orden-phone-reminders/RemindersPlugin.swift");
const PACKAGE: &str = include_str!("../ios/Package.swift");
const CARGO: &str = include_str!("../Cargo.toml");
const BUILD: &str = include_str!("../build.rs");
const TODO: &str = include_str!("../../../tauri.todo.conf.json");
const PUBLISH: &str = include_str!("../../../../../../.github/workflows/publish-mobile.yml");

fn camel(command: &str) -> String {
    let mut out = String::new();
    let mut up = false;
    for one in command.chars() {
        if one == '_' {
            up = true;
        } else if up {
            out.extend(one.to_uppercase());
            up = false;
        } else {
            out.push(one);
        }
    }
    out
}

#[test]
fn every_command_has_its_swift_method_and_no_method_is_unlisted() {
    for command in COMMANDS {
        let method = format!("@objc public func {}(_ invoke: Invoke)", camel(command));
        assert!(PLUGIN.contains(&method), "the Swift plugin has no {method}");
    }
    let methods = PLUGIN.matches("@objc public func ").count();
    assert_eq!(methods, COMMANDS.len(), "the Swift plugin has a method the build does not list");
}

#[test]
fn the_plugin_the_crate_and_the_swift_library_share_one_name() {
    assert!(CARGO.contains(&format!("name = \"{NAME}\"")));
    assert!(CARGO.contains(&format!("links = \"{NAME}\"")));
    assert!(PACKAGE.contains(&format!("name: \"{NAME}\"")));
    assert!(PLUGIN.contains("@_cdecl(\"init_plugin_orden_reminders\")"));
}

#[test]
fn only_orden_todo_turns_it_on_and_grants_what_its_page_calls() {
    assert!(TODO.contains(&format!("\"{NAME}\": {{")), "Orden Todo does not turn the plugin on");
    for granted in ["schedule", "presses", "answered"] {
        assert!(
            TODO.contains(&format!("\"{NAME}:allow-{granted}\"")),
            "Orden Todo does not grant {granted}"
        );
        assert!(COMMANDS.contains(&granted));
    }
    for kept in ["cancel", "pending"] {
        assert!(
            !TODO.contains(&format!("{NAME}:allow-{kept}")),
            "{kept} is granted but no page calls it"
        );
    }
}

#[test]
fn the_probe_is_only_built_where_nothing_is_published_and_only_runs_when_asked() {
    assert!(
        !CARGO.contains("default = ["),
        "a default feature would build the probe into every app"
    );
    assert!(PUBLISH.contains(PROBE_ARGUMENT), "the iOS job does not start the probe");
    let line = PUBLISH
        .lines()
        .find(|one| one.contains("PROBE:") && one.contains("reminders-probe"))
        .expect("the iOS job names no PROBE");
    assert!(line.contains("github.ref != 'refs/heads/unstable'"), "{line}");
    assert!(line.contains("!startsWith(github.ref, 'refs/tags/')"), "{line}");
}

#[test]
fn only_a_probe_build_asks_quietly_so_a_real_one_asks_before_it_places_a_reminder() {
    assert!(BUILD.contains("let probing = {}"));
    assert!(BUILD.contains("CARGO_FEATURE_PROBE"));
    assert!(PLUGIN.contains("probing ? [.alert, .sound, .provisional] : [.alert, .sound]"));
    assert!(PLUGIN.contains("center.requestAuthorization(options: ask) { _, _ in self.place("));
}
