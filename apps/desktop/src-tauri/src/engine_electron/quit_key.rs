use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const HOLD: Duration = Duration::from_secs(1);
const LOOK_EVERY: Duration = Duration::from_millis(20);
const SESSION: i32 = 0;
const COMMAND: u64 = 1 << 20;
static LOOKING: AtomicBool = AtomicBool::new(false);
#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventSourceKeyState(state: i32, key: u16) -> bool;
    fn CGEventSourceFlagsState(state: i32) -> u64;
}
fn held(key: u16) -> bool {
    unsafe {
        CGEventSourceFlagsState(SESSION) & COMMAND != 0 && CGEventSourceKeyState(SESSION, key)
    }
}
pub(crate) fn watch(then: impl FnOnce(bool) + Send + 'static) {
    if LOOKING.swap(true, Ordering::SeqCst) {
        return;
    }
    let key = crate::hotkeys::code_of('q');
    std::thread::spawn(move || {
        let began = Instant::now();
        let mut still = true;
        while still && began.elapsed() < HOLD {
            std::thread::sleep(LOOK_EVERY);
            still = held(key);
        }
        LOOKING.store(false, Ordering::SeqCst);
        then(still);
    });
}
