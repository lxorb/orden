use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use windows::Win32::{
  Foundation::{HWND, LPARAM, LRESULT, WPARAM},
  UI::Shell::{DefSubclassProc, SetWindowSubclass},
  UI::WindowsAndMessaging::{
    CWPSTRUCT, CallNextHookEx, DispatchMessageW, GetWindowThreadProcessId, MSG,
    MWMO_INPUTAVAILABLE, MsgWaitForMultipleObjectsEx, PM_REMOVE, PeekMessageW, QS_ALLINPUT,
    SetWindowsHookExW, TranslateMessage, WH_CALLWNDPROC, WM_ENDSESSION,
  },
};

const SPARED: usize = 127;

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
  if let Some(message) = message
    && message.message == WM_ENDSESSION
  {
    let _ = unsafe { SetWindowSubclass(message.hwnd, Some(spared), SPARED, 0) };
  }
  if let Some(quit) = message.and_then(|message| first_end(message.message, message.wParam))
    && std::thread::Builder::new().name("session-end".into()).spawn(quit).is_ok()
    && pumped_until(&OVER, Instant::now() + WITHIN)
  {
    cef::shutdown();
    std::process::exit(0);
  }
  unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

unsafe extern "system" fn spared(
  hwnd: HWND,
  msg: u32,
  wparam: WPARAM,
  lparam: LPARAM,
  _subclass_id: usize,
  _data: usize,
) -> LRESULT {
  if msg == WM_ENDSESSION && wparam.0 == 0 {
    return LRESULT(0);
  }
  unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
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
  use super::{
    ASKED, first_end, hear_session_end, hear_session_end_on_the_thread_of, pumped_until,
  };
  use std::sync::Arc;
  use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
  use std::time::{Duration, Instant};
  use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
  use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GWLP_WNDPROC, MSG, SendMessageW,
    SetWindowLongPtrW, WM_CLOSE, WM_ENDSESSION, WM_QUERYENDSESSION, WS_POPUP,
  };
  use windows::core::w;

  static ENDS: AtomicU32 = AtomicU32::new(0);

  unsafe extern "system" fn engine(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
  ) -> LRESULT {
    if msg == WM_ENDSESSION {
      ENDS.fetch_add(1, Ordering::SeqCst);
    }
    unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
  }

  fn called_off(hwnd: HWND) {
    let (at, over) = (hwnd.0 as isize, AtomicBool::new(false));
    std::thread::scope(|scope| {
      scope.spawn(|| {
        unsafe { SendMessageW(HWND(at as _), WM_ENDSESSION, None, None) };
        over.store(true, Ordering::SeqCst);
      });
      assert!(pumped_until(&over, Instant::now() + Duration::from_secs(5)));
    });
  }

  #[test]
  fn a_window_never_hears_of_an_end_that_was_called_off_and_hears_of_a_real_one() {
    let hwnd = unsafe {
      let hwnd = CreateWindowExW(
        Default::default(),
        w!("STATIC"),
        None,
        WS_POPUP,
        0,
        0,
        0,
        0,
        None,
        None,
        None,
        None,
      )
      .expect("a window");
      SetWindowLongPtrW(hwnd, GWLP_WNDPROC, engine as *const () as isize);
      hwnd
    };
    called_off(hwnd);
    assert_eq!(ENDS.load(Ordering::SeqCst), 1);
    hear_session_end_on_the_thread_of(hwnd);
    called_off(hwnd);
    assert_eq!(ENDS.load(Ordering::SeqCst), 1);
    let end = MSG { hwnd, message: WM_ENDSESSION, wParam: WPARAM(1), ..Default::default() };
    unsafe { DispatchMessageW(&end) };
    assert_eq!(ENDS.load(Ordering::SeqCst), 2);
  }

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
