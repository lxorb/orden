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

pub type TookHook = fn(&str);

static TOOK: OnceLock<TookHook> = OnceLock::new();

pub fn hear_focus_taken(took: TookHook) {
  let _ = TOOK.set(took);
}

pub(crate) fn took(label: &str) {
  if let Some(took) = TOOK.get() {
    took(label);
  }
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

#[cfg(target_os = "macos")]
mod presses {
  pub type PressHook = fn(&[u64]);

  static PRESSED: std::sync::OnceLock<PressHook> = std::sync::OnceLock::new();

  pub fn hear_presses(pressed: PressHook) {
    let _ = PRESSED.set(pressed);
  }

  pub(crate) fn pressed_in(under: &[u64]) {
    if let Some(pressed) = PRESSED.get() {
      pressed(under);
    }
  }
}
#[cfg(target_os = "macos")]
pub use presses::{PressHook, hear_presses};
#[cfg(target_os = "macos")]
pub(crate) use presses::pressed_in;

pub(crate) fn left(label: &str, next: bool) {
  if let Some((_, focus)) = HOOKS.get() {
    focus(label, next);
  }
}
