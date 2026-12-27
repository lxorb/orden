// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

mod application;
mod dock;
mod event_loop;
mod fullscreen;
mod keyboard;
mod monitor;
mod progress;
mod unhosted;
mod utils;
mod wake;
mod webview;
mod window;

pub use application::setup_application;
pub(crate) use application::{
  AppDelegate, AppDelegateEvent, activate_application, set_application_event_handler,
  set_application_theme,
};
pub(crate) use fullscreen::FullscreenTransition;
pub(crate) use keyboard::KeyboardHolder;
pub(crate) use unhosted::{keep_chrome_windows_away, put_out_of_sight};
pub(crate) use wake::MainThreadWake;
pub(crate) use window::nswindow;
