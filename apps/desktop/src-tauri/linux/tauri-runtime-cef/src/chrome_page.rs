use std::sync::mpsc::{SyncSender, sync_channel};
use std::time::Duration;

use cef::*;

pub struct ChromePage {
  browser: Browser,
}

pub fn chrome_page(beside: &crate::Webview, label: &str, address: &str) -> Option<ChromePage> {
  let context = beside.browser().host()?.request_context()?;
  crate::cef_impl::client::page(label, address, &context).map(|browser| ChromePage { browser })
}

impl ChromePage {
  pub fn evaluate(&self, expression: &str, patience: Duration) -> Option<serde_json::Value> {
    let (answered, answer) = sync_channel(1);
    let mut task = Evaluate::new(self.browser.clone(), expression.to_owned(), answered);
    post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut task));
    serde_json::from_str(&answer.recv_timeout(patience).ok()?).ok()
  }
}

impl Drop for ChromePage {
  fn drop(&mut self) {
    if let Some(host) = self.browser.host() {
      host.close_browser(1);
    }
  }
}

wrap_task! {
  struct Evaluate {
    browser: Browser,
    expression: String,
    answered: SyncSender<String>,
  }

  impl Task {
    fn execute(&self) {
      if let Some(host) = self.browser.host() {
        let answered = self.answered.clone();
        let said = Box::new(move |said| drop(answered.try_send(said)));
        crate::webview::evaluate(&host, &self.expression, true, said);
      }
    }
  }
}
