use std::{cell::RefCell, ffi::c_void, ptr};

use objc2::{
  DefinedClass, MainThreadOnly, define_class, msg_send,
  rc::{Retained, Weak},
  runtime::{AnyObject, NSObject},
  sel,
};
use objc2_app_kit::{NSView, NSWindow};
use objc2_foundation::{
  MainThreadMarker, NSKeyValueObservingOptions, NSObjectNSDelayedPerforming,
  NSObjectNSKeyValueObserverRegistration, NSString, ns_string,
};

use super::window::{nsview, nswindow};

pub(crate) struct KeyboardHolderIvars {
  window: Retained<NSWindow>,
  own: Retained<NSView>,
  holder: RefCell<Weak<NSView>>,
}

define_class!(
  #[unsafe(super(NSObject))]
  #[name = "TauriCefKeyboardHolder"]
  #[ivars = KeyboardHolderIvars]
  #[thread_kind = MainThreadOnly]
  pub(crate) struct KeyboardHolder;

  impl KeyboardHolder {
    #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
    fn changed(
      &self,
      _: Option<&NSString>,
      _: Option<&AnyObject>,
      _: Option<&AnyObject>,
      _: *mut c_void,
    ) {
      let Some(now) = self.now() else {
        return;
      };
      if self.is_own(&now) {
        unsafe { self.performSelector_withObject_afterDelay(sel!(giveBack:), None, 0.0) };
      } else {
        *self.ivars().holder.borrow_mut() = Weak::from_retained(&now);
      }
    }

    #[unsafe(method(giveBack:))]
    fn give_back(&self, _: Option<&AnyObject>) {
      let window = &self.ivars().window;
      let holder = self.ivars().holder.borrow().load();
      let Some(holder) = holder.filter(|view| {
        view.window().as_ref().is_some_and(|one| one == window)
          && !view.isHiddenOrHasHiddenAncestor()
      }) else {
        return;
      };
      if self.now().is_some_and(|now| self.is_own(&now)) {
        window.makeFirstResponder(Some(&holder));
      }
    }
  }
);

impl KeyboardHolder {
  pub(crate) fn observe(window: &dyn winit::window::Window) -> Retained<Self> {
    let own = nsview(window);
    let observer = Self::alloc(MainThreadMarker::from(&*own)).set_ivars(KeyboardHolderIvars {
      own,
      window: nswindow(window),
      holder: RefCell::default(),
    });
    let observer: Retained<Self> = unsafe { msg_send![super(observer), init] };
    unsafe {
      observer
        .ivars()
        .window
        .addObserver_forKeyPath_options_context(
          &observer,
          ns_string!("firstResponder"),
          NSKeyValueObservingOptions::empty(),
          ptr::null_mut(),
        );
    }
    observer
  }

  fn now(&self) -> Option<Retained<NSView>> {
    self
      .ivars()
      .window
      .firstResponder()?
      .downcast::<NSView>()
      .ok()
  }

  fn is_own(&self, view: &Retained<NSView>) -> bool {
    self.ivars().own == *view
  }
}

impl Drop for KeyboardHolder {
  fn drop(&mut self) {
    let window = &self.ivars().window;
    unsafe { window.removeObserver_forKeyPath(self, ns_string!("firstResponder")) };
  }
}
