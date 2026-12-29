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

use crate::cef_impl::lent::{Lent, given_back};

pub(crate) enum Unhosted {
  Made(Browser),
  Closed(i32),
}

pub(crate) type Heard = dyn Fn(Unhosted) + Send + Sync;

wrap_life_span_handler! {
  pub(super) struct UnhostedLifeSpanHandler {
    heard: Arc<Heard>,
  }

  impl LifeSpanHandler {
    fn on_before_popup(
      &self,
      _browser: Option<&mut Browser>,
      _frame: Option<&mut Frame>,
      _popup_id: std::os::raw::c_int,
      _target_url: Option<&CefString>,
      _target_frame_name: Option<&CefString>,
      _target_disposition: WindowOpenDisposition,
      _user_gesture: std::os::raw::c_int,
      _popup_features: Option<&PopupFeatures>,
      _window_info: Option<&mut WindowInfo>,
      client: Option<&mut Option<Client>>,
      _settings: Option<&mut BrowserSettings>,
      extra_info: Option<&mut Option<DictionaryValue>>,
      _no_javascript_access: Option<&mut i32>,
    ) -> std::os::raw::c_int {
      given_back(client, extra_info);
      0
    }

    fn on_before_dev_tools_popup(
      &self,
      _browser: Option<&mut Browser>,
      _window_info: Option<&mut WindowInfo>,
      client: Option<&mut Option<Client>>,
      _settings: Option<&mut BrowserSettings>,
      extra_info: Option<&mut Option<DictionaryValue>>,
      _use_default_window: Option<&mut std::os::raw::c_int>,
    ) {
      given_back(client, extra_info);
    }

    fn on_after_created(&self, browser: Option<&mut Browser>) {
      let Some(browser) = browser else {
        return;
      };
      if let Some(host) = browser.host() {
        crate::platform::put_out_of_sight(host.window_handle());
        post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut OutOfSight::new(host)));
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
      if frame.is_main() == 0 {
        return 0;
      }
      let address = CefString::from(&request.url()).to_string();
      handed_over(self.handler.as_deref(), browser, &address)
    }
  }
}

fn handed_over(
  handler: Option<&crate::UnhostedTabHandler>,
  browser: &Browser,
  address: &str,
) -> std::os::raw::c_int {
  if address.is_empty() || address == "about:blank" {
    return 0;
  }
  log::info!("a window Chrome opened by itself, handed over as a tab: {address}");
  if let (Some(handler), Ok(url)) = (handler, url::Url::parse(address)) {
    handler(url, profile_of(browser));
  }
  if let Some(host) = browser.host() {
    crate::platform::put_out_of_sight(host.window_handle());
    host.close_browser(1);
  }
  1
}

wrap_request_handler! {
  struct PageRequestHandler {
    handler: Option<Arc<crate::UnhostedTabHandler>>,
    address: String,
    own: Arc<OnceLock<i32>>,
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
        return 1;
      };
      if frame.is_main() == 0 {
        return 0;
      }
      let address = CefString::from(&request.url()).to_string();
      if self.own.get().is_none_or(|own| *own == browser.identifier()) {
        return std::os::raw::c_int::from(address != self.address);
      }
      handed_over(self.handler.as_deref(), browser, &address)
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
    lent: Arc<Lent>,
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

wrap_client! {
  struct PageClient {
    label: String,
    heard: Arc<Heard>,
    browsing: RequestHandler,
    lent: Arc<Lent>,
  }

  impl Client {
    fn life_span_handler(&self) -> Option<LifeSpanHandler> {
      Some(UnhostedLifeSpanHandler::new(self.heard.clone()))
    }

    fn request_handler(&self) -> Option<RequestHandler> {
      Some(self.browsing.clone())
    }

    fn dialog_handler(&self) -> Option<DialogHandler> {
      Some(super::file_dialog::TauriCefDialogHandler::new(self.label.clone()))
    }
  }
}

type Served = (Option<Arc<crate::UnhostedTabHandler>>, Arc<Heard>);
static SERVED: OnceLock<Served> = OnceLock::new();

pub(crate) fn serve(handler: Option<Arc<crate::UnhostedTabHandler>>, heard: Arc<Heard>) {
  let _ = SERVED.set((handler, heard));
}

/// The client every browser Chrome's own UI makes is given.
pub(crate) fn client() -> Option<Client> {
  let (handler, heard) = SERVED.get()?.clone();
  Some(UnhostedClient::new(handler, heard, Lent::new()))
}

fn windowed(client: &mut Client, address: &str, context: &RequestContext) -> Option<Browser> {
  let info = WindowInfo {
    runtime_style: RuntimeStyle::CHROME,
    ..Default::default()
  };
  browser_host_create_browser_sync(
    Some(&info),
    Some(client),
    Some(&CefString::from(address)),
    Some(&BrowserSettings::default()),
    None,
    Some(&mut context.clone()),
  )
}

pub(crate) fn page(label: &str, address: &str, context: &RequestContext) -> Option<Browser> {
  let (handler, heard) = SERVED.get()?.clone();
  let own = Arc::new(OnceLock::new());
  let browsing = PageRequestHandler::new(handler, address.to_owned(), own.clone());
  let mut client = PageClient::new(label.to_owned(), heard, browsing, Lent::new());
  let browser = windowed(&mut client, address, context)?;
  let _ = own.set(browser.identifier());
  Some(browser)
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
  if let Some(mut client) = client() {
    windowed(&mut client, "about:blank", request_context);
  }
}
