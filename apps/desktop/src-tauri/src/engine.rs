use std::path::PathBuf;

pub(crate) fn cef_runtime() -> tauri_runtime_cef::Cef {
    use orden_web_engine::{debug_port, switches};
    use tauri_runtime_cef::{Cef, DevToolsPolicy, RemoteDebugging, SandboxPolicy, SecretStorage};

    let sandbox = match from_run("ORDEN_CEF_SANDBOX").as_deref() {
        Some("required") => SandboxPolicy::Required,
        Some("disabled" | "off") => SandboxPolicy::Disabled,
        _ => SandboxPolicy::Auto,
    };
    let asked_port = orden_web_engine::from_run(
        debug_port_allowed(cfg!(debug_assertions), env!("ORDEN_IDENTIFIER")),
        "ORDEN_CEF_DEBUG_PORT",
    );
    let debugging = debug_port(asked_port.as_deref()).map_or(RemoteDebugging::Disabled, |port| {
        RemoteDebugging::Port { port, allowed_origins: Vec::new() }
    });
    let mut engine = Cef::default()
        .own_profile(orden_web_engine::APP_PROFILE)
        .sandbox(sandbox)
        .deep_link_schemes(["orden"])
        .on_unhosted_tab(orden_extensions::extensions::tabs::opened)
        .disable_features(orden_web_engine::DISABLED_FEATURES)
        .enable_features(orden_web_engine::ENABLED_FEATURES.iter().copied())
        .command_line_args(switches(orden_web_engine::switches::OWN))
        .command_line_args(switches(&from_run("ORDEN_CEF_ARGS").unwrap_or_default()))
        .devtools(DevToolsPolicy::Allowed)
        .remote_debugging(debugging);
    if cfg!(target_os = "macos") {
        engine = engine.secret_storage(SecretStorage::Mock);
    }
    if let Some(root) = cef_root() {
        if root.parent().is_some_and(|config| {
            windowless_on(crate::engine::windowless::windowless_wanted(config), config)
        }) {
            engine = engine.with_settings(|settings| settings.windowless_rendering_enabled = 1);
        }
        if root.parent().is_some_and(|config| !orden_system::gpu::accelerated(config)) {
            engine = engine
                .command_line_args(orden_system::gpu::OFF.map(|switch| (switch, None::<&str>)));
        }
        engine = engine.root_cache_path(root);
    }
    engine
}
pub(crate) fn chrome_page(
    beside: &tauri::webview::PlatformWebview,
    label: &str,
    address: &str,
) -> Option<orden_web::engine::ChromePage> {
    let beside = beside.downcast_ref::<tauri_runtime_cef::Webview>()?;
    let page = tauri_runtime_cef::chrome_page(beside, label, address)?;
    Some(Box::new(move |expression, patience| page.evaluate(expression, patience)))
}
fn windowless_on(agents: bool, config: &std::path::Path) -> bool {
    agents || orden_web::inside::wanted(config)
}
fn debug_port_allowed(debug: bool, identifier: &str) -> bool {
    debug || identifier.split('.').any(|part| part == "probe")
}
fn from_run(name: &str) -> Option<String> {
    orden_web_engine::from_run(cfg!(debug_assertions), name)
}
pub(crate) fn cef_root() -> Option<PathBuf> {
    let config: serde_json::Value =
        serde_json::from_str(include_str!("../tauri.conf.json")).ok()?;
    let identifier = option_env!("TAURI_CONFIG")
        .and_then(|said| serde_json::from_str::<serde_json::Value>(said).ok())
        .and_then(|said| said.get("identifier")?.as_str().map(str::to_owned))
        .or_else(|| config.get("identifier")?.as_str().map(str::to_owned))?;
    Some(dirs::config_dir()?.join(identifier).join(orden_web_engine::ROOT))
}
pub(crate) fn ui_window<'a, M: tauri::Manager<orden_base::Engine>>(
    manager: &'a M,
    config: &tauri::utils::config::WindowConfig,
) -> Result<tauri::WebviewWindowBuilder<'a, orden_base::Engine, M>, Box<dyn std::error::Error>> {
    let building =
        orden_base::window::configured(manager, config)?.devtools(cfg!(debug_assertions));
    #[cfg(not(any(target_os = "macos", windows)))]
    let building = building.disable_drag_drop_handler();
    orden_web::page_scale::read_chosen(manager.app_handle());
    Ok(own_window(manager.app_handle(), building))
}
pub(crate) fn own_window<'a, M: tauri::Manager<orden_base::Engine>>(
    app: &tauri::AppHandle<orden_base::Engine>,
    building: tauri::WebviewWindowBuilder<'a, orden_base::Engine, M>,
) -> tauri::WebviewWindowBuilder<'a, orden_base::Engine, M> {
    own_profile(app, building)
        .initialization_script(crate::window_drag::SCRIPT)
        .initialization_script(orden_web::page_drag::SCRIPT)
        .initialization_script(orden_system::gpu::SCRIPT)
        .initialization_script(orden_system::region::script())
        .initialization_script(orden_web::page_scale::SCRIPT)
}
pub(crate) fn own_profile<'a, M: tauri::Manager<orden_base::Engine>>(
    app: &tauri::AppHandle<orden_base::Engine>,
    building: tauri::WebviewWindowBuilder<'a, orden_base::Engine, M>,
) -> tauri::WebviewWindowBuilder<'a, orden_base::Engine, M> {
    use tauri_runtime_cef::{FrameEventKind, RuntimeStyle, WebviewWindowBuilderCefExt as _};
    let app = app.clone();
    building
        .on_frame_event(move |event| {
            if let (true, FrameEventKind::NavigationFailed { url, code }) =
                (event.is_main, event.kind)
            {
                let said = format!("a window's page {url} did not load ({code})");
                orden_base::logs::say(&app, "warn", &said);
            }
        })
        .browser_runtime_style(RuntimeStyle::Alloy)
        .data_directory(orden_web_engine::APP_PROFILE.into())
}
pub(crate) fn zooms(
    page: orden_web::engine::Page,
    zooms: orden_web::engine::Zooms,
) -> orden_web::engine::Page {
    use orden_web::web_page::Step;
    use tauri_runtime_cef::{WebviewBuilderCefExt as _, ZoomCommand};
    page.on_zoom_command(move |command| {
        zooms(match command {
            ZoomCommand::In => Step::In,
            ZoomCommand::Out => Step::Out,
            ZoomCommand::Reset => Step::Reset,
        });
    })
}
pub(crate) fn fills(
    page: orden_web::engine::Page,
    fills: orden_web::engine::Fills,
) -> orden_web::engine::Page {
    use tauri_runtime_cef::WebviewBuilderCefExt as _;
    page.on_fullscreen(fills)
}
pub(crate) fn unfill(view: &tauri::Webview) -> Result<(), String> {
    use cef::{ImplBrowser as _, ImplBrowserHost as _};
    use tauri_runtime_cef::WebviewCefExt as _;
    view.with_cef_webview(move |page| {
        if let Some(host) = page.browser().host().filter(|host| host.is_fullscreen() != 0) {
            host.exit_fullscreen(1);
        }
    })
    .map_err(|error| format!("that page could not be reached: {error}"))
}
static APP: std::sync::OnceLock<tauri::AppHandle<orden_base::Engine>> = std::sync::OnceLock::new();
pub(crate) fn hear_pages(app: &tauri::AppHandle<orden_base::Engine>) {
    let _ = APP.set(app.clone());
    tauri_runtime_cef::hear_keys(pressed, orden_web::keyboard::left);
    tauri_runtime_cef::hear_focus_taken(orden_web::keyboard::took);
    tauri_runtime_cef::hear_gone(gone);
    #[cfg(target_os = "linux")]
    tauri_runtime_cef::hear_asked(orden_web::keyboard::x11_asked);
    tauri_runtime_cef::ask_in_front(orden_web::keyboard::page_in_front);
    #[cfg(target_os = "macos")]
    tauri_runtime_cef::hear_presses(orden_web::keyboard::pressed_in);
}
fn gone(label: &str) {
    let Some(app) = APP.get() else {
        return;
    };
    if orden_web::web_tabs::is_page(label) {
        orden_web::web_tabs::gone(app, label);
    } else if orden_web::web_tabs::is_own_page(label) {
        orden_extensions::extensions::popup::gone(app, label);
    }
}
fn pressed(label: &str, event: &cef::KeyEvent, unused: bool) -> bool {
    use cef::sys::{cef_event_flags_t as Flag, cef_key_event_type_t as Kind};
    let kind = |one: Kind| event.type_ == cef::KeyEventType::from(one);
    let held = |flag: Flag| i64::from(event.modifiers) & i64::from(flag.0) != 0;
    let Ok(vk) = u32::try_from(event.windows_key_code) else {
        return false;
    };
    let down = kind(Kind::KEYEVENT_RAWKEYDOWN) || kind(Kind::KEYEVENT_KEYDOWN);
    if !down && !kind(Kind::KEYEVENT_KEYUP) {
        return false;
    }
    orden_web::keyboard::pressed(
        label,
        orden_web::web_keys::Press {
            vk,
            held: orden_web::web_keys::Held {
                ctrl: held(Flag::EVENTFLAG_CONTROL_DOWN),
                shift: held(Flag::EVENTFLAG_SHIFT_DOWN),
                alt: held(Flag::EVENTFLAG_ALT_DOWN),
            },
            meta: held(Flag::EVENTFLAG_COMMAND_DOWN),
            altgr: held(Flag::EVENTFLAG_ALTGR_DOWN),
            repeat: held(Flag::EVENTFLAG_IS_REPEAT),
            down,
        },
        unused,
    )
}
pub(crate) fn asks(
    page: orden_web::engine::Page,
    asks: orden_web::engine::Asks,
) -> orden_web::engine::Page {
    use orden_web::web_asks::{Ask, Dialog, Menu, Permission};
    use tauri_runtime_cef::{JsDialogEvent, PermissionEvent, WebviewBuilderCefExt as _};
    let (menu, dialog, permission) = (asks.clone(), asks.clone(), asks);
    page.on_context_menu(move |asked| {
        let tauri_runtime_cef::ContextMenu { id, x, y, zoom, link, image, keys, .. } = asked;
        let items = menu_items(asked.items);
        menu(Ask::Menu(Menu { id, x, y, zoom, link, image, keys, items }))
    })
    .on_js_dialog(move |said| {
        dialog(match said {
            JsDialogEvent::Gone(id) => Ask::DialogGone(id),
            JsDialogEvent::Asked(asked) => {
                let tauri_runtime_cef::JsDialog { id, kind, message, default, origin, reload } =
                    asked;
                Ask::Dialog(Dialog { id, kind, message, default, origin, reload })
            }
        })
    })
    .on_permission_ask(move |said| {
        permission(match said {
            PermissionEvent::Gone(id) => Ask::PermissionGone(id),
            PermissionEvent::Asked(asked) => {
                let tauri_runtime_cef::PermissionAsk { id, origin, asks } = asked;
                Ask::Permission(Permission { id, origin, asks })
            }
        })
    })
}
fn menu_items(
    items: Vec<tauri_runtime_cef::ContextMenuItem>,
) -> Vec<orden_web::web_asks::MenuItem> {
    let item = |one: tauri_runtime_cef::ContextMenuItem| {
        let tauri_runtime_cef::ContextMenuItem { command, label, kind, enabled, checked, .. } = one;
        orden_web::web_asks::MenuItem {
            command,
            label,
            kind,
            enabled,
            checked,
            does: one.does,
            name: one.name,
            items: menu_items(one.items.unwrap_or_default()),
        }
    };
    items.into_iter().map(item).collect()
}
pub(crate) fn dialog_answer(id: u64, ok: bool, text: Option<String>, user: Option<String>) -> bool {
    tauri_runtime_cef::answer_js_dialog(id, ok, text.as_deref(), user.as_deref())
}
pub(crate) fn loads(
    page: orden_web::engine::Page,
    loads: orden_web::engine::Loads,
) -> orden_web::engine::Page {
    use orden_web::engine::Loading;
    use tauri_runtime_cef::{FrameEventKind, WebviewBuilderCefExt as _};
    page.on_frame_event(move |event| match &event.kind {
        FrameEventKind::NavigationStarted { url } if event.is_main => {
            loads(Loading::Begins(url.as_str()));
        }
        FrameEventKind::LoadingStateChanged { is_loading } => loads(Loading::Busy(*is_loading)),
        FrameEventKind::NavigationFailed { url, code } if event.is_main => {
            loads(Loading::Failed { url: url.as_str(), code: *code });
        }
        _ => {}
    })
}
pub(crate) fn in_element(page: orden_web::engine::Page) -> orden_web::engine::Page {
    use tauri_runtime_cef::WebviewBuilderCefExt as _;
    page.in_element()
}
pub(crate) fn surface(
    interface: &tauri::Webview,
    page: &tauri::Webview,
    then: orden_web::engine::Given,
) -> Result<(), String> {
    use cef::ImplBrowser as _;
    use tauri_runtime_cef::WebviewCefExt as _;
    let interface = interface.clone();
    page.with_cef_webview(move |page| {
        let page = page.browser().identifier();
        let _ = interface.with_cef_webview(move |interface| {
            then(tauri_runtime_cef::surface(&interface.browser(), page));
        });
    })
    .map_err(|error| format!("that page could not be reached: {error}"))
}
pub(crate) fn stop(view: &tauri::Webview) -> Result<(), String> {
    use cef::ImplBrowser as _;
    use tauri_runtime_cef::WebviewCefExt as _;
    view.with_cef_webview(|page| page.browser().stop_load())
        .map_err(|error| format!("that page could not be reached: {error}"))
}
#[allow(
    clippy::cast_possible_truncation,
    clippy::useless_conversion,
    reason = "the engine's window handle is an X11 id, a view pointer or an HWND by platform; one number holds any of them"
)]
pub(crate) fn page_id(
    webview: &tauri::webview::PlatformWebview,
) -> Option<orden_web_engine::NativeWindow> {
    use cef::{ImplBrowser as _, ImplBrowserHost as _};

    let handle = webview
        .downcast_ref::<tauri_runtime_cef::Webview>()
        .and_then(|view| view.browser().host())
        .map(|host| host.window_handle())?;
    #[cfg(windows)]
    let raw = handle.0 as usize as u64;
    #[cfg(not(windows))]
    let raw = handle as usize as u64;
    (raw != 0).then_some(orden_web_engine::NativeWindow(raw))
}
pub(crate) mod certificate;
pub(crate) mod devtools;
pub(crate) mod history;
pub(crate) mod mute;
pub(crate) mod page_stack;
pub(crate) mod sandbox;
pub(crate) mod windowless;

#[cfg(test)]
mod tests {
    #[test]
    fn pages_drawn_inside_orden_turn_windowless_rendering_on() {
        let config = tempfile::tempdir().expect("a config folder");
        orden_web::inside::CHOICE.keep(config.path(), "1").expect("the choice");
        assert!(super::windowless_on(false, config.path()));
    }
    #[test]
    fn a_profile_is_opened_by_the_runtime_alone() {
        const OPENS: &str = "request_context_create_context(";
        let runtime =
            crate::app_dir().join("linux/tauri-runtime-cef/src/cef_impl/request_context.rs");
        let opens = |path: &std::path::Path| {
            let text = std::fs::read_to_string(path).unwrap_or_default();
            text.split("#[cfg(test)]").next().unwrap_or_default().contains(OPENS)
        };
        assert!(opens(&runtime), "no profile is opened where it was looked for");
        let own: Vec<_> =
            crate::sources().into_iter().filter(|(_, path)| opens(path)).map(|one| one.0).collect();
        assert!(own.is_empty(), "a profile that closes with its last page: {own:?}");
    }
    #[test]
    fn nothing_pumps_inside_with_webview() {
        let mut inside = Vec::new();
        for (_, path) in crate::sources() {
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            let text = text.split("#[cfg(test)]").next().unwrap_or_default();
            for (at, _) in text.match_indices(".with_webview(") {
                let (_, from) = text.split_at_checked(at).expect("a call");
                let mut depth = 0;
                let call = from.split_inclusive(['(', ')']).take_while(|part| {
                    depth += if part.ends_with('(') { 1 } else { -1 };
                    depth != 0
                });
                let call: String = call.collect();
                if call.contains("web_worlds::cleared(") || call.contains("web_worlds::sent(") {
                    inside.push(path.display().to_string());
                }
            }
        }
        assert!(inside.is_empty(), "a pump inside with_webview: {inside:?}");
    }
    #[test]
    fn no_page_asks_for_the_keyboard_as_it_is_made_or_sent_on() {
        let mut asked = Vec::new();
        for (name, path) in crate::sources() {
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            let text = text.split("#[cfg(test)]").next().unwrap_or_default();
            if [".focused(", ".add_child(", ".navigate("].iter().any(|one| text.contains(one)) {
                asked.push(name);
            }
        }
        asked.sort();
        let known = ["agent-web/src/browser.rs", "placement/src/placement.rs", "web/src/engine.rs"];
        assert_eq!(asked, known.map(|one| format!("crates/{one}")));
    }
    #[test]
    fn every_window_of_an_app_page_is_in_the_interface_s_profile() {
        let mut past = Vec::new();
        for (_, path) in crate::sources() {
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            let text = text.split("#[cfg(test)]").next().unwrap_or_default();
            let of_the_app =
                text.contains("WebviewUrl::App(") || text.contains("WebviewUrl::default()");
            let in_it =
                text.contains("engine::own_window(") || text.contains("engine::own_profile(");
            if of_the_app && !in_it {
                past.push(path.display().to_string());
            }
        }
        assert!(past.is_empty(), "an app page outside the interface's profile: {past:?}");
    }
    #[test]
    fn the_engine_is_the_manifest_s() {
        let read =
            |path: &str| std::fs::read_to_string(crate::app_dir().join(path)).expect("a manifest");
        let linux = read("linux/Cargo.toml");
        assert!(linux.contains("\ndefault = [\"cef\"]\ncef = []\n"));
        let built = read("Cargo.toml");
        assert!(built == linux, "the desktop builds from linux/Cargo.toml");
    }
    #[test]
    fn a_feature_list_a_run_asks_for_joins_the_engine_s_own() {
        let engine = tauri_runtime_cef::Cef::default().command_line_args(
            orden_web_engine::switches("disable-features=ProbeOff,enable-features=Probe,v=1"),
        );
        let said = format!("{engine:?}");
        let switches = said.split("disabled_features").next().unwrap_or_default();
        assert!(!switches.contains("features"), "{said}");
        assert!(switches.contains(r#"("v", Some("1"))"#), "{said}");
        assert!(said.contains(r#"disabled_features: ["ProbeOff"]"#), "{said}");
        assert!(said.contains(r#"enabled_features: ["Probe"]"#), "{said}");
    }
    #[test]
    fn only_a_debug_or_probe_build_opens_a_debug_port() {
        let shipped: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("the config");
        let shipped = shipped["identifier"].as_str().expect("an identifier");
        assert!(!super::debug_port_allowed(false, shipped), "{shipped}");
        for one in ["so.orden.Orden", "so.orden.Orden.prober", "so.orden.probes"] {
            assert!(!super::debug_port_allowed(false, one), "{one}");
        }
        assert!(super::debug_port_allowed(false, "so.orden.Orden.probe.drives"));
        assert!(super::debug_port_allowed(true, shipped));
        let release = std::fs::read_to_string(
            crate::app_dir().join("../../../.github/workflows/release.yml"),
        )
        .expect("the release workflow");
        assert!(!release.contains(".probe"), "the release builds a probe identifier");
    }
    #[test]
    fn the_drives_build_for_debug_and_the_release_does_not() {
        let workflow = |name: &str| {
            std::fs::read_to_string(
                crate::app_dir().join(format!("../../../.github/workflows/{name}.yml")),
            )
            .expect("a workflow")
        };
        assert!(workflow("wayland").contains("scripts/linux-cef.sh tauri build --debug"));
        let release = workflow("release");
        let linux = release
            .lines()
            .find(|line| line.contains("scripts/linux-cef.sh tauri build"))
            .expect("the release's Linux build");
        assert!(!linux.contains("--debug"), "{linux}");
    }
    #[test]
    fn no_extension_is_handed_to_the_whole_engine_so_none_reaches_orden_s_own_pages() {
        let runtime = crate::app_dir().join("linux/tauri-runtime-cef/src/runtime.rs");
        let mut checked = 0;
        for path in crate::sources().into_iter().map(|(_, path)| path).chain([runtime]) {
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            let text = text.split("#[cfg(test)]").next().unwrap_or_default();
            checked += usize::from(text.contains("command_line_args"));
            for all in ["load-extension", "disable-extensions-except"] {
                assert!(!text.contains(all), "{all} in {}", path.display());
            }
        }
        assert!(checked >= 2, "the switches were not where they were looked for");
    }
}
