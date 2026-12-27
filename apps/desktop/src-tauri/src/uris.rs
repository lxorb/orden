use crate::given::{Given, One};
use orden_base::wire::Wire;
use orden_base::Held as _;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const OPEN_URL: Wire<()> = Wire::new("orden://open-url");
#[derive(Default)]
pub struct Pending(pub Mutex<Given<String>>);
#[cfg(mobile)]
pub fn watch(app: &AppHandle) {
    use tauri_plugin_deep_link::DeepLinkExt as _;
    let schemes = schemes_of(app);
    let (opened, hearing) = (app.clone(), schemes.clone());
    app.deep_link().on_open_url(move |event| {
        opened.state::<Pending>().0.held().add(said(event.urls(), &hearing), None);
        let _ = OPEN_URL.tell(&opened, "main", &());
    });
    let launched = said(app.deep_link().get_current().ok().flatten().unwrap_or_default(), &schemes);
    let pending = app.state::<Pending>();
    let mut given = pending.0.held();
    if !given.waits() {
        given.add(launched, None);
    }
}
#[cfg(desktop)]
pub fn watch(app: &AppHandle) {
    use tauri_plugin_deep_link::DeepLinkExt as _;
    if cfg!(any(target_os = "linux", all(debug_assertions, windows))) {
        let _ = app.deep_link().register_all();
    }
}
#[cfg(desktop)]
fn launched_with() -> Vec<String> {
    std::env::args_os().map(|one| one.to_string_lossy().into_owned()).collect()
}
#[cfg(desktop)]
pub fn hand_over(
    app: &AppHandle,
    args: &[String],
    ticket: Option<&orden_base::one_app::Ticket>,
) -> bool {
    let links = links_in(args, &schemes_of(app))
        .into_iter()
        .filter(|link| !orden_reminders::reminders::answer_link(app, link));
    let links: Vec<String> = links.collect();
    let brings = !links.is_empty();
    app.state::<Pending>().0.held().add(links, ticket);
    deliver(app);
    brings
}
#[cfg(desktop)]
fn links_in(args: &[String], schemes: &[String]) -> Vec<String> {
    if orden_base::handed::for_a_link(args) {
        return Vec::new();
    }
    said(args.iter().skip(1).filter_map(|one| tauri::Url::parse(one).ok()).collect(), schemes)
}
#[cfg(desktop)]
pub fn deliver(app: &AppHandle) {
    if crate::lifecycle::leaving(app) || !app.state::<Pending>().0.held().waits() {
        return;
    }
    let waiting = app.state::<orden_agents::endpoint::Waiting>();
    let windows: Vec<LinkWindow> = orden_base::labels::document_windows(app)
        .iter()
        .map(|one| LinkWindow {
            label: one.label().to_owned(),
            focused: orden_base::labels::in_front(one),
            visible: one.is_visible().unwrap_or(false),
        })
        .collect();
    match link_window(&windows, |label| waiting.hears(label)) {
        Some(label) => {
            let _ = OPEN_URL.tell(app, &label, &());
            if let Some(window) = app.get_window(&label) {
                crate::launch::brought_up(&window);
            }
        }
        None => crate::launch::open_for_what_waits(app, true),
    }
}
#[cfg(desktop)]
struct LinkWindow {
    label: String,
    focused: bool,
    visible: bool,
}
#[cfg(desktop)]
fn link_window(windows: &[LinkWindow], hears: impl Fn(&str) -> bool) -> Option<String> {
    windows
        .iter()
        .filter(|one| hears(&one.label))
        .min_by_key(|one| (!one.focused, !one.visible, one.label != "main", one.label.clone()))
        .map(|one| one.label.clone())
}
#[cfg(desktop)]
pub fn launched_quietly(app: &AppHandle) -> bool {
    if crate::launch::in_background(&std::env::args_os().collect::<Vec<_>>()) {
        return true;
    }
    let quiet =
        orden_reminders::reminders::quiet_launch(&links_in(&launched_with(), &schemes_of(app)));
    if quiet {
        orden_reminders::reminders::came_up_quietly();
    }
    quiet
}
#[tauri::command]
pub fn take_startup_uris(
    window: tauri::Window,
    pending: tauri::State<'_, Pending>,
    shown: Option<u32>,
) -> Option<One<String>> {
    let mut given = pending.0.held();
    given.shown(shown);
    #[cfg(desktop)]
    if crate::lifecycle::leaving(window.app_handle()) {
        return None;
    }
    given.take(window.label())
}
const SCHEME: &str = "orden";
fn schemes_of(app: &AppHandle) -> Vec<String> {
    let schemes = app
        .config()
        .plugins
        .0
        .get("deep-link")
        .map(|config| schemes_in(config, cfg!(mobile)))
        .unwrap_or_default();
    if schemes.is_empty() {
        vec![SCHEME.to_owned()]
    } else {
        schemes
    }
}
fn schemes_in(config: &serde_json::Value, mobile: bool) -> Vec<String> {
    let listed: Vec<&serde_json::Value> = if mobile {
        config
            .get("mobile")
            .and_then(serde_json::Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|one| one.get("scheme")?.as_array())
            .flatten()
            .collect()
    } else {
        config
            .get("desktop")
            .and_then(|desktop| desktop.get("schemes")?.as_array())
            .into_iter()
            .flatten()
            .collect()
    };
    listed
        .into_iter()
        .filter_map(serde_json::Value::as_str)
        .filter(|one| !one.eq_ignore_ascii_case("http") && !one.eq_ignore_ascii_case("https"))
        .map(str::to_owned)
        .collect()
}
fn said<T: ToString>(urls: Vec<T>, schemes: &[String]) -> Vec<String> {
    urls.iter().map(ToString::to_string).filter(|one| is_ours(one, schemes)).collect()
}
fn is_ours(url: &str, schemes: &[String]) -> bool {
    let Some((scheme, _)) = url.trim_start().split_once(':') else {
        return false;
    };
    schemes.iter().any(|one| one.eq_ignore_ascii_case(scheme))
}
#[cfg(test)]
mod tests {
    #[cfg(desktop)]
    use super::{link_window, LinkWindow};
    use super::{said, schemes_in, SCHEME};

    #[cfg(desktop)]
    fn window(label: &str, focused: bool, visible: bool) -> LinkWindow {
        LinkWindow { label: label.to_owned(), focused, visible }
    }
    #[cfg(desktop)]
    fn all(_: &str) -> bool {
        true
    }
    #[cfg(desktop)]
    #[test]
    fn a_link_goes_to_the_window_in_front_and_never_to_one_hidden_while_another_shows() {
        let windows = [window("main", false, false), window("orden-2", false, true)];
        assert_eq!(link_window(&windows, all).as_deref(), Some("orden-2"));
        let windows = [window("main", false, true), window("orden-2", true, true)];
        assert_eq!(link_window(&windows, all).as_deref(), Some("orden-2"));
        let windows = [window("orden-3", false, true), window("main", false, true)];
        assert_eq!(link_window(&windows, all).as_deref(), Some("main"));
        let windows = [window("orden-2", false, false), window("main", false, false)];
        assert_eq!(link_window(&windows, all).as_deref(), Some("main"));
    }
    #[cfg(desktop)]
    #[test]
    fn a_link_waits_when_nothing_listens() {
        assert_eq!(link_window(&[], all), None);
        let windows = [window("main", true, true)];
        assert_eq!(link_window(&windows, |_| false), None);
        let windows = [window("orden-3", true, true), window("main", false, true)];
        assert_eq!(link_window(&windows, |label| label == "main").as_deref(), Some("main"));
    }
    fn orden() -> Vec<String> {
        vec![SCHEME.to_owned()]
    }
    fn own(scheme: &str) -> Vec<String> {
        vec![scheme.to_owned()]
    }
    fn linked(config: &str) -> serde_json::Value {
        let config: serde_json::Value = serde_json::from_str(config).expect("a config");
        config["plugins"]["deep-link"].clone()
    }
    #[test]
    fn each_app_hears_the_scheme_its_config_registers_and_no_other() {
        let base = linked(include_str!("../tauri.conf.json"));
        assert_eq!(schemes_in(&base, false), orden());
        assert_eq!(schemes_in(&base, true), orden());
        for (config, scheme) in [
            (include_str!("../tauri.chat.conf.json"), "orden-chat"),
            (include_str!("../tauri.track.conf.json"), "orden-track"),
            (include_str!("../tauri.todo.conf.json"), "orden-todo"),
        ] {
            assert_eq!(schemes_in(&linked(config), true), own(scheme), "{scheme}");
        }
        let notes: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.notes.conf.json")).expect("a config");
        assert!(notes["plugins"]["deep-link"].is_null());
    }
    #[test]
    fn a_web_address_the_config_lists_is_no_link_of_ours() {
        let config = serde_json::json!({ "mobile": [{ "scheme": ["https", "orden-chat"], "host": "orden.so" }] });
        assert_eq!(schemes_in(&config, true), own("orden-chat"));
        assert!(schemes_in(&serde_json::json!({}), true).is_empty());
    }
    #[test]
    fn a_phone_app_says_its_own_links_and_leaves_out_the_others() {
        let urls = vec![
            "orden-chat://chat/c_1?message=m1".to_string(),
            "orden://open?path=Idea.md".to_string(),
            "orden-track://now".to_string(),
            "orden-reminder://r1".to_string(),
            "ORDEN-CHAT://chat/c_2".to_string(),
        ];
        assert_eq!(
            said(urls.clone(), &own("orden-chat")),
            vec![
                "orden-chat://chat/c_1?message=m1".to_string(),
                "ORDEN-CHAT://chat/c_2".to_string()
            ]
        );
        assert_eq!(said(urls.clone(), &own("orden-track")), vec!["orden-track://now".to_string()]);
        assert_eq!(said(urls, &orden()), vec!["orden://open?path=Idea.md".to_string()]);
        assert!(said(vec!["orden-todo-x://board".to_string()], &own("orden-todo")).is_empty());
    }
    #[test]
    fn says_every_link_it_is_given() {
        let urls = vec!["orden://open?path=Idea.md".to_string(), "orden://search".to_string()];
        assert_eq!(
            said(urls, &orden()),
            vec!["orden://open?path=Idea.md".to_string(), "orden://search".to_string()]
        );
    }
    #[test]
    fn leaves_out_an_address_that_says_nothing() {
        assert!(said(vec![String::new()], &orden()).is_empty());
        assert!(said(Vec::<String>::new(), &orden()).is_empty());
    }
    #[test]
    fn a_file_the_finder_opened_is_no_link() {
        let urls = vec![
            "file:///Users/me/Notes/Idea.md".to_string(),
            "orden://open?path=Idea.md".to_string(),
            "FILE:///Users/me/Other.md".to_string(),
        ];
        assert_eq!(said(urls, &orden()), vec!["orden://open?path=Idea.md".to_string()]);
    }
    #[test]
    fn reads_the_scheme_in_any_case() {
        assert_eq!(said(vec!["ORDEN://search".to_string()], &orden()).len(), 1);
        assert!(said(vec!["https://orden.so".to_string()], &orden()).is_empty());
        assert!(said(vec!["ni".to_string()], &orden()).is_empty());
    }
}
