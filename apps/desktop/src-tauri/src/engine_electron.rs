#[path = "engine_electron/dialogs.rs"]
pub(crate) mod file_dialogs;
#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "Launch Services is told of the core's own bundle with one plain call that takes its address"
)]
#[path = "engine_electron/known.rs"]
mod known;
#[path = "engine_electron/menu.rs"]
pub(crate) mod menu_bar;
#[cfg(target_os = "macos")]
#[allow(
    unsafe_code,
    reason = "the keys held now are read with two plain calls of CoreGraphics that take numbers and answer numbers"
)]
#[path = "engine_electron/quit_key.rs"]
pub(crate) mod quit_key;
#[cfg(windows)]
#[allow(
    unsafe_code,
    reason = "the name toasts show is written to the registry with one plain call that takes a wide string"
)]
#[path = "engine_electron/toasts.rs"]
mod toasts;

use std::sync::OnceLock;
use std::time::Duration;

use serde_json::Value;
use tauri::Manager as _;
use tauri_plugin_process as _;
use tauri_runtime_electron::wire::StandIn;
use tauri_runtime_electron::Said;

pub(crate) const NAME: &str = "Electron Chromium";
const SHELL_BRINGS: [&str; 1] = ["check_update"];
const SHELL_RESTARTS: [&str; 1] = ["extensions_restart"];
const SHELL_STANDS_IN: &str = "hand_to_keyboard";
#[cfg(target_os = "macos")]
const LIGHTS: (f64, f64) = (12.0, 12.0);
static SHELL: OnceLock<tauri_runtime_electron::Shell> = OnceLock::new();
pub(crate) fn runtime() -> tauri_runtime_electron::Electron {
    let pipe =
        std::env::var(tauri_runtime_electron::wire::PIPE_ENV).ok().filter(|pipe| !pipe.is_empty());
    std::env::remove_var(tauri_runtime_electron::wire::PIPE_ENV);
    let Some(pipe) = pipe else {
        #[cfg(target_os = "macos")]
        known::hand_to_the_shell();
        eprintln!(
            "Orden's core is started by its Electron shell: {} does not name the shell's pipe",
            tauri_runtime_electron::wire::PIPE_ENV
        );
        std::process::exit(2);
    };
    #[cfg(target_os = "macos")]
    known::made_known();
    tauri_runtime_electron::Electron::default()
        .pipe(pipe)
        .shell(SHELL.get_or_init(tauri_runtime_electron::Shell::default).clone())
}
pub(crate) fn shell_heard(app: &tauri::AppHandle) {
    #[cfg(windows)]
    toasts::named(app);
    let Some(shell) = SHELL.get() else {
        return;
    };
    if let Some(pid) = shell.pid() {
        orden_agents::endpoint::shown_by(pid);
    }
    let app = app.clone();
    shell.on_said(move |said| match said {
        Said::Launched { argv, cwd } => {
            use tauri_plugin_deep_link::DeepLinkExt as _;
            app.deep_link().handle_cli_arguments(argv.iter());
            crate::launch::second_launch_heard(&app, argv, cwd);
        }
        Said::Pressed { accelerator } => crate::hotkeys::shell_pressed(&app, &accelerator),
        #[cfg(any(windows, target_os = "macos"))]
        Said::TrayPicked { row } => orden_agents::shell::picked(&app, row.as_deref()),
        Said::MenuPicked { id } => menu_bar::picked(&id),
        #[cfg(target_os = "macos")]
        Said::Quit { by_key } => crate::lifecycle::shell_quits(&app, by_key),
        #[cfg(target_os = "macos")]
        Said::Layout => crate::hotkeys::layout_changed(&app),
        #[cfg(not(target_os = "macos"))]
        Said::Quit { .. } | Said::Layout => {}
        #[cfg(not(any(windows, target_os = "macos")))]
        Said::TrayPicked { .. } => {}
    });
}
pub(crate) fn shell() -> tauri_runtime::Result<&'static tauri_runtime_electron::Shell> {
    SHELL.get().ok_or(tauri_runtime::Error::FailedToSendMessage)
}
pub(crate) fn plugins(app: &tauri::AppHandle) -> tauri::Result<()> {
    app.plugin(menu_bar::plugin())
}
pub(crate) fn spelling(languages: Vec<String>) {
    if let Err(error) = shell().and_then(|shell| shell.spelling(languages)) {
        eprintln!("spelling: the shell could not be told: {error}");
    }
}
#[cfg(any(windows, target_os = "macos"))]
pub(crate) fn tray(_app: &tauri::AppHandle, shown: Option<orden_agents::shell::TrayShown>) {
    use tauri_runtime_electron::wire::{Tray, TrayRow};

    let tray = shown.map(|shown| Tray {
        tooltip: shown.tooltip,
        rows: shown
            .rows
            .into_iter()
            .map(|(id, text)| TrayRow { id: id.to_owned(), text })
            .collect(),
    });
    if let Err(error) = shell().and_then(|shell| shell.tray(tray)) {
        eprintln!("tray: the shell could not be told: {error}");
    }
}
fn stood_in(payload: &tauri::ipc::InvokeBody) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Json(said) = payload else {
        return Err("no action was named".to_owned());
    };
    let action: StandIn = serde_json::from_value(said.get("action").cloned().unwrap_or_default())
        .map_err(|error| error.to_string())?;
    shell().and_then(|shell| shell.stand_in(action)).map_err(|error| error.to_string())
}
pub(crate) fn restart(app: &tauri::AppHandle) {
    let args =
        app.env().args_os.iter().skip(1).map(|one| one.to_string_lossy().into_owned()).collect();
    if SHELL.get().is_some_and(|shell| shell.relaunch(args).is_ok()) {
        app.exit(tauri::RESTART_EXIT_CODE);
    }
}
pub(crate) fn process() -> tauri::plugin::TauriPlugin<orden_base::Engine> {
    tauri::plugin::Builder::new("process")
        .invoke_handler(tauri::generate_handler![process::restart])
        .build()
}
mod process {
    #[tauri::command]
    pub(super) fn restart(app: tauri::AppHandle) {
        super::restart(&app);
    }
}
pub(crate) fn kept(
    invoke: tauri::ipc::Invoke<orden_base::Engine>,
) -> Option<tauri::ipc::Invoke<orden_base::Engine>> {
    let command = invoke.message.command();
    if SHELL_BRINGS.contains(&command) {
        invoke.resolver.reject("the Electron shell brings its own updates");
        return None;
    }
    if SHELL_RESTARTS.contains(&command) {
        restart(invoke.message.webview_ref().app_handle());
        invoke.resolver.resolve(());
        return None;
    }
    if command == SHELL_STANDS_IN {
        match stood_in(invoke.message.payload()) {
            Ok(()) => invoke.resolver.resolve(()),
            Err(why) => invoke.resolver.reject(why),
        }
        return None;
    }
    Some(invoke)
}
pub(crate) fn try_browser_pipe() {}
pub(crate) fn take_ui_window(
    context: &mut tauri::Context,
) -> Option<tauri::utils::config::WindowConfig> {
    let windows = &mut context.config_mut().app.windows;
    if windows.is_empty() {
        return None;
    }
    Some(windows.remove(0))
}
pub(crate) fn ui_window<'a, M: tauri::Manager<orden_base::Engine>>(
    manager: &'a M,
    config: &tauri::utils::config::WindowConfig,
) -> Result<tauri::WebviewWindowBuilder<'a, orden_base::Engine, M>, Box<dyn std::error::Error>> {
    let building =
        tauri::WebviewWindowBuilder::from_config(manager, config)?.devtools(cfg!(debug_assertions));
    #[cfg(not(any(target_os = "macos", windows)))]
    let building = building.disable_drag_drop_handler();
    orden_web::page_scale::read_chosen(manager.app_handle());
    orden_carry::kept::read_kept(manager.app_handle());
    Ok(own_window(building)
        .initialization_script(orden_carry::old_home::script())
        .initialization_script(orden_carry::old_engine::script()))
}
pub(crate) fn own_window<M: tauri::Manager<orden_base::Engine>>(
    building: tauri::WebviewWindowBuilder<'_, orden_base::Engine, M>,
) -> tauri::WebviewWindowBuilder<'_, orden_base::Engine, M> {
    #[cfg(target_os = "macos")]
    let building = building.traffic_light_position(tauri::LogicalPosition::new(LIGHTS.0, LIGHTS.1));
    building
        .initialization_script(orden_carry::kept::kept_script())
        .initialization_script(orden_web::page_drag::SCRIPT)
        .initialization_script(orden_system::gpu::SCRIPT)
        .initialization_script(orden_web::page_scale::SCRIPT)
        .initialization_script(orden_web::keyboard::PRESS_SCRIPT)
        .initialization_script(orden_web::page_scheme::SCRIPT)
}
pub(crate) fn own_profile<M: tauri::Manager<orden_base::Engine>>(
    building: tauri::WebviewWindowBuilder<'_, orden_base::Engine, M>,
) -> tauri::WebviewWindowBuilder<'_, orden_base::Engine, M> {
    building
}
pub(crate) fn zooms(
    page: orden_web::engine::Page,
    _zooms: orden_web::engine::Zooms,
) -> orden_web::engine::Page {
    page
}
pub(crate) fn hear_keys() {}
pub(crate) fn menus(
    page: orden_web::engine::Page,
    _menus: orden_web::engine::Menus,
) -> orden_web::engine::Page {
    page
}
pub(crate) fn menu_pick(_id: u64, _command: Option<i32>) -> bool {
    false
}
pub(crate) fn dialogs(
    page: orden_web::engine::Page,
    _dialogs: orden_web::engine::Dialogs,
) -> orden_web::engine::Page {
    page
}
pub(crate) fn dialog_answer(_id: u64, _ok: bool, _text: Option<String>) -> bool {
    false
}
pub(crate) fn permissions(
    page: orden_web::engine::Page,
    _permissions: orden_web::engine::Permissions,
) -> orden_web::engine::Page {
    page
}
pub(crate) fn fails(
    page: orden_web::engine::Page,
    _fails: orden_web::engine::Fails,
) -> orden_web::engine::Page {
    page
}
pub(crate) fn permission_answer(_id: u64, _allow: bool) -> bool {
    false
}
pub(crate) fn zoom(_webview: &tauri::webview::PlatformWebview) -> f64 {
    1.0
}
pub(crate) fn page_id(
    _webview: &tauri::webview::PlatformWebview,
) -> Option<orden_web_engine::NativeWindow> {
    None
}
pub(crate) fn extensions_cdp(
    _method: &str,
    _params: &Value,
    _patience: Duration,
) -> Result<Value, String> {
    Err("the Electron shell has no extensions pipe".into())
}
pub(crate) mod devtools {
    use std::time::Duration;

    use serde_json::Value;
    use tauri::Webview;

    pub fn call(
        view: &Webview,
        session: Option<&str>,
        method: &str,
        params: &Value,
        patience: Duration,
    ) -> Result<Value, String> {
        if session.is_some() {
            return Err("the Electron shell carries no DevTools sessions yet".into());
        }
        super::shell().map_err(|error| error.to_string())?.devtools(
            view.label(),
            method,
            params.clone(),
            patience,
        )
    }
    pub fn tell(_view: &Webview, _session: Option<&str>, _said: Vec<(&'static str, Value)>) {}
    pub fn hear(
        _view: &Webview,
        _heard: impl Fn(&str, Option<&str>, &Value) + Send + Sync + 'static,
    ) -> Result<(), String> {
        Err("the Electron shell carries no DevTools calls yet".into())
    }
    pub fn let_go_of(_label: &str) {}
}
pub(crate) mod mute {
    pub(crate) fn mute(_view: &tauri::Webview, _muted: bool) -> Result<(), String> {
        Err("the Electron shell mutes its own pages".into())
    }
}
pub(crate) mod scheme {
    pub(crate) fn wear(
        _platform: &tauri::webview::PlatformWebview,
        _scheme: orden_web::page_scheme::Scheme,
    ) {
    }
}
pub(crate) mod certificate {
    pub(crate) fn served(
        _platform: &tauri::webview::PlatformWebview,
    ) -> Option<orden_web::web_certificate::Served> {
        None
    }
}
pub(crate) mod history {
    pub(crate) fn history(
        _platform: &tauri::webview::PlatformWebview,
    ) -> Option<orden_web::engine::Entries> {
        None
    }
}
pub(crate) mod renderer {
    pub(crate) fn run() {}
}
pub(crate) mod windowless {
    use std::sync::Arc;

    use orden_agent_web::quiet::{Owner, Said};
    use tauri::AppHandle;

    pub(crate) fn shared(_label: &str) -> Option<Arc<dyn orden_agent_web::engines::Windowless>> {
        None
    }
    pub fn build(
        _app: &AppHandle,
        _owner: &Owner,
        _store: Option<&str>,
        _size: (u32, u32),
        _going: Option<&str>,
    ) -> Result<(), String> {
        Err("the Electron shell makes no agent pages yet".into())
    }
    pub fn answer_dialog(_app: &AppHandle, _label: &str, _said: Said) -> Result<(), String> {
        Err("the Electron shell makes no agent pages yet".into())
    }
}
