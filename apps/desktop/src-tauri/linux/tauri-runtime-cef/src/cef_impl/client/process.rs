// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::sync::{
  Arc,
  atomic::{AtomicBool, Ordering},
};

use cef::*;
use tauri_runtime::UserEvent;

use crate::runtime::{Message, RuntimeContext};

wrap_browser_process_handler! {
  pub(crate) struct TauriCefBrowserProcessHandler<T: UserEvent> {
    context: RuntimeContext<T>,
    context_initialized: Arc<AtomicBool>,
    deep_link_schemes: Vec<String>,
    // The `Cef::cef_api_version` override, if set.
    api_version: Option<i32>,
    unhosted_tab_handler: Option<Arc<crate::UnhostedTabHandler>>,
  }

  impl BrowserProcessHandler {
    fn on_context_initialized(&self) {
      #[cfg(target_os = "macos")]
      crate::platform::keep_chrome_windows_away();
      #[cfg(all(target_os = "linux", target_env = "gnu"))]
      crate::cef_impl::quiet::give_back_when_quiet(sys::cef_thread_id_t::TID_UI);
      let context = self.context.clone();
      crate::cef_impl::lent::on_all_back(move || {
        if context.sender.send(Message::AllLetGo).is_ok() {
          context.wake_event_loop();
        }
      });
      let context = self.context.clone();
      super::unhosted::serve(
        self.unhosted_tab_handler.clone(),
        Arc::new(move |unhosted| {
          if context.sender.send(Message::Unhosted(unhosted)).is_ok() {
            context.wake_event_loop();
          }
        }),
      );
      self.context_initialized.store(true, Ordering::SeqCst);
      self.context.wake_event_loop();
    }

    fn on_schedule_message_pump_work(&self, delay_ms: i64) {
      self.context.cef_pump.on_schedule_message_pump_work(delay_ms);
      self.context.wake_event_loop();
    }

    fn on_before_child_process_launch(&self, command_line: Option<&mut CommandLine>) {
      // Pass an overridden CEF API version to the child on its command line.
      // See `API_VERSION_SWITCH`.
      if let Some(command_line) = command_line
        && let Some(version) = self.api_version
      {
        command_line.append_switch_with_value(
          Some(&CefString::from(crate::runtime::API_VERSION_SWITCH)),
          Some(&CefString::from(version.to_string().as_str())),
        );
      }
    }

    fn default_client(&self) -> Option<Client> {
      super::unhosted::client()
    }

    fn on_already_running_app_relaunch(
      &self,
      command_line: Option<&mut CommandLine>,
      _current_directory: Option<&CefString>,
    ) -> std::os::raw::c_int {
      let Some(command_line) = command_line else {
        return 0;
      };
      let args = crate::cef_impl::given::list(|list| command_line.arguments(Some(list)));
      if let Some(first_arg) = args.first()
        && let Ok(url) = url::Url::parse(first_arg)
      {
        let scheme = url.scheme().to_string();
        if self.deep_link_schemes.iter().any(|s| s == &scheme) {
          let _ = self.context.send_message(Message::Opened(vec![url]));
          return 1;
        }
      }
      // TODO: add event
      1
    }
  }
}
