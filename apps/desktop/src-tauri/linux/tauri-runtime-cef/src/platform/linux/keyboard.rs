use std::{cell::RefCell, os::raw::c_ulong, rc::Rc};

use cef::{BrowserHost, ImplBrowserHost};
use x11_dl::xlib::{self, RevertToParent, XA_WINDOW};

use super::{
  monitor::get_property,
  utils::{top_level, with_x11},
  webview::known,
};

pub(super) type Interface = Rc<RefCell<Option<BrowserHost>>>;

fn leads(own: c_ulong, focused: Option<c_ulong>, active: Option<c_ulong>) -> bool {
  focused.or(active).is_none_or(|front| front == own)
}

fn focus(xlib: &xlib::Xlib, display: *mut xlib::Display) -> Option<c_ulong> {
  let (mut window, mut revert) = (0, 0);
  unsafe { (xlib.XGetInputFocus)(display, &mut window, &mut revert) };
  let root = unsafe { (xlib.XDefaultRootWindow)(display) };
  (window > 1 && window != root).then_some(window)
}

unsafe fn inside(
  xlib: &xlib::Xlib,
  display: *mut xlib::Display,
  window: c_ulong,
) -> Option<(c_ulong, Option<c_ulong>)> {
  let (mut root, mut parent, mut children, mut count) = (0, 0, std::ptr::null_mut(), 0);
  let status = unsafe {
    (xlib.XQueryTree)(display, window, &mut root, &mut parent, &mut children, &mut count)
  };
  let last = (!children.is_null()).then(|| unsafe {
    let last = (count > 0).then(|| *children.add(count as usize - 1));
    (xlib.XFree)(children.cast());
    last
  });
  (status != 0).then_some((parent, last.flatten()))
}

fn in_front(page: c_ulong) -> bool {
  with_x11(false, |xlib, display| unsafe {
    let Some(own) = top_level(xlib, display, page) else {
      return false;
    };
    let focused = focus(xlib, display).and_then(|at| top_level(xlib, display, at));
    let root = (xlib.XDefaultRootWindow)(display);
    let active = get_property(xlib, display, root, "_NET_ACTIVE_WINDOW", XA_WINDOW)
      .and_then(|said| said.first().map(|one| *one as c_ulong))
      .map(|at| known(at).and_then(|at| top_level(xlib, display, at)).unwrap_or(0));
    leads(own, focused, active)
  })
}

fn holds(page: c_ulong) -> bool {
  with_x11(false, |xlib, display| {
    let above = |at: &c_ulong| unsafe { inside(xlib, display, *at) }.map(|(parent, _)| parent);
    std::iter::successors(focus(xlib, display), above)
      .take_while(|at| *at != 0)
      .any(|at| at == page)
  })
}

fn give(browser: &BrowserHost, time: c_ulong) -> bool {
  let Some(page) = known(browser.window_handle()) else {
    return false;
  };
  if holds(page) {
    return true;
  }
  browser.set_focus(1);
  with_x11(false, |xlib, display| unsafe {
    let typed_in = inside(xlib, display, page).and_then(|(_, last)| last).unwrap_or(page);
    let mut attributes = std::mem::MaybeUninit::<xlib::XWindowAttributes>::uninit();
    let seen = (xlib.XGetWindowAttributes)(display, typed_in, attributes.as_mut_ptr()) != 0
      && attributes.assume_init().map_state == xlib::IsViewable;
    if seen {
      (xlib.XSetInputFocus)(display, typed_in, RevertToParent, time);
    }
    seen
  })
}

pub(super) fn give_to(interface: &Interface, time: c_ulong) -> bool {
  let browser = interface.borrow().clone();
  browser.is_some_and(|browser| give(&browser, time))
}

pub(crate) fn give_keyboard_in_front(browser: &BrowserHost) {
  if known(browser.window_handle()).is_some_and(in_front) {
    give(browser, 0);
  }
}

#[cfg(test)]
mod tests {
  use super::leads;

  #[test]
  fn a_window_is_in_front_while_it_has_the_keyboard_or_nothing_has_and_the_desktop_says_so() {
    let (own, other) = (1, 9);
    assert!(leads(own, Some(own), Some(other)));
    assert!(!leads(own, Some(other), Some(own)));
    assert!(leads(own, None, Some(own)));
    assert!(!leads(own, None, Some(other)));
    assert!(!leads(own, None, Some(0)));
    assert!(leads(own, None, None));
  }
}
