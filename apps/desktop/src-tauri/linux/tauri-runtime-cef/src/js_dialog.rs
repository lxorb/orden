use std::cell::RefCell;
use std::os::raw::c_int;
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use cef::sys::cef_jsdialog_type_t;
use cef::*;
use serde::Serialize;
use tauri_runtime::window::WindowId;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct JsDialog {
  pub id: u64,
  pub kind: &'static str,
  pub message: String,
  pub default: Option<String>,
  pub origin: Option<String>,
  pub reload: bool,
  pub front: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum JsDialogEvent {
  Asked(JsDialog),
  Gone(u64),
}

pub type JsDialogHandler = dyn Fn(JsDialogEvent) -> bool + Send + Sync + 'static;

static NEXT: AtomicU64 = AtomicU64::new(1);

enum Answering {
  Script(JsdialogCallback),
  SignIn { from: SignIn, requests: Vec<AuthCallback>, dialog: JsDialog },
}

#[derive(Clone, PartialEq)]
pub(crate) struct SignIn {
  pub origin: Option<String>,
  pub realm: String,
}

struct Waiting {
  browser: i32,
  window: WindowId,
  handler: Arc<JsDialogHandler>,
  answering: Answering,
}

impl Waiting {
  fn answer(self, ok: bool, text: Option<&str>, user: Option<&str>) {
    let text = CefString::from(text.unwrap_or_default());
    match (self.answering, user.filter(|_| ok)) {
      (Answering::Script(callback), _) => callback.cont(c_int::from(ok), Some(&text)),
      (Answering::SignIn { requests, .. }, Some(user)) => {
        let user = CefString::from(user);
        requests.iter().for_each(|one| one.cont(Some(&user), Some(&text)));
      }
      (Answering::SignIn { requests, .. }, None) => requests.iter().for_each(AuthCallback::cancel),
    }
  }
}

thread_local! {
  static ASKED: RefCell<HashMap<u64, Waiting>> = RefCell::new(HashMap::new());
  static REFUSED: RefCell<Vec<(i32, SignIn)>> = const { RefCell::new(Vec::new()) };
}

pub fn answer_js_dialog(id: u64, ok: bool, text: Option<&str>, user: Option<&str>) -> bool {
  let Some(waiting) = ASKED.with_borrow_mut(|all| all.remove(&id)) else {
    return false;
  };
  if let Answering::SignIn { from, .. } = &waiting.answering
    && !ok
  {
    REFUSED.with_borrow_mut(|all| all.push((waiting.browser, from.clone())));
  }
  let popup = browser_host_get_browser_by_identifier(waiting.browser);
  waiting.answer(ok, text, user);
  if let Some(window) = popup.as_ref().and_then(popup_window) {
    window.activate();
  }
  true
}

fn popup_window(browser: &Browser) -> Option<Window> {
  let mut popup = Some(browser.clone()).filter(|one| one.is_popup() != 0)?;
  browser_view_get_for_browser(Some(&mut popup))?.window()
}

fn popup_in_front(browser: &Browser) -> bool {
  popup_window(browser).is_some_and(|one| one.is_active() != 0)
}

pub(crate) fn popup_took_focus(browser: &Browser) {
  if !popup_in_front(browser) {
    return;
  }
  let page = browser.identifier();
  let waiting: Vec<_> = ASKED.with_borrow(|all| {
    let asked = |one: &Waiting| match &one.answering {
      Answering::SignIn { dialog, .. } if one.browser == page => Some((one.handler.clone(), dialog.clone())),
      _ => None,
    };
    all.values().filter_map(asked).collect()
  });
  for (handler, dialog) in waiting {
    handler(JsDialogEvent::Asked(JsDialog { front: true, ..dialog }));
  }
}

pub(crate) fn page_goes_on(browser: i32) {
  REFUSED.with_borrow_mut(|all| all.retain(|(one, _)| *one != browser));
  drop_sign_ins(browser);
}

pub(crate) fn drop_sign_ins(browser: i32) {
  drop_if(|one| one.browser == browser && matches!(one.answering, Answering::SignIn { .. }));
}

pub(crate) fn kind_of(kind: JsdialogType) -> &'static str {
  if kind == JsdialogType::from(cef_jsdialog_type_t::JSDIALOGTYPE_CONFIRM) {
    "confirm"
  } else if kind == JsdialogType::from(cef_jsdialog_type_t::JSDIALOGTYPE_PROMPT) {
    "prompt"
  } else {
    "alert"
  }
}

fn text(said: Option<&CefString>) -> Option<String> {
  said.map(ToString::to_string).filter(|one| !one.is_empty())
}

pub(crate) fn asked(
  handler: &Arc<JsDialogHandler>,
  window: WindowId,
  browser: Option<&mut Browser>,
  kind: &'static str,
  message: Option<&CefString>,
  default: Option<&CefString>,
  origin: Option<&CefString>,
  reload: bool,
  callback: Option<&mut JsdialogCallback>,
) -> bool {
  let (Some(browser), Some(callback)) = (browser, callback) else {
    return false;
  };
  let dialog = JsDialog {
    id: NEXT.fetch_add(1, Ordering::Relaxed),
    kind,
    message: text(message).unwrap_or_default(),
    default: (kind == "prompt").then(|| text(default).unwrap_or_default()),
    origin: text(origin),
    reload,
    front: false,
  };
  told(handler, window, browser, dialog, Answering::Script(callback.clone()))
}

fn told(
  handler: &Arc<JsDialogHandler>,
  window: WindowId,
  browser: &Browser,
  dialog: JsDialog,
  answering: Answering,
) -> bool {
  let id = dialog.id;
  let (browser, handler) = (browser.identifier(), handler.clone());
  let waiting = Waiting { browser, window, handler: handler.clone(), answering };
  ASKED.with_borrow_mut(|all| all.insert(id, waiting));
  handler(JsDialogEvent::Asked(dialog)) || {
    ASKED.with_borrow_mut(|all| all.remove(&id));
    false
  }
}

wrap_task! {
  pub(crate) struct SignInAsked {
    handler: Arc<JsDialogHandler>,
    window: WindowId,
    browser: Browser,
    from: SignIn,
    request: AuthCallback,
  }

  impl Task {
    fn execute(&self) {
      if self.browser.is_valid() == 0 {
        return;
      }
      let page = self.browser.identifier();
      if REFUSED.with_borrow(|all| all.iter().any(|(one, from)| *one == page && *from == self.from)) {
        return;
      }
      let joined = ASKED.with_borrow_mut(|all| {
        all.values_mut().any(|one| match &mut one.answering {
          Answering::SignIn { from, requests, .. } if one.browser == page && *from == self.from => {
            requests.push(self.request.clone());
            true
          }
          _ => false,
        })
      });
      if joined {
        return;
      }
      let dialog = JsDialog {
        id: NEXT.fetch_add(1, Ordering::Relaxed),
        kind: "sign-in",
        message: self.from.realm.clone(),
        default: None,
        origin: self.from.origin.clone(),
        reload: false,
        front: popup_in_front(&self.browser),
      };
      let answering = Answering::SignIn {
        from: self.from.clone(),
        requests: vec![self.request.clone()],
        dialog: dialog.clone(),
      };
      told(&self.handler, self.window, &self.browser, dialog, answering);
    }
  }
}

pub(crate) fn drop_where(gone: impl Fn(i32, WindowId) -> bool) {
  drop_if(|one| gone(one.browser, one.window));
}

fn drop_if(gone: impl Fn(&Waiting) -> bool) {
  let dropped: Vec<(u64, Waiting)> = ASKED.with_borrow_mut(|all| {
    let ids: Vec<u64> = all
      .iter()
      .filter(|(_, one)| gone(one))
      .map(|(id, _)| *id)
      .collect();
    ids
      .into_iter()
      .filter_map(|id| all.remove(&id).map(|one| (id, one)))
      .collect()
  });
  for (id, waiting) in dropped {
    let handler = waiting.handler.clone();
    waiting.answer(false, None, None);
    handler(JsDialogEvent::Gone(id));
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_dialog_is_said_by_kind_and_its_going_by_id() {
    let asked = JsDialogEvent::Asked(JsDialog {
      id: 3,
      kind: "prompt",
      message: "Name?".into(),
      default: Some(String::new()),
      origin: Some("https://a.example".into()),
      reload: false,
      front: false,
    });
    assert_eq!(
      serde_json::to_value(&asked).unwrap(),
      serde_json::json!({ "asked": { "id": 3, "kind": "prompt", "message": "Name?", "default": "",
        "origin": "https://a.example", "reload": false, "front": false } })
    );
    assert_eq!(serde_json::to_value(JsDialogEvent::Gone(3)).unwrap(), serde_json::json!({ "gone": 3 }));
    assert!(!answer_js_dialog(u64::MAX, true, None, None));
  }
}
