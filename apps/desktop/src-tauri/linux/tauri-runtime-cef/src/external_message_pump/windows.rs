// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! Windows backend for the CEF external message pump.
//!
//! Upstream cefclient:
//! <https://github.com/chromiumembedded/cef/blob/b41c5c64fc50871630678e3d0c8c9bfe77cc6353/tests/shared/browser/main_message_loop_external_pump_win.cc>
//!
//! Mirrors cefclient's `main_message_loop_external_pump_win.cc`: a message-only
//! window owns a `WM_TIMER`, and `OnScheduleMessagePumpWork` posts a private
//! `WM_HAVE_WORK` message to it. winit runs the thread's own
//! `GetMessage`/`DispatchMessage` loop, which delivers both messages to our
//! window procedure — so CEF is pumped from the same loop, including while
//! Windows runs a modal move/resize loop that winit's `ApplicationHandler`
//! callbacks never observe.
use std::sync::{Mutex, Weak};
use std::time::{Duration, Instant};

use windows::{
  Win32::{
    Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::Input::KeyboardAndMouse::GetCapture,
    UI::WindowsAndMessaging::{
      CreateWindowExW, DefWindowProcW, DestroyWindow, GWLP_USERDATA, GetClassNameW,
      GetQueueStatus, GetWindowLongPtrW, HWND_MESSAGE, KillTimer, PostMessageW, QS_INPUT,
      RegisterClassExW, SetTimer, SetWindowLongPtrW, WINDOW_EX_STYLE, WM_TIMER, WM_USER,
      WNDCLASSEXW, WS_OVERLAPPEDWINDOW,
    },
  },
  core::{PCWSTR, w},
};

use super::PumpState;

const K_CLASS_NAME: PCWSTR = w!("TauriCEFMainTargetHWND");

// Message sent to get an additional time slice for pumping (processing) another
// task (a series of such messages creates a continuous task pump).
const K_MSG_HAVE_WORK: u32 = WM_USER + 1;

const TIMER_ID: usize = 1;

const DRAG_CAPTURE: &str = "CLIPBRDWNDCLASS";

// Win32 hands a thread its posted messages before its input, so a CEF that
// asks for work again and again (a page that animates, many pages drawing)
// keeps the keyboard and the mouse waiting in the queue for as long as it
// does. While input waits, work asked for at once is moved to the timer,
// whose message comes after input; past INPUT_FIRST it runs once anyway, and
// waiting input gets the next turn again.
const INPUT_FIRST: Duration = Duration::from_millis(50);
const AFTER_INPUT_MS: i64 = 1;
static INPUT_SINCE: Mutex<Option<Instant>> = Mutex::new(None);

fn input_waits() -> bool {
  (unsafe { GetQueueStatus(QS_INPUT) } >> 16) != 0
}

fn input_first(waiting: bool, since: &mut Option<Instant>, now: Instant) -> bool {
  if !waiting {
    *since = None;
    return false;
  }
  if now.saturating_duration_since(*since.get_or_insert(now)) < INPUT_FIRST {
    return true;
  }
  *since = None;
  false
}

fn work_delay(asked: i64) -> i64 {
  if asked > 0 {
    return asked;
  }
  let mut since = INPUT_SINCE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
  if input_first(input_waits(), &mut since, Instant::now()) {
    AFTER_INPUT_MS
  } else {
    asked
  }
}

pub(super) fn in_native_drag() -> bool {
  let capture = unsafe { GetCapture() };
  if capture.0.is_null() {
    return false;
  }
  let mut name = [0u16; 32];
  let length = unsafe { GetClassNameW(capture, &mut name) };
  usize::try_from(length)
    .ok()
    .and_then(|length| name.get(..length))
    .is_some_and(|name| String::from_utf16_lossy(name) == DRAG_CAPTURE)
}

pub(super) struct PlatformPump {
  // HWND owned by the thread that CefDoMessageLoopWork should be invoked on.
  main_thread_target: HWND,

  // True if a timer event is currently pending.
  timer_pending: bool,
}

// SAFETY: `main_thread_target` is created on, and its timer is only
// armed/disarmed from, the main (winit) thread. The sole cross-thread use is
// `PostMessageW` in `on_schedule_message_pump_work`, which Win32 explicitly
// permits from any thread.
unsafe impl Send for PlatformPump {}

impl PlatformPump {
  pub(super) fn new(state: Weak<PumpState>) -> Self {
    let hinstance: HINSTANCE = unsafe { GetModuleHandleW(None) }
      .map(|module| HINSTANCE(module.0))
      .unwrap_or_default();

    let class = WNDCLASSEXW {
      cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
      lpfnWndProc: Some(wnd_proc),
      hInstance: hinstance,
      lpszClassName: K_CLASS_NAME,
      ..Default::default()
    };
    unsafe { RegisterClassExW(&class) };

    // Create the message handling window.
    let hwnd = unsafe {
      CreateWindowExW(
        WINDOW_EX_STYLE::default(),
        K_CLASS_NAME,
        PCWSTR::null(),
        WS_OVERLAPPEDWINDOW,
        0,
        0,
        0,
        0,
        Some(HWND_MESSAGE),
        None,
        Some(hinstance),
        None,
      )
    }
    .expect("failed to create CEF external message pump window");

    let state = Box::into_raw(Box::new(state));
    unsafe { SetWindowLongPtrW(hwnd, GWLP_USERDATA, state as isize) };

    Self {
      main_thread_target: hwnd,
      timer_pending: false,
    }
  }

  pub(super) fn on_schedule_message_pump_work(&mut self, delay_ms: i64) {
    // This method may be called on any thread.
    let _ = unsafe {
      PostMessageW(
        Some(self.main_thread_target),
        K_MSG_HAVE_WORK,
        WPARAM(0),
        LPARAM(delay_ms as isize),
      )
    };
  }

  pub(super) fn set_timer(&mut self, delay_ms: i64) {
    debug_assert!(!self.timer_pending);
    debug_assert!(delay_ms > 0);
    self.timer_pending = true;
    unsafe {
      SetTimer(
        Some(self.main_thread_target),
        TIMER_ID,
        delay_ms as u32,
        None,
      )
    };
  }

  pub(super) fn kill_timer(&mut self) {
    if self.timer_pending {
      let _ = unsafe { KillTimer(Some(self.main_thread_target), TIMER_ID) };
      self.timer_pending = false;
    }
  }

  pub(super) fn is_timer_pending(&self) -> bool {
    self.timer_pending
  }
}

impl Drop for PlatformPump {
  fn drop(&mut self) {
    unsafe {
      if self.timer_pending {
        let _ = KillTimer(Some(self.main_thread_target), TIMER_ID);
      }

      let state =
        SetWindowLongPtrW(self.main_thread_target, GWLP_USERDATA, 0) as *mut Weak<PumpState>;
      if !state.is_null() {
        drop(Box::from_raw(state));
      }

      let _ = DestroyWindow(self.main_thread_target);
    }
  }
}

unsafe extern "system" fn wnd_proc(
  hwnd: HWND,
  msg: u32,
  wparam: WPARAM,
  lparam: LPARAM,
) -> LRESULT {
  if msg == WM_TIMER || msg == K_MSG_HAVE_WORK {
    let state = unsafe { GetWindowLongPtrW(hwnd, GWLP_USERDATA) } as *const Weak<PumpState>;
    if !state.is_null()
      && let Some(state) = unsafe { &*state }.upgrade()
    {
      if msg == K_MSG_HAVE_WORK {
        // OnScheduleMessagePumpWork() request.
        state.on_schedule_work(work_delay(lparam.0 as i64));
      } else {
        // Timer timed out.
        state.on_timer_timeout();
      }
    }
  }

  unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
}

#[cfg(test)]
mod tests {
  use super::{INPUT_FIRST, input_first};
  use std::time::{Duration, Instant};

  #[test]
  fn work_asked_at_once_lets_waiting_input_go_first_but_not_for_ever() {
    let start = Instant::now();
    let mut since = None;
    assert!(!input_first(false, &mut since, start));
    assert!(input_first(true, &mut since, start));
    assert!(input_first(true, &mut since, start + INPUT_FIRST / 2));
    assert!(!input_first(true, &mut since, start + INPUT_FIRST));
    assert_eq!(since, None);
    let later = start + INPUT_FIRST + Duration::from_millis(1);
    assert!(input_first(true, &mut since, later));
    assert!(!input_first(false, &mut since, later));
    assert_eq!(since, None);
  }
}
