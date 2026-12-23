#![cfg_attr(test, allow(clippy::string_slice))]
#[cfg(target_os = "linux")]
mod appearance;
#[cfg(desktop)]
mod engine;
#[cfg(desktop)]
mod handover;
#[cfg(desktop)]
mod hotkeys;
#[cfg(desktop)]
mod launch;
#[cfg(desktop)]
mod lifecycle;
#[cfg(desktop)]
mod quick_add;
#[cfg(test)]
mod scans;
#[cfg(desktop)]
mod shortcuts;
#[cfg(desktop)]
#[cfg(target_os = "macos")]
mod siri;
#[cfg(desktop)]
mod spelling;
mod uris;
#[cfg(desktop)]
mod window_drag;

#[cfg(desktop)]
use orden_base::one_app;
use orden_base::paths::{self, Picked};
use orden_base::{logs, trace, Engine};
use tauri::Manager;

macro_rules! commands {
    ($($desktop:tt)*) => {
        tauri::generate_handler![
            orden_notes::notes::read_note,
            orden_notes::notes::look_note,
            orden_notes::notes::write_note,
            orden_notes::notes::write_bytes,
            orden_notes::notes::delete_note,
            orden_notes::notes::rename_note,
            orden_notes::notes::copy_path,
            orden_notes::notes::create_folder,
            orden_notes::notes::fresh_folder,
            orden_notes::notes::delete_folder,
            orden_notes::notes::remove_empty_folder,
            orden_notes::notes::file_stamp,
            orden_notes::notes::set_file_times,
            orden_notes::notes::file_there,
            orden_documents::assets::held_at,
            orden_notes::notes::note_evicted,
            orden_notes::notes::path_taken,
            orden_notes::tree::read_tree,
            orden_documents::assets::read_asset,
            orden_documents::assets::read_file,
            orden_documents::assets::save_asset,
            orden_documents::work_pictures::agent_work_picture,
            orden_notes::highlights::read_highlights,
            orden_notes::highlights::write_highlights,
            orden_notes::papers::read_paper_text,
            orden_notes::papers::write_paper_text,
            orden_notes::papers::list_paper_texts,
            orden_search::search::search_space,
            orden_search::search::space_tags,
            orden_search::search::warm_search,
            orden_search::links::scan_links,
            orden_notes::themes::theme_dir,
            orden_notes::themes::list_themes,
            orden_notes::themes::read_theme,
            orden_notes::themes::write_theme,
            orden_notes::themes::remove_theme,
            orden_notes::themes::custom_css_path,
            orden_notes::themes::read_custom_css,
            orden_notes::themes::snippets_path,
            orden_notes::themes::read_snippets,
            orden_notes::themes::scratchpad_path,
            orden_notes::history::snapshot_note,
            orden_notes::history::list_snapshots,
            orden_notes::history::read_snapshot,
            orden_notes::history::purge_snapshots,
            orden_notes::history::rehome_snapshots,
            logs::log_dir,
            logs::write_log,
            logs::read_log,
            orden_notes::spaces::spaces_root,
            orden_notes::spaces::list_spaces,
            orden_notes::spaces::create_space,
            orden_notes::spaces::rename_space,
            orden_notes::spaces::delete_space,
            orden_notes::trash::trash_item,
            orden_notes::trash::trash_words,
            orden_notes::trash::list_trash,
            orden_notes::trash::restore_trash,
            orden_notes::trash::purge_trash,
            orden_notes::trash::purge_trash_older_than,
            uris::take_startup_uris,
            trace::trace_startup,
            orden_store::sync_store::sync_store_open,
            orden_store::sync_store::sync_store_close,
            orden_store::sync_store::sync_store_read,
            orden_store::sync_store::sync_store_write,
            orden_store::sync_store::sync_store_clean_exit,
            orden_store::sync_store::sync_store_forget,
            orden_store::sync_store::sync_store_device,
            orden_store::sync_store::chats::chat_store_read,
            orden_store::sync_store::chats::chat_store_write,
            orden_store::sync_store::chats::chat_store_forget,
            orden_notes::space_watch::space_watch,
            orden_notes::space_watch::space_unwatch,
            orden_notes::space_watch::space_scan,
            orden_notes::space_watch::working_watch,
            orden_notes::space_watch::working_unwatch,
            orden_notes::space_watch::working_scan,
            orden_notes::space_watch::file_identity,
            orden_notes::space_watch::root_there,
            orden_notes::space_watch::root_identity,
            $($desktop)*
        ]
    };
}
#[cfg(desktop)]
macro_rules! desktop_commands {
    () => {
        commands![
            orden_store::ai_accounts::ai_accounts_read,
            orden_store::ai_accounts::ai_accounts_write,
            orden_store::ai_threads::ai_threads_list,
            orden_store::ai_threads::ai_thread_read,
            orden_store::ai_threads::ai_thread_write,
            orden_store::ai_threads::ai_thread_delete,
            orden_store::ai_threads::ai_threads_forget,
            orden_agents::endpoint::automation_result,
            orden_agents::endpoint::automation_listening,
            orden_agents::endpoint::automation_claim,
            orden_agents::grants::agents_read,
            orden_agents::grants::agents_write,
            orden_agents::grants::agents_mint,
            orden_agents::commands::agents_stop,
            orden_agents::commands::agents_resume,
            orden_agents::commands::agents_answer,
            orden_agents::commands::agents_keep_always,
            orden_agents::commands::agents_ask,
            orden_agents::commands::agents_paths,
            orden_agents::commands::agents_dialog_path,
            orden_agents::commands::agents_picture,
            orden_agent_web::commands::agents_state,
            orden_agents::commands::agents_log,
            orden_agents::commands::agents_log_after,
            orden_agents::commands::agents_log_days,
            orden_agents::commands::agents_log_clear,
            orden_agent_web::commands::agents_adopt,
            orden_agent_web::commands::agents_peek,
            orden_agent_web::commands::agents_capture,
            orden_agents::shell::agents_shell,
            orden_agents::shell::agents_hold,
            quick_add::quick_add_key,
            hotkeys::global_keys,
            hotkeys::global_keys_change,
            quick_add::quick_add_hide,
            quick_add::quick_add_tall,
            orden_agents::shell::tray_keep,
            orden_reminders::reminders::reminders_set,
            orden_reminders::reminders::reminders_taken,
            orden_reminders::reminders::reminders_quietly,
            orden_reminders::notices::notice_show,
            orden_reminders::notices::notice_clear,
            orden_ai::mcp::program::mcp_program,
            orden_mcp_client::commands::mcp_import,
            orden_mcp_client::commands::mcp_import_scan,
            orden_mcp_client::commands::mcp_server_remove,
            orden_mcp_client::commands::mcp_server_restart,
            orden_mcp_client::commands::mcp_server_save,
            orden_mcp_client::commands::mcp_server_sign_in,
            orden_mcp_client::commands::mcp_server_sign_out,
            orden_mcp_client::commands::mcp_server_switch,
            orden_mcp_client::commands::mcp_servers,
            orden_mcp_client::commands::mcp_tool_permission,
            orden_ai::ai_agent::ai_agent_tools,
            orden_ai::ai_agent::ai_agent_call,
            orden_ai::ai_agent::ai_agent_context,
            orden_ai::ai_cli::ai_cli_status,
            orden_ai::ai_cli::ai_cli_forget,
            orden_ai::ai_cli::ai_cli_enroll_read,
            orden_ai::ai_cli::ai_cli_enroll_write,
            orden_ai::ai_cli::ai_cli_ask,
            orden_ai::ai_cli::ai_cli_stop,
            orden_opencode::commands::opencode_start,
            orden_opencode::commands::opencode_status,
            orden_opencode::commands::opencode_restart,
            orden_opencode::commands::opencode_stop,
            orden_opencode::commands::opencode_call,
            orden_opencode::commands::opencode_events_start,
            orden_opencode::commands::opencode_events_stop,
            orden_opencode::commands::opencode_engine,
            orden_opencode::commands::opencode_download,
            orden_opencode::commands::opencode_download_cancel,
            orden_opencode::commands::opencode_background,
            orden_opencode::commands::opencode_key_set,
            orden_opencode::commands::opencode_key_remove,
            orden_opencode::commands::opencode_keys,
            orden_ai::ai_cli::ai_cli_open,
            orden_ai::ai_cli::ai_cli_say,
            orden_ai::ai_cli::ai_cli_close,
            orden_ai::ai_cli::ai_cli_models,
            orden_ai::ai_cli::ai_cli_usage,
            orden_ai::ai_fetch::ai_fetch,
            orden_ai::ai_fetch::ai_fetch_stop,
            orden_secrets::chatgpt::chatgpt_sign_in,
            orden_secrets::chatgpt::chatgpt_keep,
            orden_secrets::chatgpt::chatgpt_account,
            orden_secrets::chatgpt::chatgpt_token,
            orden_secrets::chatgpt::chatgpt_sign_out,
            orden_system::link_preview::link_preview,
            orden_system::address::open_address,
            orden_system::appearance::set_frame,
            orden_system::ground::remember_ground,
            orden_import::apple_notes::read_apple_notes,
            orden_import::apple_notes::open_full_disk_access,
            orden_import::obsidian_vaults::obsidian_vaults,
            orden_import::obsidian_vaults::obsidian_vault_files,
            orden_import::obsidian_vaults::read_obsidian_file,
            orden_system::full_screen::window_fullscreen,
            window_drag::window_move_resize,
            orden_system::gpu::gpu_seen,
            orden_system::gpu::gpu_chosen,
            orden_system::gpu::gpu_choose,
            orden_crashes::crashes::crash_reports_waiting,
            orden_crashes::crashes::crash_hang_ended,
            orden_crashes::crashes::crash_report_sent,
            orden_crashes::crashes::crash_report_unsent,
            orden_crashes::crashes::crash_report_js,
            orden_crashes::crashes::crash_report_invariant,
            orden_crashes::crashes::crash_alive,
            orden_crashes::crashes::crash_context,
            orden_crashes::crashes::crash_leaving,
            orden_crashes::crashes::crash_drill,
            orden_carry::kept::kept_write,
            orden_carry::kept::kept_forget,
            orden_system::gpu::gpu_line,
            orden_web::page_scale::page_scale_seen,
            orden_web::page_scale::interface_zoom_chosen,
            orden_web::page_scale::interface_zoom_choose,
            orden_web::inside::web_inside,
            orden_web::inside::web_inside_choose,
            orden_web::page_scheme::page_scheme_seen,
            spelling::spell_languages,
            orden_system::fonts::font_families,
            window_drag::window_frame,
            orden_system::full_screen::window_is_fullscreen,
            orden_browsers::zen_profiles::zen_profiles,
            orden_browsers::zen_profiles::read_zen_file,
            orden_browsers::zen_profiles::read_zen_places,
            orden_browsers::browser_profiles::browser_profiles,
            orden_browsers::browser_profiles::read_browser_file,
            orden_browsers::firefox_profiles::read_firefox_places,
            orden_browsers::chromium_profiles::read_arc_sidebar,
            orden_browsers::browser_data::read_browser_icons,
            orden_browsers::safari::read_safari,
            orden_web::page_style::wear_page_styles,
            launch::take_startup_pages,
            launch::take_startup_pdfs,
            orden_documents::handed_pdfs::same_pdf,
            launch::new_window,
            launch::show_window,
            orden_notes::ahead::launch_ahead,
            orden_notes::ahead::remember_launch,
            orden_notes::outside::outside_spaces,
            orden_notes::outside::take_in_outside,
            orden_notes::outside::settle_outside,
            orden_carry::old_engine::old_engine_databases,
            orden_carry::old_engine::old_engine_databases_carried,
            orden_carry::old_home::former_homes,
            orden_carry::old_home::keep_after_move,
            orden_carry::old_home::drop_after_move,
            orden_system::default_browser::default_browser,
            orden_system::default_browser::make_default_browser,
            lifecycle::quit_confirmed,
            lifecycle::update_install_over,
            lifecycle::update_may_install,
            lifecycle::update_settled,
            orden_system::document_window::show_document,
            orden_system::menu_bar::hand_to_keyboard,
            orden_placement::placement::take_keyboard,
            orden_documents::pandoc::has_pandoc,
            orden_documents::pandoc::run_pandoc,
            orden_documents::pandoc::import_document,
            orden_documents::pdf::pdf_supported,
            orden_documents::pdf::print_pdf,
            orden_secrets::owner::owner_can,
            orden_secrets::owner::owner_check,
            orden_secrets::pass_stretch::pass_stretch,
            orden_secrets::secrets::secret_copies_forget,
            orden_secrets::secrets::secret_forget,
            orden_secrets::secrets::secret_read,
            orden_secrets::secrets::secret_write,
            orden_pty::terminal::terminal_shells,
            orden_pty::terminal::pty_spawn,
            orden_pty::terminal::pty_write,
            orden_pty::terminal::pty_resize,
            orden_pty::terminal::pty_seen,
            orden_pty::terminal::pty_busy,
            orden_pty::terminal::pty_folder,
            orden_pty::terminal::pty_usage,
            orden_pty::terminal::pty_program,
            orden_pty::terminal::pty_ssh,
            orden_pty::terminal::pty_kill,
            orden_pty::terminal::pty_detach,
            orden_pty::terminal::pty_held,
            orden_pty::terminal::pty_take,
            orden_pty::terminal::pty_name,
            orden_pty::terminal::pty_end,
            orden_pty::terminal::terminal_sessions,
            orden_pty::terminal::terminal_tmux,
            orden_pty::terminal::remote::remote_end,
            orden_pty::terminal::history::terminal_history_read,
            orden_pty::terminal::history::terminal_history_write,
            orden_pty::terminal::history::terminal_history_forget,
            orden_pty::terminal::remote::remote_hosts,
            orden_pty::terminal::remote::remote_keep,
            orden_pty::terminal::remote::remote_config_open,
            orden_pty::terminal::picture::local_image,
            orden_pty::terminal::picture::remote_image,
            orden_pty::terminal::picture::remote_shell,
            orden_system::updates::check_update,
            orden_system::usage_held::usage_held,
            orden_system::system_update::system_update,
            engine::sandbox::sandbox_blocked,
            engine::sandbox::sandbox_allow,
            orden_system::package_manager::install_manager,
            orden_system::app_place::app_stuck,
            orden_system::app_place::move_to_applications,
            shortcuts::shortcuts_offered,
            shortcuts::open_shortcuts,
            shortcuts::shortcuts_added,
            shortcuts::shortcuts_added_taken,
            shortcuts::shortcuts_left_inbox,
            orden_web::web_tabs::web_open,
            orden_extensions::extensions::extensions_list,
            orden_extensions::extensions::extensions_install,
            orden_extensions::extensions::extensions_set,
            orden_extensions::extensions::extensions_remove,
            orden_extensions::extensions::extensions_update,
            orden_extensions::extensions::extensions_page,
            orden_extensions::extensions::extensions_named,
            orden_extensions::extensions::popup::extension_popup_open,
            orden_extensions::extensions::popup::extension_popup_place,
            orden_extensions::extensions::popup::extension_popup_close,
            orden_web::web_tabs::web_place,
            orden_web::keyboard::keyboard_watch,
            orden_web::keyboard::keyboard_pressed,
            orden_web::keyboard::keyboard_released,
            orden_web::keyboard::keyboard_here,
            orden_web::keyboard::keyboard_own,
            orden_web::keyboard::keyboard_went,
            orden_web::keyboard::keyboard_back,
            orden_web::web_keys::web_keys_take,
            orden_web::web_keys::web_keys_app,
            orden_web::keyboard::keyboard_into,
            orden_web::web_tabs::web_navigate,
            orden_web::web_tabs::web_step,
            orden_web::web_tabs::web_trail,
            orden_web::web_tabs::web_clip,
            orden_web::web_pass::web_pass_fill,
            orden_web::web_tabs::web_close,
            orden_web::web_tabs::web_look,
            orden_web::web_tabs::web_scroll,
            orden_web::web_tabs::web_zoom,
            orden_web::web_tabs::web_print,
            orden_web::web_tabs::web_devtools,
            orden_web::page_carry::page_carry,
            orden_web::page_carry::page_carry_end,
            orden_web::page_carry::page_carry_over,
            orden_web::web_certificate::web_certificate,
            orden_web::web_page::web_mute,
            orden_web::web_page::web_unfill,
            orden_web::web_pause::web_pause,
            orden_web::web_find::web_find,
            orden_web::web_find::web_find_stop,
            orden_web::web_tabs::web_shot,
            orden_web::web_tint::web_tint,
            orden_web::web_drawing::web_watch_drawing,
            orden_web::page_style::web_ground,
            orden_web::web_asks::web_menu_pick,
            orden_web::web_asks::web_dialog_answer,
            orden_web::web_asks::web_permission_answer,
            orden_web::web_page_ui::web_page_ui,
            orden_web::web_clear::web_clear,
            orden_dictation::dictation::dictation_local,
            orden_dictation::dictation::dictation_local_fetch,
            orden_dictation::dictation::dictation_local_remove,
            orden_dictation::dictation::dictation_local_open,
            orden_dictation::dictation::dictation_local_hear,
            orden_explorer::explorer::listing::explorer_list,
            orden_explorer::explorer::listing::explorer_places,
            orden_explorer::explorer::listing::explorer_facts,
            orden_explorer::explorer::listing::explorer_peek,
            orden_explorer::explorer::listing::explorer_open,
            orden_explorer::explorer::listing::explorer_icon,
            orden_explorer::explorer::changes::explorer_make,
            orden_explorer::explorer::changes::explorer_rename,
            orden_explorer::explorer::changes::explorer_write,
            orden_explorer::explorer::changes::explorer_trash,
            orden_explorer::explorer::changes::explorer_untrash,
            orden_explorer::explorer::changes::explorer_delete,
            orden_explorer::explorer::jobs::explorer_cancel,
            orden_explorer::explorer::jobs::explorer_clashes,
            orden_explorer::explorer::jobs::explorer_transfer,
            orden_explorer::explorer::jobs::explorer_put,
            orden_explorer::explorer::jobs::explorer_count,
            orden_explorer::explorer::jobs::explorer_search,
            orden_explorer::explorer::watch::explorer_watch,
            orden_explorer::explorer::watch::explorer_unwatch,
            orden_web::downloads::web_downloads,
            orden_web::downloads::web_download_open,
            orden_web::downloads::web_download_cancel,
            orden_web::web_state::web_merge,
            orden_web::web_state::web_copy,
            orden_system::presence::input_idle,
            orden_system::presence::device_name,
            orden_system::app_icon::app_icon,
            orden_system::time_sense::time_sense,
            orden_system::touchpad::touchpad_pan,
        ]
    };
}
#[cfg(mobile)]
#[allow(missing_docs, reason = "the entry point is written by a macro, which cannot document it")]
mod entry {
    #[tauri::mobile_entry_point]
    fn start() {
        super::run();
    }
}
#[cfg(all(desktop, not(feature = "cef")))]
compile_error!(
    "desktop builds from apps/desktop/src-tauri/linux/Cargo.toml: run scripts/linux-cef.sh first"
);
pub fn run() {
    trace::begin();
    #[cfg(desktop)]
    orden_base::outside::remember();
    #[cfg(target_os = "linux")]
    orden_base::linux::prepare();
    #[cfg(mobile)]
    run_on(tauri::Builder::default());
    #[cfg(desktop)]
    {
        let identifier = env!("ORDEN_IDENTIFIER");
        let Some(claim) = claimed(identifier) else {
            return;
        };
        if matches!(claim, one_app::Claim::Ours(_)) {
            orden_carry::old_home::carry_home(identifier);
            orden_carry::old_engine::carry_storage(identifier);
            if let Some(engine) = engine::cef_root() {
                orden_extensions::extensions::before_the_engine(&engine);
            }
            trace::follow(identifier);
        }
        run_on(tauri::Builder::default().runtime(engine::cef_runtime()), claim);
    }
}
#[cfg(desktop)]
fn claimed(identifier: &str) -> Option<one_app::Claim> {
    let turn = if launch::relaunched(&std::env::args_os().collect::<Vec<_>>()) {
        one_app::Turn::Relaunch
    } else {
        one_app::Turn::Start
    };
    let data = dirs::data_local_dir().map(|dir| dir.join(identifier));
    match one_app::claim(data.as_deref(), turn, ENDING, || handover::handed_over(identifier)) {
        one_app::Claim::HandedOver => None,
        claim => Some(claim),
    }
}
#[cfg(desktop)]
const ENDING: std::time::Duration = std::time::Duration::from_secs(30);
#[cfg(desktop)]
fn as_a_guest(builder: tauri::Builder<Engine>, mut context: tauri::Context) {
    let _ = engine::take_ui_window(&mut context);
    builder
        .setup(|_| {
            eprintln!("orden: another Orden runs on this data folder");
            std::process::exit(2);
        })
        .build(context)
        .unwrap_or_else(|error| {
            eprintln!("orden: another Orden runs on this data folder ({error})");
            std::process::exit(2);
        })
        .run(|_, _| {});
}
#[cfg(desktop)]
#[must_use]
pub fn terminal_hold() -> Option<i32> {
    std::env::args_os()
        .nth(1)
        .is_some_and(|first| first == orden_pty::terminal::hold::MODE)
        .then(orden_pty::terminal::hold::serve)
}
#[cfg(desktop)]
#[must_use]
pub fn cef_helper() -> bool {
    if !std::env::args_os().any(|arg| arg.as_encoded_bytes().starts_with(b"--type=")) {
        return false;
    }
    engine::renderer::run();
    true
}
pub fn run_on(builder: tauri::Builder<Engine>, #[cfg(desktop)] claim: one_app::Claim) {
    #[cfg(desktop)]
    if orden_placement::foreground::hold() {
        eprintln!(
            "orden: this probe started able to take the foreground; it is locked (see src-tauri/crates/placement/src/foreground.rs)"
        );
    }
    #[cfg_attr(
        not(desktop),
        allow(unused_mut, reason = "a phone has no window in the config to take out of it")
    )]
    let mut context = tauri::generate_context!();
    #[cfg(desktop)]
    let builder = match claim {
        one_app::Claim::Ours(folder) => builder.manage(folder),
        one_app::Claim::Guest | one_app::Claim::HandedOver => {
            as_a_guest(builder, context);
            return;
        }
    };
    #[cfg(desktop)]
    trace::mark("engine chosen");
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_single_instance::init(launch::second_launch_heard))
        .manage(launch::Pending::default())
        .manage(launch::restart_env());
    #[cfg(desktop)]
    let builder = lifecycle::managed(builder);
    #[cfg(desktop)]
    trace::mark("plugins: updater, dialog, process, one instance");
    let builder = links_out_and_in(builder);
    trace::mark("plugins: opener, os, deep link");
    let builder = builder
        .manage(orden_store::sync_store::Stores::default())
        .manage(orden_notes::space_watch::Watching::default())
        .manage(orden_notes::space_watch::Working::default());
    #[cfg(desktop)]
    let builder = builder.manage(orden_agents::endpoint::Waiting::default());
    #[cfg(desktop)]
    let builder = orden_placement::placement::managed(orden_web::web_tabs::managed(builder));
    #[cfg(desktop)]
    let builder = orden_pty::terminal::managed(builder);
    #[cfg(desktop)]
    let builder = builder
        .manage(orden_explorer::explorer::reach::Explored::default())
        .manage(orden_explorer::explorer::watch::Watching::default());
    #[cfg(desktop)]
    let builder =
        builder.manage(std::sync::Arc::new(orden_dictation::dictation::Loaded::default()));
    #[cfg(desktop)]
    let builder = builder
        .manage(orden_ai::ai_cli::Asks::default())
        .manage(orden_secrets::chatgpt::ChatGpt::default());
    #[cfg(desktop)]
    let builder = builder.invoke_handler(named(desktop_commands!()));
    #[cfg(target_os = "ios")]
    let builder = builder.invoke_handler(commands![
        orden_documents::phone_print::print_page,
        orden_secrets::owner::owner_can,
        orden_secrets::owner::owner_check,
        orden_secrets::pass_stretch::pass_stretch,
        orden_secrets::secrets::secret_copies_forget,
        orden_secrets::secrets::secret_forget,
        orden_secrets::secrets::secret_read,
        orden_secrets::secrets::secret_write,
    ]);
    #[cfg(target_os = "android")]
    let builder = builder.invoke_handler(commands![]);
    #[cfg(target_os = "ios")]
    let builder = builder.plugin(orden_phone_reminders::init());
    trace::mark("commands registered");
    #[cfg(desktop)]
    let ui = engine::take_ui_window(&mut context);
    let builder = pages_that_end(builder);
    #[cfg(desktop)]
    let builder = builder.setup(move |app| {
        let made = ready(app, ui.as_ref());
        if let Some(Err(error)) = app.try_state::<one_app::DataFolder>().map(|folder| folder.ready()) {
            logs::say(
                app.handle(),
                "warn",
                &format!("the data folder's ready lock could not be taken, so later starts wait for this Orden to end: {error}"),
            );
        }
        made
    });
    #[cfg(not(desktop))]
    let builder = builder.setup(|app| ready(app, None));
    builder
        .build(context)
        .unwrap_or_else(|error| {
            eprintln!("Orden could not start: {error}");
            std::process::exit(1);
        })
        .run(on_event);
}
fn pages_that_end(builder: tauri::Builder<Engine>) -> tauri::Builder<Engine> {
    #[cfg(desktop)]
    let builder = builder.on_web_content_process_terminate(|view, ended| {
        let Some(why) = why_ended(ended.reason) else { return };
        orden_crashes::crashes::page_ended(view.label(), why);
        if view.label() == view.window().label() {
            if !reloaded_lately() {
                let _ = view.reload();
            }
        } else {
            orden_web::web_page::ended(view);
        }
    });
    builder
}
#[cfg(desktop)]
fn reloaded_lately() -> bool {
    use std::sync::atomic::{AtomicU64, Ordering};
    const AGAIN_AFTER: u64 = 10_000;
    static RELOADED: AtomicU64 = AtomicU64::new(0);
    let now = orden_base::clock::now();
    let last = RELOADED.swap(now, Ordering::Relaxed);
    last != 0 && now.saturating_sub(last) < AGAIN_AFTER
}
#[cfg(desktop)]
fn why_ended(reason: tauri::webview::WebContentProcessTerminationReason) -> Option<&'static str> {
    use tauri::webview::WebContentProcessTerminationReason as Reason;
    Some(match reason {
        Reason::Normal => return None,
        Reason::Abnormal => "ended abnormally",
        Reason::Killed => "killed",
        Reason::Crashed => "crashed",
        Reason::OutOfMemory => "out of memory",
        Reason::LaunchFailed => "could not start",
        Reason::IntegrityFailure => "failed its integrity check",
        _ => "ended for no reason given",
    })
}
fn links_out_and_in(builder: tauri::Builder<Engine>) -> tauri::Builder<Engine> {
    #[cfg(desktop)]
    let builder = builder.on_page_load(|webview, payload| {
        if payload.event() == tauri::webview::PageLoadEvent::Started {
            if webview.label() == webview.window().label() {
                orden_web::web_orphans::app_reloaded(webview.app_handle(), webview.label());
                orden_extensions::extensions::popup::app_reloaded(
                    webview.app_handle(),
                    webview.label(),
                );
            }
            orden_pty::terminal::page_started(webview);
            orden_explorer::explorer::watch::window_gone(webview.app_handle(), webview.label());
            if let Some(waiting) = webview.try_state::<orden_agents::endpoint::Waiting>() {
                waiting.forget(webview.label());
            }
            if let Some(pending) = webview.try_state::<launch::Pending>() {
                pending.forget(webview.label());
            }
            orden_ai::ai_cli::page_started(webview.app_handle(), webview.label());
        }
    });
    builder
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_deep_link::init())
        .manage(Picked::default())
        .manage(uris::Pending::default())
}
#[cfg(desktop)]
fn named(
    answer: impl Fn(tauri::ipc::Invoke<Engine>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<Engine>) -> bool + Send + Sync + 'static {
    move |invoke| {
        let command = invoke.message.command();
        orden_crashes::crashes::crumb(command);
        let _doing = orden_crashes::stall::doing(command);
        answer(invoke)
    }
}
fn on_event(app: &tauri::AppHandle<Engine>, event: tauri::RunEvent) {
    #[cfg(desktop)]
    lifecycle::on_event(app, event);
    #[cfg(not(desktop))]
    let _ = (app, event);
}
#[cfg(desktop)]
fn hearing(handle: &tauri::AppHandle) {
    #[cfg(target_os = "linux")]
    appearance::follow();
    orden_web::page_carry::forget_carried(handle);
    #[cfg(windows)]
    orden_system::touchpad::start(handle);
    #[cfg(windows)]
    std::thread::spawn(orden_system::shell_menu::forget);
}
#[cfg(desktop)]
fn reminders_started(handle: &tauri::AppHandle) {
    orden_reminders::reminders::start(
        handle,
        orden_reminders::reminders::Host {
            #[cfg(target_os = "macos")]
            reopen: launch::reopen,
            quit_now: lifecycle::quit_now,
            in_tray: orden_agents::shell::in_tray,
            notify: orden_agents::shell::notify,
        },
    );
}
#[cfg(desktop)]
fn engine_started(handle: &tauri::AppHandle<Engine>) {
    #[cfg(target_os = "linux")]
    orden_web::chromium_pump::start(handle);
    orden_web::page_scale::start(handle);
    orden_documents::pdf::hand_engine(orden_documents::pdf::Engine {
        profile: engine::own_profile,
        call: engine::devtools::call,
    });
    orden_extensions::extensions::tabs::start(handle, |app, url, kept| {
        launch::hand_over_page(app, url, kept.store, kept.private);
    });
    orden_extensions::extensions::preinstall(handle);
}
#[cfg(desktop)]
fn first_of_all(handle: &tauri::AppHandle) {
    orden_crashes::crashes::start(handle);
    engine::devtools::mark_window_thread();
    orden_crashes::crashes::hand_engine(orden_crashes::crashes::Engine {
        watch_page: engine::page_stack::watch,
        page_stack: engine::page_stack::stack,
        waits_refused: tauri_runtime_cef::self_waits_refused,
    });
    trace::mark("crash reports");
    orden_ai::mcp::home::name(orden_ai::mcp::home::Named {
        identifier: env!("ORDEN_IDENTIFIER"),
        version: env!("ORDEN_VERSION"),
    });
    orden_web::engine::hand(orden_web::engine::Engine {
        page_id: engine::page_id,
        call: engine::devtools::call,
        tell: engine::devtools::tell,
        hear: |view, heard| engine::devtools::hear(view, heard),
        let_go_of: engine::devtools::let_go_of,
        mute: engine::mute::mute,
        wear: engine::scheme::wear,
        served: engine::certificate::served,
        zooms: engine::zooms,
        asks: engine::asks,
        menu_pick: tauri_runtime_cef::answer_context_menu,
        dialog_answer: engine::dialog_answer,
        permission_answer: tauri_runtime_cef::answer_permission,
        fails: engine::fails,
        chrome_page: engine::chrome_page,
        pick_folder: tauri_runtime_cef::pick_folder_for,
        history: engine::history::history,
    });
    engine::hear_keys();
    orden_agent_web::engines::hand(orden_agent_web::engines::Pages {
        page: engine::windowless::shared,
        build: engine::windowless::build,
    });
    orden_agents::hand(orden_agents::Host {
        answer: orden_agent_web::answer,
        lent: orden_ai::ai_agent::lent,
        close_tabs: |app| orden_agent_web::tabs::close_all(app, None),
        left: orden_agent_web::tabs::bye,
        page_up: launch::page_up,
        hold_stop: |app, key| hotkeys::hold(app, hotkeys::Which::StopAgents, key),
        quit: lifecycle::quit,
        shown: launch::shown,
    });
    orden_system::updates::hand_lifecycle(orden_system::updates::Lifecycle {
        quit: lifecycle::quit,
        before_installer: lifecycle::before_installer,
    });
    #[cfg(windows)]
    {
        let app = handle.clone();
        tauri_runtime_cef::hear_session_end(move || lifecycle::quit_as_the_system_asks(&app));
    }
    paths::decide_spaces(handle);
    if let Ok(config) = paths::config_dir(handle) {
        let _ = std::fs::remove_file(config.join("dns.json"));
    }
}
fn ready(
    app: &mut tauri::App,
    ui: Option<&tauri::utils::config::WindowConfig>,
) -> Result<(), Box<dyn std::error::Error>> {
    trace::mark("app built, window created");
    let handle = app.handle();
    #[cfg(desktop)]
    first_of_all(handle);
    #[cfg(desktop)]
    orden_notes::ahead::start(handle);
    #[cfg(target_os = "macos")]
    orden_system::menu_bar::leave_out_system_rows();
    if let Ok(root) = paths::spaces_dir(handle) {
        let _ = handle.asset_protocol_scope().allow_directory(&root, true);
    }
    paths::hear_picks(handle);
    trace::mark("asset scope");
    uris::watch(handle);
    #[cfg(desktop)]
    reminders_started(handle);
    trace::mark("deep links");
    #[cfg(desktop)]
    orden_agents::endpoint::start(handle);
    #[cfg(desktop)]
    trace::mark("automation endpoint");
    #[cfg(desktop)]
    {
        let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
        let cwd = std::env::current_dir().unwrap_or_default();
        launch::hold_handed(handle, &args, &cwd);
        quick_add::asked_at_launch(&args);
        trace::mark(if orden_base::handed::for_a_link(&args) {
            "launch arguments, a link's"
        } else {
            "launch arguments"
        });
    }
    #[cfg(not(desktop))]
    trace::mark("launch arguments");
    #[cfg(desktop)]
    hearing(handle);
    #[cfg(desktop)]
    engine_started(handle);
    #[cfg(desktop)]
    orden_system::appearance::read_chosen(handle);
    #[cfg(desktop)]
    if let Some(config) = ui {
        let config = orden_placement::placement::restored(handle, config);
        trace::mark("window placement");
        let building = orden_system::appearance::own_frame(engine::ui_window(app, &config)?);
        if let Some(at) = orden_placement::placement::away() {
            let window = orden_placement::placement::built_away(building, at)?;
            orden_crashes::stall::watch_page(handle, window.as_ref(), "the window's");
        } else if uris::launched_quietly(handle) {
            let window = building.visible(false).build()?;
            orden_placement::top_edge::mind(&window.as_ref().window());
            orden_crashes::stall::watch_page(handle, window.as_ref(), "the window's");
        } else {
            let colour = orden_system::ground::remembered(handle);
            let at_once = colour.is_some() && !cfg!(target_os = "macos");
            let building = match colour {
                Some(colour) => building.background_color(colour),
                None => building,
            };
            let window = orden_placement::placement::settled(building.visible(at_once))?;
            orden_placement::top_edge::mind(&window.as_ref().window());
            orden_crashes::stall::watch_page(handle, window.as_ref(), "the window's");
            if !at_once {
                #[cfg(target_os = "macos")]
                orden_system::lights::hold(&window);
                window.show()?;
                orden_placement::placement::raised(&window.as_ref().window());
            }
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = ui;
        if let Some(window) = app.get_window("main") {
            window.show()?;
        }
    }
    #[cfg(desktop)]
    if let Some(pending) = handle.try_state::<launch::Pending>() {
        pending.launched();
    }
    trace::mark("window shown");
    #[cfg(desktop)]
    watched(handle);
    trace::write(handle);
    #[cfg(desktop)]
    kept_listed(handle);
    Ok(())
}
#[cfg(desktop)]
fn kept_listed(handle: &tauri::AppHandle<Engine>) {
    orden_carry::old_home::say_left(handle);
    orden_system::default_browser::keep_registered(handle);
    orden_ai::ai_cli::keep_enrolled(handle);
    orden_secrets::retired_chats::clear_leftovers(handle);
}
#[cfg(desktop)]
fn watched(handle: &tauri::AppHandle) {
    logs::say(
        handle,
        "info",
        &format!("started Orden {} (pid {})", handle.package_info().version, std::process::id()),
    );
    handover::said(handle);
    if let Some(why) = handle.try_state::<one_app::DataFolder>().and_then(|folder| folder.unheld())
    {
        logs::say(
            handle,
            "warn",
            &format!("nothing keeps a second Orden off the data folder: {why}"),
        );
    }
    orden_crashes::stall::start(handle);
}
#[cfg(test)]
pub(crate) fn app_dir() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).to_path_buf()
}
#[cfg(test)]
pub(crate) fn sources() -> Vec<(String, std::path::PathBuf)> {
    let app = app_dir();
    let mut roots = vec![(String::new(), app.join("src"))];
    for one in std::fs::read_dir(app.join("crates")).expect("the crates").flatten() {
        let name = one.file_name().to_string_lossy().into_owned();
        roots.push((format!("crates/{name}/src/"), one.path().join("src")));
    }
    let mut found = Vec::new();
    for (prefix, root) in roots {
        let mut pending = vec![root.clone()];
        while let Some(dir) = pending.pop() {
            for entry in std::fs::read_dir(&dir).expect("the sources").flatten() {
                let path = entry.path();
                if path.is_dir() {
                    pending.push(path);
                    continue;
                }
                let name = orden_base::paths::relative_to(&root, &path);
                if prefix.is_empty() && name == "scans.rs" {
                    continue;
                }
                found.push((format!("{prefix}{name}"), path));
            }
        }
    }
    found
}
#[cfg(test)]
mod tests {
    fn app_page_load_hooks(text: &str) -> usize {
        let mut signature = String::new();
        let mut opening = false;
        let mut hooks = 0;
        for line in text.lines() {
            let head = line.trim_start().split('(').next().unwrap_or_default();
            if (head.starts_with("fn ") || head.starts_with("pub") || head.starts_with("async "))
                && head.contains("fn ")
            {
                signature.clear();
                opening = true;
            }
            if opening {
                signature.push_str(line);
                opening = !line.contains('{');
            }
            if line.contains(".on_page_load(") && signature.contains("tauri::Builder<") {
                hooks += 1;
            }
        }
        hooks
    }
    #[test]
    fn the_data_folder_is_claimed_and_carried_before_the_engine_reads_it() {
        let source = std::fs::read_to_string(crate::app_dir().join("src").join("lib.rs"))
            .expect("the app's source");
        let run = &source[source.find("pub fn run() {").expect("run")..];
        let run = &run[..run.find("\n}\n").expect("the end of run")];
        let at = |word: &str| run.find(word).unwrap_or_else(|| panic!("run() calls {word}"));
        assert!(at("claimed(") < at("carry_home("));
        assert!(at("carry_home(") < at("carry_storage("));
        assert!(at("carry_storage(") < at("before_the_engine("));
        assert!(at("before_the_engine(") < at("engine::cef_runtime()"));
        assert!(at("claimed(") < at("trace::follow("));
    }
    #[test]
    fn the_app_has_one_page_load_hook_as_a_second_would_replace_it() {
        let mut hooks = Vec::new();
        for (name, path) in crate::sources() {
            if path.extension().is_some_and(|ext| ext == "rs") {
                let text = std::fs::read_to_string(&path).expect("a source");
                for _ in 0..app_page_load_hooks(&text) {
                    hooks.push(name.clone());
                }
            }
        }
        assert_eq!(hooks.len(), 1, "{hooks:?}");
        let second = "fn a(builder: tauri::Builder<Engine>) -> tauri::Builder<Engine> {\n    builder.on_page_load(|_, _| {})\n}\nfn b(view: WebviewBuilder) {\n    view.on_page_load(|_, _| {});\n}\n";
        assert_eq!(app_page_load_hooks(second), 1);
    }
}
#[cfg(test)]
mod space_locks {
    const WRITE_A_SPACE: [&str; 23] = [
        "write_note",
        "write_bytes",
        "delete_note",
        "rename_note",
        "copy_path",
        "create_folder",
        "fresh_folder",
        "delete_folder",
        "remove_empty_folder",
        "set_file_times",
        "trash_item",
        "trash_words",
        "restore_trash",
        "purge_trash",
        "purge_trash_older_than",
        "write_highlights",
        "save_asset",
        "rename_space",
        "delete_space",
        "print_pdf",
        "run_pandoc",
        "space_scan",
        "working_scan",
    ];
    const READ_A_SPACE: [&str; 28] = [
        "held_at",
        "read_asset",
        "same_pdf",
        "import_document",
        "explorer_list",
        "explorer_places",
        "read_highlights",
        "file_stamp",
        "file_there",
        "note_evicted",
        "path_taken",
        "settle_outside",
        "space_watch",
        "working_watch",
        "working_unwatch",
        "root_there",
        "root_identity",
        "file_identity",
        "spaces_root",
        "list_spaces",
        "read_tree",
        "scan_links",
        "warm_search",
        "search_space",
        "space_tags",
        "page_carry",
        "read_note",
        "look_note",
    ];
    const MAKE_A_SPACE: [&str; 2] = ["create_space", "take_in_outside"];
    const WRITE_A_SPACE_BEYOND_COMMANDS: [(&str, &str, &str, usize); 4] = [
        ("crates/agents/src/files.rs", "answer", "trees_of(", 1),
        ("crates/agents/src/files.rs", "answer", ".taken(", 1),
        ("crates/agents/src/http.rs", "request", "trees_of(", 1),
        ("crates/agents/src/http.rs", "saved", ".taken(", 2),
    ];
    const INTO_A_SPACE: [&str; 8] = [
        "in_spaces(",
        "chosen(",
        "below_spaces(",
        "a_space(",
        "walked_in_spaces(",
        "openable(",
        "spaces_dir(",
        "spaces_root(",
    ];
    fn calls(body: &str, name: &str) -> bool {
        body.match_indices(name)
            .any(|(at, _)| !body[..at].ends_with(|one: char| one.is_alphanumeric() || one == '_'))
    }
    fn ended(rest: &str) -> usize {
        rest.find("\n}\n").map_or(rest.len(), |at| at + 2)
    }
    fn commands() -> Vec<(String, String, String)> {
        let mut found = Vec::new();
        for (file, path) in crate::sources() {
            if !file.starts_with("crates/") {
                continue;
            }
            let source = std::fs::read_to_string(&path).expect("a source");
            let mut rest = source.as_str();
            while let Some(at) = rest.find("#[tauri::command") {
                rest = &rest[at..];
                let Some(named) = rest.find("fn ") else { break };
                let name: String = rest[named + 3..]
                    .chars()
                    .take_while(|one| one.is_alphanumeric() || *one == '_')
                    .collect();
                let end = ended(rest);
                found.push((file.clone(), name, rest[named.min(end)..end].to_string()));
                rest = &rest[end..];
            }
        }
        found
    }
    #[test]
    fn every_command_that_writes_a_space_takes_its_lock() {
        let found = commands();
        let mut late = Vec::new();
        for writer in WRITE_A_SPACE {
            let bodies: Vec<_> = found.iter().filter(|(_, name, _)| name == writer).collect();
            assert!(!bodies.is_empty(), "{writer} is no command");
            for (file, _, body) in bodies {
                if !calls(body, "trees_of(") {
                    late.push(format!("{file} {writer}"));
                }
            }
        }
        assert!(late.is_empty(), "writes a space without its lock: {late:#?}");
        let locked: Vec<String> = found
            .iter()
            .filter(|(_, name, body)| {
                READ_A_SPACE.iter().any(|one| name == one) && calls(body, "trees_of(")
            })
            .map(|(file, name, _)| format!("{file} {name}"))
            .collect();
        assert!(locked.is_empty(), "a read takes a space's lock: {locked:#?}");
        let unknown: Vec<String> = found
            .iter()
            .filter(|(_, name, body)| {
                INTO_A_SPACE.iter().any(|into| {
                    ["&app", "app"].iter().any(|app| calls(body, &format!("{into}{app}")))
                }) && !WRITE_A_SPACE
                    .iter()
                    .chain(&READ_A_SPACE)
                    .chain(&MAKE_A_SPACE)
                    .any(|one| name == one)
            })
            .map(|(file, name, _)| format!("{file} {name}"))
            .collect();
        assert!(unknown.is_empty(), "reaches a space, say whether it writes: {unknown:#?}");
    }
    #[test]
    fn every_writer_beyond_the_commands_takes_its_lock() {
        let sources = crate::sources();
        let late: Vec<_> = WRITE_A_SPACE_BEYOND_COMMANDS
            .iter()
            .filter(|&&(file, name, lock, times)| {
                let (_, path) = sources.iter().find(|(one, _)| one == file).expect("a source");
                let source = std::fs::read_to_string(path).expect("a source");
                let at = source.find(&format!("fn {name}(")).expect("the writer");
                let rest = &source[at..];
                rest[..ended(rest)].matches(lock).count() < times
            })
            .collect();
        assert!(late.is_empty(), "writes a space without its lock: {late:#?}");
    }
}
