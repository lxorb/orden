use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::{
  Foundation::{HWND, LPARAM, LRESULT, WPARAM},
  UI::WindowsAndMessaging::{
    CWPSTRUCT, CallNextHookEx, DispatchMessageW, GetWindowThreadProcessId, MSG,
    MWMO_INPUTAVAILABLE, MsgWaitForMultipleObjectsEx, PM_REMOVE, PeekMessageW, QS_ALLINPUT,
    SetWindowsHookExW, TranslateMessage, WH_CALLWNDPROC, WM_ENDSESSION,
  },
};

const WITHIN: Duration = Duration::from_secs(4);

const SLICE: Duration = Duration::from_millis(50);

type Quit = Box<dyn Fn() + Send + Sync>;

static QUIT: OnceLock<Quit> = OnceLock::new();

static ASKED: AtomicBool = AtomicBool::new(false);

static OVER: AtomicBool = AtomicBool::new(false);

static HOOKED: AtomicBool = AtomicBool::new(false);

pub fn hear_session_end(quit: impl Fn() + Send + Sync + 'static) {
  let _ = QUIT.set(Box::new(quit));
}

pub(crate) fn hear_session_end_on_the_thread_of(window: HWND) {
  if HOOKED.swap(true, Ordering::SeqCst) {
    return;
  }
  let thread = unsafe { GetWindowThreadProcessId(window, None) };
  let hooked =
    thread != 0 && unsafe { SetWindowsHookExW(WH_CALLWNDPROC, Some(sent), None, thread) }.is_ok();
  HOOKED.store(hooked, Ordering::SeqCst);
}

pub(crate) fn ran_to_the_end() {
  OVER.store(true, Ordering::SeqCst);
}

fn first_end(msg: u32, wparam: WPARAM) -> Option<&'static Quit> {
  let quit = QUIT.get().filter(|_| msg == WM_ENDSESSION && wparam.0 != 0)?;
  (!ASKED.swap(true, Ordering::SeqCst)).then_some(quit)
}

unsafe extern "system" fn sent(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
  let message = (code >= 0 && lparam.0 != 0).then(|| unsafe { &*(lparam.0 as *const CWPSTRUCT) });
  if let Some(quit) = message.and_then(|message| first_end(message.message, message.wParam))
    && std::thread::Builder::new().name("session-end".into()).spawn(quit).is_ok()
    && pumped_until(&OVER, Instant::now() + WITHIN)
  {
    cef::shutdown();
    std::process::exit(0);
  }
  unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

fn pumped_until(over: &AtomicBool, by: Instant) -> bool {
  let mut message = MSG::default();
  while !over.load(Ordering::SeqCst) {
    let left = by.saturating_duration_since(Instant::now());
    if left.is_zero() {
      return false;
    }
    let wait = u32::try_from(left.min(SLICE).as_millis()).unwrap_or(1).max(1);
    let _ = unsafe { MsgWaitForMultipleObjectsEx(None, wait, QS_ALLINPUT, MWMO_INPUTAVAILABLE) };
    while !over.load(Ordering::SeqCst)
      && unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool()
    {
      unsafe {
        let _ = TranslateMessage(&message);
        let _ = DispatchMessageW(&message);
      }
    }
  }
  true
}

#[cfg(test)]
mod tests {
  use super::{ASKED, first_end, hear_session_end, pumped_until};
  use std::sync::Arc;
  use std::sync::atomic::{AtomicBool, Ordering};
  use std::time::{Duration, Instant};
  use windows::Win32::Foundation::WPARAM;
  use windows::Win32::UI::WindowsAndMessaging::{WM_CLOSE, WM_ENDSESSION, WM_QUERYENDSESSION};

  #[test]
  fn only_the_first_end_of_a_session_asks_for_the_quit() {
    hear_session_end(|| {});
    assert!(first_end(WM_QUERYENDSESSION, WPARAM(1)).is_none());
    assert!(first_end(WM_CLOSE, WPARAM(1)).is_none());
    assert!(first_end(WM_ENDSESSION, WPARAM(0)).is_none());
    assert!(!ASKED.load(Ordering::SeqCst));
    assert!(first_end(WM_ENDSESSION, WPARAM(1)).is_some());
    assert!(first_end(WM_ENDSESSION, WPARAM(1)).is_none());
  }

  #[test]
  fn the_wait_for_the_quit_ends_when_it_is_over_or_by_its_bound() {
    let over = Arc::new(AtomicBool::new(false));
    let start = Instant::now();
    assert!(!pumped_until(&over, start + Duration::from_millis(200)));
    assert!(start.elapsed() >= Duration::from_millis(200));
    let telling = over.clone();
    let told = std::thread::spawn(move || telling.store(true, Ordering::SeqCst));
    let start = Instant::now();
    assert!(pumped_until(&over, start + Duration::from_secs(5)));
    assert!(start.elapsed() < Duration::from_secs(5));
    told.join().expect("the telling thread");
  }
}
