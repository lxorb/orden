// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::sync::{Arc, Mutex};

use cef::*;

pub(super) type FirstPage = Arc<Mutex<Option<String>>>;

wrap_load_handler! {
  pub struct TauriCefLoadHandler {
    on_page_load_handler: Option<Arc<tauri_runtime::webview::OnPageLoadHandler>>,
    frame_event_handler: Option<Arc<crate::FrameEventHandler>>,
    own_window: Option<tauri_runtime::window::WindowId>,
    first_page: FirstPage,
  }

  impl LoadHandler {
    fn on_loading_state_change(
      &self,
      browser: Option<&mut Browser>,
      is_loading: ::std::os::raw::c_int,
      _can_go_back: ::std::os::raw::c_int,
      _can_go_forward: ::std::os::raw::c_int,
    ) {
      if let Some(browser) = browser {
        if is_loading == 0
          && let Some(first) = self.first_page.lock().unwrap().clone()
        {
          crate::webview::post_load_initial_url(browser.clone(), first);
        }
        let mut frame = browser.main_frame();
        crate::frame::emit_frame_event(
          &self.frame_event_handler,
          Some(browser),
          frame.as_mut(),
          crate::FrameEventKind::LoadingStateChanged { is_loading: is_loading != 0 },
        );
      }
    }

    fn on_load_start(
      &self,
      browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      _transition_type: TransitionType,
    ) {
      let Some(frame) = frame else {
        return;
      };
      if let Some(window) = self.own_window.filter(|_| frame.is_main() != 0) {
        crate::js_dialog::drop_where(|_, one| one == window);
        crate::permission_ask::drop_for_window(window);
      }
      if let Some(page) = browser.as_ref().filter(|_| frame.is_main() != 0) {
        crate::js_dialog::drop_sign_ins(page.identifier());
      }
      let url = cef::CefString::from(&frame.url()).to_string();
      if let Ok(url) = url::Url::parse(&url) {
        let is_main = frame.is_main() != 0;
        if is_main {
          self.first_page.lock().unwrap().take();
        }
        crate::frame::emit_frame_event(
          &self.frame_event_handler,
          browser,
          Some(frame),
          crate::FrameEventKind::DocumentCommitted { url: url.clone() },
        );
        if is_main && let Some(handler) = &self.on_page_load_handler {
          handler(url, tauri_runtime::webview::PageLoadEvent::Started);
        }
      }
    }

    fn on_load_error(
      &self,
      browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      error_code: Errorcode,
      _error_text: Option<&CefString>,
      failed_url: Option<&CefString>,
    ) {
      let code = sys::cef_errorcode_t::from(error_code) as i32;
      if let Some(failed_url) = failed_url
        && let Ok(url) = url::Url::parse(&failed_url.to_string())
      {
        if code != sys::cef_errorcode_t::ERR_ABORTED as i32
          && frame.as_deref().is_some_and(|frame| frame.is_main() != 0)
        {
          self.first_page.lock().unwrap().take();
          if let Some(page) = browser.as_deref() {
            crate::js_dialog::drop_sign_ins(page.identifier());
          }
        }
        crate::frame::emit_frame_event(
          &self.frame_event_handler,
          browser,
          frame,
          crate::FrameEventKind::NavigationFailed { url, code },
        );
      }
    }

    fn on_load_end(
      &self,
      _browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      _http_status_code: ::std::os::raw::c_int,
    ) {
      let Some(handler) = &self.on_page_load_handler else {
        return;
      };
      let Some(frame) = frame else {
        return;
      };

      if frame.is_main() == 0 {
        return;
      }

      let url = cef::CefString::from(&frame.url()).to_string();
      if let Ok(url) = url::Url::parse(&url) {
        handler(url, tauri_runtime::webview::PageLoadEvent::Finished);
      }
    }
  }
}
