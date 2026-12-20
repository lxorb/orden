use orden_base::Held as _;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt as _;

const OPENED: &str = "orden://open-url";
#[derive(Default)]
pub struct Pending(pub Mutex<Vec<String>>);
pub fn watch(app: &AppHandle) {
    #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
    {
        let _ = app.deep_link().register_all();
    }
    #[cfg(desktop)]
    let handing: fn(&AppHandle, Vec<String>) = hand_over;
    let opened = app.clone();
    let schemes = schemes_of(app);
    let hearing = schemes.clone();
    app.deep_link().on_open_url(move |event| {
        let urls = said(event.urls(), &hearing);
        #[cfg(desktop)]
        let urls: Vec<String> = urls
            .into_iter()
            .filter(|url| !orden_reminders::reminders::answer_link(&opened, url))
            .collect();
        if urls.is_empty() {
            return;
        }
        #[cfg(desktop)]
        handing(&opened, urls);
        #[cfg(mobile)]
        let _ = opened.emit_to("main", OPENED, urls);
    });
    let launched = said(app.deep_link().get_current().ok().flatten().unwrap_or_default(), &schemes);
    #[cfg(desktop)]
    let launched: Vec<String> = launched
        .into_iter()
        .filter(|url| !orden_reminders::reminders::answer_link(app, url))
        .collect();
    if launched.is_empty() {
        return;
    }
    if let Some(pending) = app.try_state::<Pending>() {
        *pending.0.held() = launched;
    }
}
#[cfg(desktop)]
fn hand_over(app: &AppHandle, urls: Vec<String>) {
    let Some(pending) = app.try_state::<Pending>() else {
        return;
    };
    let waiting = app.state::<orden_agents::endpoint::Waiting>();
    let windows: Vec<LinkWindow> = orden_base::labels::document_windows(app)
        .iter()
        .map(|one| LinkWindow {
            label: one.label().to_owned(),
            focused: one.is_focused().unwrap_or(false),
            visible: one.is_visible().unwrap_or(false),
        })
        .collect();
    match pending.hand(&windows, |label| waiting.hears(label), urls) {
        Some((label, urls)) => {
            let _ = app.emit_to(label.as_str(), OPENED, urls);
            if let Some(window) = app.get_window(&label) {
                crate::launch::brought_up(&window);
            }
        }
        None => crate::launch::open_for_what_waits(app),
    }
}
impl Pending {
    fn take(&self) -> Vec<String> {
        std::mem::take(&mut *self.0.held())
    }
    #[cfg(desktop)]
    fn hand(
        &self,
        windows: &[LinkWindow],
        hears: impl Fn(&str) -> bool,
        urls: Vec<String>,
    ) -> Option<(String, Vec<String>)> {
        let mut held = self.0.held();
        if let Some(label) = link_window(windows, hears) {
            return Some((label, urls));
        }
        held.extend(urls);
        None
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
    let launched =
        said(app.deep_link().get_current().ok().flatten().unwrap_or_default(), &schemes_of(app));
    let quiet = orden_reminders::reminders::quiet_launch(&launched);
    if quiet {
        orden_reminders::reminders::came_up_quietly();
    }
    quiet
}
#[tauri::command]
pub fn take_startup_uris(pending: tauri::State<'_, Pending>) -> Vec<String> {
    pending.take()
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
    use super::{link_window, LinkWindow, Pending};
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
    #[cfg(desktop)]
    #[test]
    fn a_link_kept_as_the_window_starts_listening_is_in_its_next_take() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::{mpsc, Arc};
        let pending = Arc::new(Pending::default());
        let listening = Arc::new(AtomicBool::new(false));
        let (looked, has_looked) = mpsc::channel();
        let (took, has_taken) = mpsc::channel();
        let (window_side, flag) = (Arc::clone(&pending), Arc::clone(&listening));
        let starting = std::thread::spawn(move || {
            has_looked.recv().expect("the launch looked");
            flag.store(true, Ordering::SeqCst);
            let waited = window_side.take();
            let _ = took.send(());
            waited
        });
        let hears = |_: &str| {
            let now = listening.load(Ordering::SeqCst);
            looked.send(()).expect("the window waits");
            let _ = has_taken.recv_timeout(std::time::Duration::from_millis(300));
            now
        };
        let link = vec!["orden://open?path=Idea.md".to_owned()];
        assert_eq!(pending.hand(&[window("main", true, true)], hears, link.clone()), None);
        assert_eq!(starting.join().expect("the window started"), link);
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
