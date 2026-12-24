const SWITCH: &str = "ORDEN_USAGE";
const RUNNERS: [&str; 2] = ["CI", "GITHUB_ACTIONS"];
fn held_by(read: impl Fn(&str) -> Option<String>) -> bool {
    let set = |name: &str| {
        read(name).is_some_and(|value| {
            let value = value.trim();
            !value.is_empty() && value != "0" && !value.eq_ignore_ascii_case("false")
        })
    };
    read(SWITCH).is_some_and(|value| value.trim().eq_ignore_ascii_case("off"))
        || RUNNERS.into_iter().any(set)
}
#[tauri::command]
pub fn usage_held() -> bool {
    held_by(|name| std::env::var(name).ok())
}
#[cfg(test)]
mod tests {
    #[test]
    fn a_runner_or_the_switch_holds_usage_back_and_a_user_s_machine_sends() {
        for (name, value, held) in [
            ("CI", "true", true),
            ("CI", "1", true),
            ("GITHUB_ACTIONS", "true", true),
            ("ORDEN_USAGE", "off", true),
            ("ORDEN_USAGE", " OFF ", true),
            ("ORDEN_USAGE", "on", false),
            ("CI", "false", false),
            ("CI", "0", false),
            ("CI", "", false),
            ("HOME", "/home/a", false),
        ] {
            let read = |asked: &str| (asked == name).then(|| value.to_owned());
            assert_eq!(super::held_by(read), held, "{name}={value}");
        }
    }
}
