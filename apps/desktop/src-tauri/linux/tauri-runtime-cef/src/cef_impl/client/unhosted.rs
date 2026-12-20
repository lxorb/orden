// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! A browser Chrome makes by itself, through its own UI, rather than one the runtime made
//! or a page's popup: a tab an extension opens - its page about its own install, its
//! dashboard - with no Chrome window to put it in. Chrome puts it in a window of Chrome's
//! own, tab strip, address bar and all, which a desktop shows as Chromium (lxorb/orden#1148);
//! and with no client the browser is one nothing hears of and shutdown waits on. Its window
//! is taken off the screen as it is made, before it has an address; its first navigation is
//! where the address is, which is handed to [`crate::Cef::on_unhosted_tab`] with the profile
//! it was opened in - the application opens it where it opens pages of that profile
//! (lxorb/orden#1161, lxorb/orden-issues#1731) - and the navigation
//! cancelled and the browser closed, so the page never runs in it.

use std::sync::{Arc, OnceLock};

use cef::*;

pub(crate) enum Unhosted {
  Made(Browser),
  Closed(i32),
}

pub(crate) type Heard = dyn Fn(Unhosted) + Send + Sync;

wrap_life_span_handler! {
  struct UnhostedLifeSpanHandler {
    heard: Arc<Heard>,
  }

  impl LifeSpanHandler {
    fn on_after_created(&self, browser: Option<&mut Browser>) {
      let Some(browser) = browser else {
        return;
      };
      if let Some(host) = browser.host() {
        out_of_sight(&host);
      }
      (self.heard)(Unhosted::Made(browser.clone()));
    }

    fn on_before_close(&self, browser: Option<&mut Browser>) {
      if let Some(browser) = browser {
        (self.heard)(Unhosted::Closed(browser.identifier()));
      }
    }
  }
}

wrap_task! {
  struct OutOfSight {
    host: BrowserHost,
  }

  impl Task {
    fn execute(&self) {
      crate::platform::put_out_of_sight(self.host.window_handle());
    }
  }
}

pub(crate) fn out_of_sight(host: &BrowserHost) {
  crate::platform::put_out_of_sight(host.window_handle());
  post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut OutOfSight::new(host.clone())));
}

wrap_request_handler! {
  struct UnhostedRequestHandler {
    handler: Option<Arc<crate::UnhostedTabHandler>>,
  }

  impl RequestHandler {
    fn on_before_browse(
      &self,
      browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      request: Option<&mut Request>,
      _user_gesture: std::os::raw::c_int,
      _is_redirect: std::os::raw::c_int,
    ) -> std::os::raw::c_int {
      let (Some(browser), Some(frame), Some(request)) = (browser, frame, request) else {
        return 0;
      };
      let address = CefString::from(&request.url()).to_string();
      if frame.is_main() == 0 || address.is_empty() || address == "about:blank" {
        return 0;
      }
      log::info!("a window Chrome opened by itself, handed over as a tab: {address}");
      if let (Some(handler), Ok(url)) = (&self.handler, url::Url::parse(&address)) {
        handler(url, profile_of(browser));
      }
      if let Some(host) = browser.host() {
        crate::platform::put_out_of_sight(host.window_handle());
        host.close_browser(1);
      }
      1
    }
  }
}

fn profile_of(browser: &Browser) -> std::path::PathBuf {
  browser
    .host()
    .and_then(|host| host.request_context())
    .map(|context| CefString::from(&context.cache_path()).to_string())
    .unwrap_or_default()
    .into()
}

wrap_client! {
  struct UnhostedClient {
    handler: Option<Arc<crate::UnhostedTabHandler>>,
    heard: Arc<Heard>,
  }

  impl Client {
    fn life_span_handler(&self) -> Option<LifeSpanHandler> {
      Some(UnhostedLifeSpanHandler::new(self.heard.clone()))
    }

    fn request_handler(&self) -> Option<RequestHandler> {
      Some(UnhostedRequestHandler::new(self.handler.clone()))
    }
  }
}

static CLIENT: OnceLock<Client> = OnceLock::new();

pub(crate) fn serve(handler: Option<Arc<crate::UnhostedTabHandler>>, heard: Arc<Heard>) {
  let _ = CLIENT.set(UnhostedClient::new(handler, heard));
}

/// The client every browser Chrome's own UI makes is given.
pub(crate) fn client() -> Option<Client> {
  CLIENT.get().cloned()
}

const LAST_USED: &str = "profile.last_used";
const GLOBAL_PROFILE: &str = "Default";

wrap_preference_observer! {
  struct KeptOnGlobal {
    manager: PreferenceManager,
  }

  impl PreferenceObserver {
    fn on_preference_changed(&self, _name: Option<&CefString>) {
      kept_on_global(&self.manager);
    }
  }
}

fn kept_on_global(manager: &PreferenceManager) {
  let used = manager
    .preference(Some(&LAST_USED.into()))
    .map(|value| CefString::from(&value.string()).to_string());
  if used.as_deref() != Some(GLOBAL_PROFILE) {
    let _ = crate::cef_impl::preferences::set_preference(manager, LAST_USED, &GLOBAL_PROFILE.into());
  }
}

fn keep_on_global() {
  let Some(manager) = preference_manager_get_global() else {
    return;
  };
  kept_on_global(&manager);
  let mut observer = KeptOnGlobal::new(manager.clone());
  std::mem::forget(manager.add_preference_observer(Some(&LAST_USED.into()), Some(&mut observer)));
}

pub(crate) fn carry(request_context: &RequestContext) {
  static KEPT: std::sync::Once = std::sync::Once::new();
  KEPT.call_once(keep_on_global);
  let Some(mut client) = client() else {
    return;
  };
  let info = WindowInfo {
    runtime_style: RuntimeStyle::CHROME,
    ..Default::default()
  };
  browser_host_create_browser_sync(
    Some(&info),
    Some(&mut client),
    Some(&CefString::from("about:blank")),
    Some(&BrowserSettings::default()),
    None,
    Some(&mut request_context.clone()),
  );
}

