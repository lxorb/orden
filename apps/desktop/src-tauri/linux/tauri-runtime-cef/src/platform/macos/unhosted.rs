use std::sync::{
  OnceLock,
  atomic::{AtomicBool, AtomicU8, Ordering},
};

use cef::*;
use objc2::{
  ClassType, MainThreadMarker, ffi, msg_send,
  rc::Retained,
  runtime::{AnyClass, AnyObject, Bool, Imp, Sel},
  sel,
};
use objc2_app_kit::{NSApplication, NSView, NSWindowCollectionBehavior};
use objc2_foundation::NSPoint;

const AWAY: f64 = -32_000.0;

const CHROME_WINDOW: &std::ffi::CStr = c"BrowserNativeWidgetWindow";

const ORDERED_OUT: isize = 0;

static HELD: AtomicBool = AtomicBool::new(false);

const NOT_ASKED: u8 = 0;

pub(crate) const ACTIVATE_LEAVING_OTHERS: u8 = 1;

pub(crate) const ACTIVATE_IGNORING_OTHERS: u8 = 2;

pub(crate) const ACTIVATE: u8 = 3;

static ASKED: AtomicU8 = AtomicU8::new(NOT_ASKED);

static ORDER: OnceLock<Imp> = OnceLock::new();

type Order = unsafe extern "C-unwind" fn(&AnyObject, Sel, isize, isize);

extern "C-unwind" fn kept_back(_: &AnyObject, _: Sel, _: *mut AnyObject) {
  hold();
}

extern "C-unwind" fn kept_back_regardless(_: &AnyObject, _: Sel) {
  hold();
}

extern "C-unwind" fn ordered(window: &AnyObject, name: Sel, place: isize, other: isize) {
  if place != ORDERED_OUT {
    hold();
    return;
  }
  if let Some(&order) = ORDER.get() {
    unsafe { std::mem::transmute::<Imp, Order>(order)(window, name, place, other) };
  }
}

wrap_task! {
  struct LetGo;

  impl Task {
    fn execute(&self) {
      HELD.store(false, Ordering::SeqCst);
    }
  }
}

wrap_task! {
  struct Activated;

  impl Task {
    fn execute(&self) {
      activated(ASKED.swap(NOT_ASKED, Ordering::SeqCst));
    }
  }
}

fn hold() {
  HELD.store(true, Ordering::SeqCst);
  ASKED.store(NOT_ASKED, Ordering::SeqCst);
  post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut LetGo::new()));
}

pub(crate) fn activate_unless_held(asked: u8) {
  if HELD.load(Ordering::SeqCst) {
    return;
  }
  ASKED.fetch_max(asked, Ordering::SeqCst);
  if post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut Activated::new())) == 0 {
    activated(ASKED.swap(NOT_ASKED, Ordering::SeqCst));
  }
}

fn activated(asked: u8) {
  let Some(main) = MainThreadMarker::new() else {
    return;
  };
  let app = NSApplication::sharedApplication(main);
  let class = NSApplication::class();
  match asked {
    ACTIVATE => {
      let _: () = unsafe { msg_send![super(&*app, class), activate] };
    }
    ACTIVATE_IGNORING_OTHERS | ACTIVATE_LEAVING_OTHERS => {
      let ignoring = Bool::new(asked == ACTIVATE_IGNORING_OTHERS);
      let _: () = unsafe { msg_send![super(&*app, class), activateIgnoringOtherApps: ignoring] };
    }
    _ => {}
  }
}

pub(super) unsafe fn replaced(class: &AnyClass, name: Sel, imp: Imp) -> Option<Imp> {
  unsafe {
    let method = ffi::class_getInstanceMethod(class, name);
    if method.is_null() {
      return None;
    }
    let original = ffi::method_getImplementation(method);
    ffi::class_replaceMethod(
      std::ptr::from_ref(class).cast_mut(),
      name,
      imp,
      ffi::method_getTypeEncoding(method),
    );
    original
  }
}

pub(crate) fn keep_chrome_windows_away() {
  let Some(class) = AnyClass::get(CHROME_WINDOW) else {
    log::warn!("no {CHROME_WINDOW:?} to keep Chrome's windows off the screen");
    return;
  };
  type Forward = extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject);
  type Regardless = extern "C-unwind" fn(&AnyObject, Sel);
  unsafe {
    let forward = std::mem::transmute::<Forward, Imp>(kept_back);
    replaced(class, sel!(makeKeyAndOrderFront:), forward);
    replaced(class, sel!(orderFront:), forward);
    replaced(
      class,
      sel!(orderFrontRegardless),
      std::mem::transmute::<Regardless, Imp>(kept_back_regardless),
    );
    if let Some(order) =
      replaced(class, sel!(orderWindow:relativeTo:), std::mem::transmute::<Order, Imp>(ordered))
    {
      let _ = ORDER.set(order);
    }
  }
}

pub(crate) fn put_out_of_sight(browser: cef::sys::cef_window_handle_t) {
  let Some(view) = (unsafe { Retained::<NSView>::retain(browser.cast::<NSView>()) }) else {
    return;
  };
  let Some(window) = view.window() else {
    view.setHidden(true);
    return;
  };
  window.setAlphaValue(0.0);
  window.setIgnoresMouseEvents(true);
  window.setExcludedFromWindowsMenu(true);
  window.setCollectionBehavior(
    NSWindowCollectionBehavior::Transient | NSWindowCollectionBehavior::IgnoresCycle,
  );
  window.setFrameOrigin(NSPoint::new(AWAY, AWAY));
  window.orderOut(None);
}
