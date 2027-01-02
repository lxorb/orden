use std::ffi::{CStr, CString, c_char, c_int};
use std::sync::{Arc, Mutex};

use cef::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Seen {
  Window,
  Element { over: isize },
}

#[cfg(not(target_os = "macos"))]
mod engine {
  use super::{c_char, c_int};

  unsafe extern "C" {
    fn cef_surface_embed_allow(browser: c_int, origin: *const c_char) -> c_int;
    fn cef_surface_embed_id(browser: c_int, id: *mut c_char) -> c_int;
  }

  pub(super) fn allow(browser: c_int, origin: *const c_char) -> bool {
    unsafe { cef_surface_embed_allow(browser, origin) != 0 }
  }

  pub(super) fn id(browser: c_int, id: *mut c_char) -> bool {
    unsafe { cef_surface_embed_id(browser, id) != 0 }
  }
}

#[cfg(target_os = "macos")]
mod engine {
  use super::{CStr, CString, c_char, c_int};

  const FRAMEWORK: &str =
    "Frameworks/Chromium Embedded Framework.framework/Chromium Embedded Framework";

  fn found(name: &CStr) -> Option<*mut libc::c_void> {
    let exe = std::env::current_exe().ok()?;
    let at = exe.parent()?.parent()?.join(FRAMEWORK);
    let at = CString::new(at.to_str()?).ok()?;
    let found = unsafe {
      let engine = libc::dlopen(at.as_ptr(), libc::RTLD_LAZY | libc::RTLD_NOLOAD);
      (!engine.is_null()).then(|| libc::dlsym(engine, name.as_ptr()))?
    };
    (!found.is_null()).then_some(found)
  }

  pub(super) fn allow(browser: c_int, origin: *const c_char) -> bool {
    type Call = unsafe extern "C" fn(c_int, *const c_char) -> c_int;
    found(c"cef_surface_embed_allow").is_some_and(|call| unsafe {
      std::mem::transmute::<*mut libc::c_void, Call>(call)(browser, origin) != 0
    })
  }

  pub(super) fn id(browser: c_int, id: *mut c_char) -> bool {
    type Call = unsafe extern "C" fn(c_int, *mut c_char) -> c_int;
    found(c"cef_surface_embed_id").is_some_and(|call| unsafe {
      std::mem::transmute::<*mut libc::c_void, Call>(call)(browser, id) != 0
    })
  }
}

wrap_browser_view_delegate! {
  struct Page {}

  impl ViewDelegate {}

  impl BrowserViewDelegate {
    fn browser_runtime_style(&self) -> RuntimeStyle {
      RuntimeStyle::CHROME
    }
  }
}

wrap_window_delegate! {
  struct Unseen {
    page: Arc<Mutex<Option<BrowserView>>>,
    size: Size,
  }

  impl ViewDelegate {}

  impl PanelDelegate {}

  impl WindowDelegate {
    fn on_window_created(&self, window: Option<&mut Window>) {
      let page = self.page.lock().unwrap_or_else(|held| held.into_inner()).take();
      let (Some(window), Some(page)) = (window, page) else {
        return;
      };
      window.set_to_fill_layout();
      window.add_child_view(Some(&mut View::from(&page)));
      #[cfg(windows)]
      unsafe {
        use windows::Win32::{
          Foundation::HWND,
          UI::WindowsAndMessaging::{HWND_MESSAGE, SetParent},
        };
        let _ = SetParent(HWND(window.window_handle().0 as _), Some(HWND_MESSAGE));
      }
    }

    fn initial_bounds(&self, _window: Option<&mut Window>) -> Rect {
      Rect { x: 0, y: 0, width: self.size.width, height: self.size.height }
    }

    fn initial_show_state(&self, _window: Option<&mut Window>) -> ShowState {
      ShowState::HIDDEN
    }
  }
}

pub(crate) fn browser(
  client: &mut Client,
  url: &CefString,
  settings: &BrowserSettings,
  context: &mut RequestContext,
  size: Size,
) -> Option<Browser> {
  let page = browser_view_create(
    Some(client),
    Some(url),
    Some(settings),
    None,
    Some(context),
    Some(&mut Page::new()),
  )?;
  let held = Arc::new(Mutex::new(Some(page.clone())));
  window_create_top_level(Some(&mut Unseen::new(held, size)))?;
  page.browser()
}

pub fn surface(interface: &Browser, page: i32) -> Option<String> {
  let address = CefString::from(&interface.main_frame()?.url()).to_string();
  let address = url::Url::parse(&address).ok()?;
  let origin = CString::new(&address[..url::Position::BeforePath]).ok()?;
  let mut id = [0 as c_char; 33];
  let given =
    engine::allow(interface.identifier(), origin.as_ptr()) && engine::id(page, id.as_mut_ptr());
  let id = unsafe { CStr::from_ptr(id.as_ptr()) };
  given.then(|| id.to_string_lossy().into_owned())
}
