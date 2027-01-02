// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use cef::ImplBrowserHost;
use tauri_runtime::dpi::PhysicalSize;
use tauri_utils::config::Color;
use windows::Win32::{
  Foundation::HWND,
  UI::Input::KeyboardAndMouse::EnableWindow,
  UI::WindowsAndMessaging::{
    DestroyWindow, SW_HIDE, SW_SHOW, SWP_NOACTIVATE, SWP_NOZORDER, SetWindowPos, ShowWindow,
  },
};

use crate::webview::AppWebview;

impl AppWebview {
  pub(crate) fn hwnd(&self) -> HWND {
    let hwnd = self.host.window_handle();
    HWND(hwnd.0 as _)
  }

  pub(crate) fn set_background_color(&self, _color: Option<Color>) {
    // TODO: might not be supported on Windows
  }

  pub(crate) fn apply_visible(&self, visible: bool) {
    unsafe {
      let _ = ShowWindow(self.hwnd(), if visible { SW_SHOW } else { SW_HIDE });
      let _ = EnableWindow(self.hwnd(), visible);
    }
  }

  /// Destroys CEF's own window for this browser, completing a close that
  /// `do_close` took over. CEF's browser window procedure reports
  /// `WindowDestroyed` back to CEF on `WM_NCDESTROY`.
  pub(crate) fn destroy_host_window(self) {
    let _ = unsafe { DestroyWindow(self.hwnd()) };
  }

  pub(crate) fn fill(&self, _scale: f64, size: PhysicalSize<u32>) {
    unsafe {
      let _ = SetWindowPos(
        self.hwnd(),
        None,
        0,
        0,
        size.width as i32,
        size.height as i32,
        SWP_NOZORDER | SWP_NOACTIVATE,
      );
    }
  }
}
