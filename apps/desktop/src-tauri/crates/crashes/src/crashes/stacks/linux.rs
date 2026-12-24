use orden_base::Held as _;
use std::ffi::c_int;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, Once};
use std::time::{Duration, Instant};

pub use super::unix::place_of;
use super::{unix, Raw, MOST_FRAMES, MOST_THREADS};

pub fn trace(ips: &mut [usize]) -> usize {
    let _walking = walking();
    unix::trace(ips)
}
fn asking_signal() -> c_int {
    libc::SIGRTMIN() + 6
}
static ASKED: AtomicUsize = AtomicUsize::new(0);
static TARGET: AtomicUsize = AtomicUsize::new(0);
static ANSWERED: AtomicUsize = AtomicUsize::new(0);
static ANSWER_LEN: AtomicUsize = AtomicUsize::new(0);
static ANSWER: [AtomicUsize; MOST_FRAMES] = [const { AtomicUsize::new(0) }; MOST_FRAMES];
static ASKING: Mutex<()> = Mutex::new(());
const MOST_WALKING: usize = 32;
static WALKING: [AtomicUsize; MOST_WALKING] = [const { AtomicUsize::new(0) }; MOST_WALKING];
pub struct Walking(Option<usize>);
impl Drop for Walking {
    fn drop(&mut self) {
        if let Some(at) = self.0 {
            WALKING[at].store(0, Ordering::Release);
        }
    }
}
pub fn walking() -> Walking {
    let me = this_thread();
    if me == 0 || is_walking(me) {
        return Walking(None);
    }
    Walking(
        WALKING.iter().position(|slot| {
            slot.compare_exchange(0, me, Ordering::AcqRel, Ordering::Relaxed).is_ok()
        }),
    )
}
fn is_walking(me: usize) -> bool {
    WALKING.iter().any(|slot| slot.load(Ordering::Acquire) == me)
}
fn unwinding() -> bool {
    std::thread::panicking()
}
static INSTALLED: Once = Once::new();
#[allow(unsafe_code)]
fn this_thread() -> usize {
    usize::try_from(unsafe { libc::gettid() }).unwrap_or(0)
}
extern "C" fn answer(_signal: c_int) {
    let asked = ASKED.load(Ordering::Acquire);
    let me = this_thread();
    if TARGET.load(Ordering::Acquire) != me {
        return;
    }
    let mut ips = [0usize; MOST_FRAMES];
    let len = if is_walking(me) || unwinding() { 0 } else { trace(&mut ips) };
    for (at, ip) in ips[..len].iter().enumerate() {
        ANSWER[at].store(*ip, Ordering::Relaxed);
    }
    ANSWER_LEN.store(len, Ordering::Relaxed);
    ANSWERED.store(asked, Ordering::Release);
}
#[allow(unsafe_code)]
pub fn start() {
    INSTALLED.call_once(|| unsafe {
        let mut action: libc::sigaction = std::mem::zeroed();
        action.sa_sigaction = answer as extern "C" fn(c_int) as usize;
        action.sa_flags = libc::SA_RESTART;
        libc::sigemptyset(&raw mut action.sa_mask);
        libc::sigaction(asking_signal(), &raw const action, std::ptr::null_mut());
    });
}
enum Asked {
    Answered(Vec<usize>),
    Unreached,
    Silent,
}
fn asked_of(target: usize, within: Duration, send: impl FnOnce(c_int) -> bool) -> Asked {
    TARGET.store(target, Ordering::Release);
    let asked = ASKED.fetch_add(1, Ordering::AcqRel) + 1;
    if !send(asking_signal()) {
        return Asked::Unreached;
    }
    let started = Instant::now();
    while ANSWERED.load(Ordering::Acquire) != asked {
        if started.elapsed() >= within {
            return Asked::Silent;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    let len = ANSWER_LEN.load(Ordering::Relaxed).min(MOST_FRAMES);
    Asked::Answered(ANSWER[..len].iter().map(|one| one.load(Ordering::Relaxed)).collect())
}
fn asking(
    target: usize,
    silent: &mut u32,
    within: Duration,
    send: impl FnOnce(c_int) -> bool,
) -> Vec<usize> {
    if *silent >= 3 {
        return Vec::new();
    }
    match asked_of(target, within, send) {
        Asked::Answered(ips) => ips,
        Asked::Unreached => Vec::new(),
        Asked::Silent => {
            *silent += 1;
            Vec::new()
        }
    }
}
#[allow(unsafe_code)]
pub fn every_thread(within: Duration) -> Vec<Raw> {
    start();
    let _one_at_a_time = ASKING.held();
    let started = Instant::now();
    let pid = std::process::id();
    let me = unsafe { libc::gettid() };
    let Ok(tasks) = std::fs::read_dir("/proc/self/task") else {
        return Vec::new();
    };
    let mut ids: Vec<i32> = tasks
        .flatten()
        .filter_map(|entry| entry.file_name().to_str()?.parse().ok())
        .filter(|tid| *tid != me)
        .collect();
    ids.sort_unstable();
    let mut found = Vec::new();
    let mut silent = 0;
    for tid in ids.into_iter().take(MOST_THREADS) {
        let left = within.saturating_sub(started.elapsed());
        if left.is_zero() {
            break;
        }
        let name = std::fs::read_to_string(format!("/proc/self/task/{tid}/comm"))
            .map(|said| said.trim().to_owned())
            .unwrap_or_default();
        let Ok(process) = i32::try_from(pid) else {
            break;
        };
        let target = usize::try_from(tid).unwrap_or(0);
        let ips = asking(target, &mut silent, left.min(Duration::from_secs(1)), |signal| unsafe {
            libc::tgkill(process, tid, signal) == 0
        });
        found.push(Raw { name, main: i64::from(tid) == i64::from(pid), ips });
    }
    found
}
#[cfg(test)]
#[allow(unsafe_code)]
fn one_thread(target: usize, within: Duration) -> Vec<usize> {
    start();
    let _one_at_a_time = ASKING.held();
    let mut silent = 0;
    asking(target, &mut silent, within, |signal| {
        i32::try_from(target)
            .is_ok_and(|tid| unsafe { libc::tgkill(libc::getpid(), tid, signal) == 0 })
    })
}
pub fn mark_main() {}
#[cfg(test)]
mod tests {
    use std::process::{Command, Stdio};
    use std::sync::mpsc;
    use std::time::Duration;

    const CHILD: &str = "ORDEN_STACKS_TEST_CHILD";
    #[allow(unsafe_code)]
    fn small_alternate_stack() {
        let page = 4096;
        unsafe {
            let room = libc::mmap(
                std::ptr::null_mut(),
                2 * page,
                libc::PROT_READ | libc::PROT_WRITE,
                libc::MAP_PRIVATE | libc::MAP_ANONYMOUS,
                -1,
                0,
            );
            assert_ne!(room, libc::MAP_FAILED);
            assert_eq!(libc::mprotect(room, page, libc::PROT_NONE), 0);
            let stack = libc::stack_t {
                ss_sp: room.cast::<u8>().add(page).cast(),
                ss_flags: 0,
                ss_size: page,
            };
            assert_eq!(libc::sigaltstack(&raw const stack, std::ptr::null_mut()), 0);
        }
    }
    #[test]
    fn a_thread_is_walked_on_its_own_stack_not_its_small_alternate_one() {
        if std::env::var_os(CHILD).is_some() {
            let (told, heard) = mpsc::channel::<()>();
            let (ready, readied) = mpsc::channel::<()>();
            let waiter = orden_base::lane::beside(move || {
                small_alternate_stack();
                ready.send(()).expect("ready");
                let _ = heard.recv();
            });
            readied.recv().expect("readied");
            let threads = super::every_thread(Duration::from_secs(10));
            told.send(()).expect("told");
            waiter.join();
            let found =
                threads.iter().find(|one| one.name.contains("linux.rs")).expect("the thread");
            assert!(found.ips.len() >= 3, "only {} frames", found.ips.len());
        } else {
            let status = Command::new(std::env::current_exe().expect("the tests"))
                .args([
                    "--exact",
                    "crashes::stacks::linux::tests::a_thread_is_walked_on_its_own_stack_not_its_small_alternate_one",
                    "--test-threads=1",
                ])
                .env(CHILD, "1")
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .expect("the child ran");
            assert!(status.success(), "the child ended with {status}");
        }
    }
    fn frames_of(
        waiting: impl FnOnce(mpsc::Sender<()>, mpsc::Receiver<()>) + Send + 'static,
    ) -> usize {
        let (told, heard) = mpsc::channel::<()>();
        let (ready, readied) = mpsc::channel::<()>();
        let (named, which) = mpsc::channel::<usize>();
        let waiter = orden_base::lane::beside(move || {
            named.send(super::this_thread()).expect("named");
            waiting(ready, heard);
        });
        let target = which.recv().expect("the thread");
        readied.recv().expect("readied");
        let ips = super::one_thread(target, Duration::from_secs(10));
        told.send(()).expect("told");
        waiter.join();
        ips.len()
    }
    #[test]
    fn a_thread_already_walking_its_stack_is_not_walked_again_inside_itself() {
        let frames = frames_of(|ready, heard| {
            let _walking = super::walking();
            ready.send(()).expect("ready");
            let _ = heard.recv();
        });
        assert_eq!(frames, 0);
        let frames = frames_of(|ready, heard| {
            drop(super::walking());
            ready.send(()).expect("ready");
            let _ = heard.recv();
        });
        assert!(frames >= 3, "only {frames} frames");
    }
    struct WaitsWhileUnwinding {
        ready: mpsc::Sender<()>,
        heard: mpsc::Receiver<()>,
    }
    impl Drop for WaitsWhileUnwinding {
        fn drop(&mut self) {
            self.ready.send(()).expect("ready");
            let _ = self.heard.recv();
        }
    }
    #[test]
    fn a_thread_unwinding_from_a_panic_is_not_walked_inside_its_unwinder() {
        let frames = frames_of(|ready, heard| {
            let unwinding = move || {
                let _waits = WaitsWhileUnwinding { ready, heard };
                std::panic::resume_unwind(Box::new("unwinding"));
            };
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(unwinding));
        });
        assert_eq!(frames, 0);
    }
}
