use orden_base::{labels, logs, Engine};
use tauri::ipc::Invoke;
use tauri::Manager as _;

#[cfg(desktop)]
use crate::{own_page, quick_add};

#[cfg(desktop)]
macro_rules! last {
    ($name:ident) => {
        stringify!($name)
    };
    ($first:ident::$($rest:ident)::+) => {
        last!($($rest)::+)
    };
}
#[cfg(desktop)]
macro_rules! names {
    ($($($part:ident)::+),* $(,)?) => {
        &[$({
            let _ = $($part)::+;
            last!($($part)::+)
        }),*]
    };
}
type Asks = (&'static str, &'static [&'static str]);
#[cfg(desktop)]
const HELPERS: &[Asks] = &[(
    quick_add::LABEL,
    names![
        own_page::page_ready,
        quick_add::quick_add_hide,
        quick_add::quick_add_tall,
        logs::write_log,
        orden_crashes::crashes::crash_report_invariant,
        orden_notes::themes::list_themes,
        orden_notes::themes::read_theme,
        orden_notes::themes::read_custom_css,
    ],
)];
#[cfg(mobile)]
const HELPERS: &[Asks] = &[];
fn opens(label: &str, command: &str) -> bool {
    labels::is_document_window(label)
        || HELPERS.iter().any(|(helper, asks)| *helper == label && asks.contains(&command))
}
pub fn kept(
    answer: impl Fn(Invoke<Engine>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<Engine>) -> bool + Send + Sync + 'static {
    move |invoke| {
        let (webview, command) = (invoke.message.webview_ref(), invoke.message.command());
        if opens(webview.label(), command) {
            return answer(invoke);
        }
        let refused = format!("the window {} may not ask for {command}", webview.label());
        logs::say(webview.app_handle(), "warn", &refused);
        invoke.resolver.reject(refused);
        true
    }
}
#[cfg(test)]
mod tests {
    use super::{opens, HELPERS};

    const LIB: &str = include_str!("lib.rs");
    fn commands() -> Vec<&'static str> {
        let path = |line: &str| {
            line.bytes().all(|one| one.is_ascii_alphanumeric() || b"_:".contains(&one))
        };
        LIB.lines()
            .filter_map(|line| line.trim().strip_suffix(',').filter(|line| path(line)))
            .filter_map(|line| line.rsplit_once("::").map(|(_, name)| name))
            .collect()
    }
    #[test]
    fn every_command_is_for_a_document_window_unless_the_table_gives_it_to_a_helper() {
        let commands = commands();
        assert!(commands.len() > 350, "the scan found the commands ({})", commands.len());
        for command in &commands {
            for own in ["main", "orden-2", "orden-31"] {
                assert!(opens(own, command), "{own} may not ask for {command}");
            }
            for other in ["", "orden-", "orden-2a", "orden-quick-add-2", "print-1-2-3", "web-1"] {
                assert!(!opens(other, command), "{other} may ask for {command}");
            }
            for (helper, asks) in HELPERS {
                assert_eq!(opens(helper, command), asks.contains(command), "{helper} {command}");
            }
        }
        for (helper, asks) in HELPERS {
            assert!(!opens(helper, "no_such_command"));
            for ask in *asks {
                assert!(commands.contains(ask), "{helper} is given {ask}, which is no command");
            }
        }
    }
    #[test]
    fn no_handler_is_reached_past_the_door() {
        let handlers = LIB.matches(".invoke_handler(").count();
        assert_eq!(handlers, LIB.matches(".invoke_handler(door::kept(").count());
        assert!(handlers > 0);
        for (file, path) in crate::sources() {
            if file == "lib.rs" || file == "door.rs" {
                continue;
            }
            let source = std::fs::read_to_string(&path).expect("a source");
            assert!(!source.contains(".invoke_handler("), "{file} answers commands past the door");
        }
    }
}
