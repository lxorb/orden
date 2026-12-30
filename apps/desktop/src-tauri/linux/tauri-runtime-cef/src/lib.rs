// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

#![allow(clippy::arc_with_non_send_sync)]
#![allow(clippy::too_many_arguments)]

#[cfg(target_os = "macos")]
mod accessibility;
mod capture;
mod chrome_page;
pub use chrome_page::{ChromePage, chrome_page};
mod cef_impl;
pub use cef_impl::lent::given_back;
pub use cef_impl::request_context::open_profile;
pub use runtime::self_waits_refused;
mod devtools;
mod dialog;
/// The `Last Version` breadcrumb in the root cache path, and what a rollback to an older CEF
/// does with the profile a newer one left there.
mod downgrade;
/// The diagnostic environment variables Chromium and CEF read, and the policy over them.
mod environment;
mod external_message_pump;
mod folder_pick;
pub use folder_pick::pick_folder_for;
mod frame;
pub use dialog::{
  NativeDialogKind, NativeDialogObservation, NativeDialogSnapshot, NativeDialogToken,
};
pub use environment::DebugEnvironment;
mod frame_navigation;
mod keys;
#[cfg(target_os = "linux")]
pub use keys::{AskedHook, hear_asked};
pub use keys::{
  FocusHook, FrontHook, GoneHook, KeyHook, TookHook, ask_in_front, hear_focus_taken, hear_gone, hear_keys,
};
#[cfg(target_os = "macos")]
pub use keys::{PressHook, hear_presses};
mod listeners;
/// The languages the user asked their operating system for.
mod locale;
mod macros;
mod js_dialog;
pub use js_dialog::{JsDialog, JsDialogEvent, JsDialogHandler, answer_js_dialog};
mod menu;
mod permission_ask;
pub use permission_ask::{PermissionAsk, PermissionAskHandler, PermissionEvent, answer_permission};
pub use menu::{ContextMenu, ContextMenuHandler, ContextMenuItem, answer_context_menu};
mod offscreen;
pub use offscreen::{CursorHandler, Offscreen, OffscreenView};
mod platform;
mod popup;
mod runtime;
// `SandboxPolicy` itself is public API and lives in `runtime`; this module holds the
// decision behind it.
mod sandbox;
pub use sandbox::sandbox_blocked_by_apparmor;
/// Helpers for the Chromium command line the runtime hands to CEF.
mod switches;
mod system_theme;
pub use system_theme::set_system_theme;
mod tauri_ext;
mod webview;
pub use devtools::{DevToolsMessageIdExhausted, allocate_devtools_message_id};
pub use frame::{FrameEvent, FrameEventHandler, FrameEventKind};
pub use frame_navigation::{FrameNavigationState, NativeDocumentToken};
mod window;
mod window_builder;
mod window_handle;

pub use cef::sys::CEF_API_VERSION_LAST;
#[cfg(windows)]
pub use platform::hear_session_end;
#[cfg(target_os = "macos")]
pub use platform::macos::setup_application as prepare_macos_application;
pub use runtime::*;
pub use tauri_ext::*;
/// Marks the application entry point so non-browser CEF processes (renderer, GPU, ...) are handled.
pub use tauri_macros::cef_entry_point;
pub use webview::*;
pub use window::{CefWindowDispatcher, NativeWindowToken};
pub use window_builder::WindowBuilderWrapper;
