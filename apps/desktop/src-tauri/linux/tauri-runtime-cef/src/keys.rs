use std::sync::OnceLock;

pub type KeyHook = fn(&str, &cef::KeyEvent, unused: bool) -> bool;
pub type FocusHook = fn(&str, bool);

static HOOKS: OnceLock<(KeyHook, FocusHook)> = OnceLock::new();

pub fn hear_keys(keys: KeyHook, focus: FocusHook) {
  let _ = HOOKS.set((keys, focus));
}

pub(crate) fn pressed(label: &str, event: &cef::KeyEvent, unused: bool) -> bool {
  HOOKS.get().is_some_and(|(keys, _)| keys(label, event, unused))
}

#[cfg(windows)]
pub type FrontHook = fn(u64) -> bool;

#[cfg(windows)]
static FRONT: OnceLock<FrontHook> = OnceLock::new();

#[cfg(windows)]
pub fn ask_in_front(front: FrontHook) {
  let _ = FRONT.set(front);
}

#[cfg(windows)]
pub(crate) fn in_front(host: &cef::BrowserHost) -> bool {
  use cef::ImplBrowserHost as _;
  let page = host.window_handle().0 as usize as u64;
  page != 0 && FRONT.get().is_none_or(|front| front(page))
}

pub type GoneHook = fn(&str);

static GONE: OnceLock<GoneHook> = OnceLock::new();

pub fn hear_gone(gone: GoneHook) {
  let _ = GONE.set(gone);
}

pub(crate) fn gone(label: &str) {
  if let Some(gone) = GONE.get() {
    gone(label);
  }
}

pub(crate) fn left(label: &str, next: bool) {
  if let Some((_, focus)) = HOOKS.get() {
    focus(label, next);
  }
}
