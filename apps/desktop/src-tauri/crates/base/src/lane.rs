#![allow(
    clippy::disallowed_methods,
    reason = "every thread, all blocking work and every lock starts here"
)]
use std::any::Any;
use std::future::Future;
use std::io::Write as _;
use std::panic::{catch_unwind, resume_unwind, AssertUnwindSafe, Location};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError, TryLockError};
use std::thread::{current, Builder, JoinHandle, ThreadId};

type Made = Box<dyn Any + Send>;

pub trait Held<T: ?Sized> {
    fn held(&self) -> MutexGuard<'_, T>;
    fn held_now(&self) -> Option<MutexGuard<'_, T>>;
}
impl<T: ?Sized> Held<T> for Mutex<T> {
    fn held(&self) -> MutexGuard<'_, T> {
        self.lock().unwrap_or_else(PoisonError::into_inner)
    }
    fn held_now(&self) -> Option<MutexGuard<'_, T>> {
        match self.try_lock() {
            Ok(held) => Some(held),
            Err(TryLockError::Poisoned(held)) => Some(held.into_inner()),
            Err(TryLockError::WouldBlock) => None,
        }
    }
}
static WINDOW: OnceLock<(ThreadId, fn(String))> = OnceLock::new();
pub fn mark_window_thread(waited: fn(String)) {
    let _ = WINDOW.set((current().id(), waited));
}
pub fn on_window_thread() -> bool {
    WINDOW.get().is_some_and(|(window, _)| *window == current().id())
}
#[derive(Default)]
pub struct Slow<T>(Mutex<T>);
impl<T> Slow<T> {
    pub const fn new(value: T) -> Self {
        Self(Mutex::new(value))
    }
    #[track_caller]
    pub fn slowly(&self) -> MutexGuard<'_, T> {
        if let Some((_, waited)) = WINDOW.get().filter(|_| on_window_thread()) {
            let at = Location::caller();
            waited(format!("{at} may wait on the window's thread"));
            debug_assert!(false, "{at} may wait on the window's thread");
        }
        self.0.held()
    }
}
#[must_use]
pub struct Beside<T>(JoinHandle<T>);
impl<T> Beside<T> {
    pub fn is_finished(&self) -> bool {
        self.0.is_finished()
    }
    pub fn join(self) -> T {
        self.0.join().unwrap_or_else(|why| resume_unwind(why))
    }
}
#[track_caller]
pub fn beside<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Beside<T> {
    Beside(begun(Box::new(work)))
}
#[track_caller]
pub fn aside(work: impl FnOnce() + Send + 'static) {
    begun(Box::new(ends_the_app(work)));
}
pub fn pooled(work: impl FnOnce() + Send + 'static) {
    drop(tauri::async_runtime::spawn_blocking(ends_the_app(work)));
}
fn ends_the_app(work: impl FnOnce()) -> impl FnOnce() {
    move || {
        if catch_unwind(AssertUnwindSafe(work)).is_err() {
            let thread = std::thread::current();
            let _ = writeln!(std::io::stderr(), "{} panicked", thread.name().unwrap_or_default());
            std::process::abort();
        }
    }
}
#[track_caller]
pub fn lane<T: Send + 'static>(work: impl Fn(T) + Send + 'static) -> Sender<T> {
    let (send, taken) = channel::<T>();
    aside(move || taken.into_iter().for_each(work));
    send
}
pub fn waited<T: Send, F: Future<Output = T>>(work: impl FnOnce() -> F + Send) -> T {
    std::thread::scope(|on| on.spawn(|| tauri::async_runtime::block_on(work())).join())
        .unwrap_or_else(|why| resume_unwind(why))
}
pub fn each_at_once<'a, T: Sync, R: Send, E: Send>(
    all: &'a [T],
    work: impl Fn(&'a T) -> Result<R, E> + Sync,
) -> Result<Vec<R>, E> {
    const HANDS: usize = 8;
    let (next, done) = (Mutex::new(all.iter()), Mutex::new(Ok(Vec::new())));
    let hand = || {
        while done.held().is_ok() {
            let one = next.held().next();
            let Some(one) = one else { return };
            let made = work(one);
            let mut done = done.held();
            match (&mut *done, made) {
                (Ok(all), Ok(made)) => all.push(made),
                (Ok(_), Err(error)) => *done = Err(error),
                (Err(_), _) => {}
            }
        }
    };
    std::thread::scope(|on| {
        for _ in 1..HANDS.min(all.len()) {
            on.spawn(hand);
        }
        hand();
    });
    done.into_inner().unwrap_or_else(PoisonError::into_inner)
}
#[track_caller]
fn begun<T: Send + 'static>(work: Box<dyn FnOnce() -> T + Send>) -> JoinHandle<T> {
    let at = Location::caller();
    let file = at.file().rsplit(['/', '\\']).next().unwrap_or_default();
    Builder::new()
        .name(format!("{file}:{}", at.line()))
        .spawn(work)
        .expect("the system gives a thread")
}
pub async fn off_the_runtime<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> T {
    match blocking(Box::new(move || Box::new(work()) as Made)).await.downcast::<T>() {
        Ok(done) => *done,
        Err(_) => unreachable!("the work made a {}", std::any::type_name::<T>()),
    }
}
async fn blocking(work: Box<dyn FnOnce() -> Made + Send>) -> Made {
    match tauri::async_runtime::spawn_blocking(work).await {
        Ok(done) => done,
        Err(error) => panic!("{error}"),
    }
}
#[cfg(test)]
mod tests {
    use super::{beside, each_at_once, lane, mark_window_thread, off_the_runtime, Slow};
    use crate::Held as _;
    use std::any::Any;
    use std::sync::mpsc::channel;
    use std::time::Duration;
    use tauri::async_runtime::block_on;

    #[test]
    fn a_panic_in_the_work_panics_the_side_that_waits() {
        let caught = std::panic::catch_unwind(|| {
            block_on(off_the_runtime(|| -> u8 { panic!("the work broke") }))
        });
        let said = caught.expect_err("the waiting side panicked");
        let said = said.downcast_ref::<String>().cloned().unwrap_or_default();
        assert!(said.contains("panicked"), "{said}");
    }
    #[test]
    fn what_the_work_made_comes_back_whole_whatever_its_type() {
        block_on(off_the_runtime(|| ()));
        assert_eq!(block_on(off_the_runtime(|| String::from("made"))), "made");
        let refused: Result<Vec<u8>, String> = block_on(off_the_runtime(|| Err("refused".into())));
        assert_eq!(refused, Err("refused".to_owned()));
        let boxed = block_on(off_the_runtime(|| Box::new(7u8) as Box<dyn Any + Send>));
        assert_eq!(boxed.downcast::<u8>().ok().map(|one| *one), Some(7));
    }
    #[test]
    fn a_slow_lock_is_refused_to_the_window_s_thread_and_given_to_any_other() {
        static SLOW: Slow<u8> = Slow::new(7);
        let taken = || std::panic::catch_unwind(|| *SLOW.slowly()).ok();
        let window = beside(move || {
            mark_window_thread(|at| panic!("{at}"));
            taken()
        });
        assert_eq!(window.join(), None);
        assert_eq!(taken(), Some(7));
    }
    #[test]
    fn work_on_each_at_once_is_done_once_each_and_ends_at_the_first_that_fails() {
        let all: Vec<u32> = (0..500).collect();
        let mut done = each_at_once(&all, |one| Ok::<_, ()>(*one)).expect("all of it");
        done.sort_unstable();
        assert_eq!(done, all);
        let asked = std::sync::Mutex::new(0);
        let refused = each_at_once(&all, |_| {
            *asked.held() += 1;
            Err::<(), _>("refused")
        });
        assert_eq!(refused, Err("refused"));
        assert!(*asked.held() <= 8);
    }
    #[test]
    fn work_is_done_in_the_order_it_was_sent() {
        let (done, heard) = channel();
        let send = lane(move |one: u32| done.send(one).expect("the test listening"));
        for one in 0..100 {
            send.send(one).expect("the lane");
        }
        let order: Vec<u32> = heard.iter().take(100).collect();
        assert_eq!(order, (0..100).collect::<Vec<_>>());
    }
    #[test]
    fn work_waiting_off_the_runtime_leaves_its_workers_free() {
        let workers = std::thread::available_parallelism().map_or(4, usize::from);
        let (release, released) = channel::<()>();
        let released = std::sync::Arc::new(std::sync::Mutex::new(released));
        let waiting: Vec<_> = (0..workers * 4)
            .map(|_| {
                let released = released.clone();
                tauri::async_runtime::spawn(off_the_runtime(move || {
                    let _ = released.held().recv();
                }))
            })
            .collect();
        let (done, heard) = channel();
        tauri::async_runtime::spawn(async move { done.send(()) });
        assert!(heard.recv_timeout(Duration::from_secs(5)).is_ok());
        drop(release);
        for one in waiting {
            tauri::async_runtime::block_on(one).expect("the waiting work");
        }
    }
}
