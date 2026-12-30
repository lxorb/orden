use std::sync::{
  Arc,
  atomic::{AtomicBool, Ordering},
};

use cef::*;

wrap_focus_handler! {
  pub struct TauriCefFocusHandler {
    label: Option<String>,
    shown: Arc<AtomicBool>,
  }

  impl FocusHandler {
    fn on_set_focus(
      &self,
      _browser: Option<&mut Browser>,
      _source: FocusSource,
    ) -> ::std::os::raw::c_int {
      (!self.shown.load(Ordering::Relaxed)).into()
    }

    fn on_got_focus(&self, browser: Option<&mut Browser>) {
      if let Some(browser) = browser.as_deref() {
        crate::js_dialog::popup_took_focus(browser);
      }
      if let Some(label) = self.label.as_deref()
        && self.shown.load(Ordering::Relaxed)
        && browser.is_some_and(|browser| browser.is_popup() == 0)
      {
        crate::keys::took(label);
      }
    }

    fn on_take_focus(&self, browser: Option<&mut Browser>, next: ::std::os::raw::c_int) {
      if let Some(label) = self.label.as_deref()
        && browser.is_some_and(|browser| browser.is_popup() == 0)
      {
        crate::keys::left(label, next != 0);
      }
    }
  }
}
