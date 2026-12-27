use std::sync::{Arc, mpsc::sync_channel};
use std::time::Duration;

use cef::*;

pub struct ChromePage {
  id: i32,
}

pub fn chrome_page(beside: &crate::Webview, label: &str, address: &str) -> Option<ChromePage> {
  let context = beside.browser().host()?.request_context()?;
  let id = crate::cef_impl::client::page(label, address, &context)?.identifier();
  Some(ChromePage { id })
}

impl ChromePage {
  pub fn evaluate(&self, expression: &str, patience: Duration) -> Option<serde_json::Value> {
    let (answered, answer) = sync_channel(1);
    let expression = expression.to_owned();
    self.while_open(move |host| {
      let answered = answered.clone();
      let said = Box::new(move |said| drop(answered.try_send(said)));
      crate::webview::evaluate(host, &expression, true, said);
    });
    serde_json::from_str(&answer.recv_timeout(patience).ok()?).ok()
  }

  fn while_open(&self, then: impl Fn(&BrowserHost) + Send + Sync + 'static) {
    let mut task = WhileOpen::new(self.id, Arc::new(then));
    post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut task));
  }
}

impl Drop for ChromePage {
  fn drop(&mut self) {
    self.while_open(|host| host.close_browser(1));
  }
}

type Then = Arc<dyn Fn(&BrowserHost) + Send + Sync>;

wrap_task! {
  struct WhileOpen {
    id: i32,
    then: Then,
  }

  impl Task {
    fn execute(&self) {
      if let Some(host) = browser_host_get_browser_by_identifier(self.id).and_then(|page| page.host()) {
        (self.then)(&host);
      }
    }
  }
}
