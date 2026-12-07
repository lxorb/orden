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

#[cfg(test)]
mod tests {
  fn body<'a>(source: &'a str, start: &str, end: &str) -> &'a str {
    let after = source.split(start).nth(1).unwrap_or_default();
    after.split(end).next().unwrap_or_default()
  }

  #[test]
  fn every_browser_chrome_makes_is_heard_and_closed_before_the_runtime_exits() {
    let unhosted = include_str!("unhosted.rs").replace('\r', "");
    let code = unhosted.split("#[cfg(test)]").next().unwrap_or_default();
    let made = body(code, "fn on_after_created(", "\n    }\n");
    assert!(made.contains("(self.heard)(Unhosted::Made(browser.clone()));"), "{made}");
    let closed = body(code, "fn on_before_close(", "\n    }\n");
    assert!(closed.contains("(self.heard)(Unhosted::Closed(browser.identifier()));"), "{closed}");
    let carry = body(code, "pub(crate) fn carry(", "\n}\n");
    assert!(carry.contains("Some(&mut client),"), "{carry}");
    let runtime = include_str!("../../runtime.rs").replace('\r', "");
    let closing = body(&runtime, "fn close_all_browsers(&mut self) {", "\n  }\n");
    assert!(closing.contains("self.state.unhosted.values()"), "{closing}");
    assert!(closing.contains("host.close_browser(1);"), "{closing}");
    let done = body(&runtime, "fn exit_if_done(", "\n  }\n");
    let asked = done.find("self.request_exit(None) {\n      self.close_all_browsers();").expect("{done}");
    let left = done.find("if self.state.exiting && self.state.unhosted.is_empty() {").expect("{done}");
    assert!(asked < left && done[left..].contains("event_loop.exit();"), "{done}");
    let heard = body(&runtime, "Message::Unhosted(browser_client::Unhosted::Closed(id)) => {", "\n      }\n");
    assert!(heard.contains("self.state.unhosted.remove(&id);") && heard.contains("self.exit_if_done(event_loop);"), "{heard}");
  }

  #[test]
  fn on_macos_a_chrome_window_never_comes_forward_nor_brings_orden_forward() {
    let process = include_str!("process.rs").replace('\r', "");
    let initialized = body(&process, "fn on_context_initialized(&self) {", "\n    }\n");
    assert!(initialized.contains("crate::platform::keep_chrome_windows_away();"), "{initialized}");
    let away = include_str!("../../platform/macos/unhosted.rs").replace('\r', "");
    assert!(away.contains("c\"BrowserNativeWidgetWindow\""));
    for kept in ["makeKeyAndOrderFront:", "orderFront:", "orderFrontRegardless", "orderWindow:relativeTo:"] {
      assert!(away.contains(&format!("sel!({kept})")), "{kept}");
    }
    let ordered = body(&away, "extern \"C-unwind\" fn ordered(", "\n}\n");
    assert!(ordered.contains("if place != ORDERED_OUT {\n    hold();\n    return;"), "{ordered}");
    let application = include_str!("../../platform/macos/application.rs").replace('\r', "");
    for activation in ["activateIgnoringOtherApps:", "activate"] {
      let method = body(&application, &format!("#[unsafe(method({activation}))]"), "\n    }\n");
      assert!(method.contains("super::unhosted::activate_unless_held("), "{method}");
    }
    let held = body(&away, "fn hold() {", "\n}\n");
    assert!(held.contains("ASKED.store(NOT_ASKED, Ordering::SeqCst);"), "{held}");
    let asked = body(&away, "pub(crate) fn activate_unless_held(asked: u8) {", "\n}\n");
    let later = asked.find("Some(&mut Activated::new())").expect("{asked}");
    assert!(asked.find("if HELD.load(Ordering::SeqCst) {").is_some_and(|held| held < later), "{asked}");
  }
}
