use std::sync::{Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use crate::Held as _;

pub struct Told<T> {
    state: Mutex<Telling<T>>,
    changed: Condvar,
}
struct Telling<T> {
    value: Option<T>,
    waiting: usize,
}
impl<T: Clone> Told<T> {
    #[must_use]
    pub const fn new() -> Self {
        Self { state: Mutex::new(Telling { value: None, waiting: 0 }), changed: Condvar::new() }
    }
    pub fn tell(&self, value: T) -> bool {
        let mut state = self.state.held();
        if state.value.is_some() {
            return false;
        }
        state.value = Some(value);
        drop(state);
        self.changed.notify_all();
        true
    }
    pub fn wait(&self, limit: Duration) -> Option<T> {
        let deadline = Instant::now().checked_add(limit);
        let mut state = self.state.held();
        state.waiting += 1;
        while state.value.is_none() {
            let left =
                deadline.map_or(Duration::MAX, |at| at.saturating_duration_since(Instant::now()));
            if left.is_zero() {
                break;
            }
            state =
                self.changed.wait_timeout(state, left).unwrap_or_else(PoisonError::into_inner).0;
        }
        state.waiting -= 1;
        state.value.clone()
    }
    pub fn waiting(&self) -> usize {
        self.state.held().waiting
    }
}
impl<T: Clone> Default for Told<T> {
    fn default() -> Self {
        Self::new()
    }
}
#[cfg(test)]
mod tests {
    use super::Told;
    use std::sync::mpsc::{channel, Receiver};
    use std::time::Duration;

    const LONG: Duration = Duration::from_secs(60);
    const SOON: Duration = Duration::from_secs(10);

    fn waiter(told: &'static Told<u32>) -> Receiver<Option<u32>> {
        let (back, came) = channel();
        std::thread::spawn(move || back.send(told.wait(LONG)));
        came
    }
    fn until_waiting(told: &Told<u32>, many: usize) {
        for _ in 0..50_000_000_u64 {
            if told.waiting() == many {
                return;
            }
            std::thread::yield_now();
        }
        panic!("{many} waiters never waited");
    }
    #[test]
    fn every_waiter_is_woken_by_the_telling_and_not_by_its_limit() {
        let told: &'static Told<u32> = Box::leak(Box::new(Told::new()));
        let (first, second) = (waiter(told), waiter(told));
        until_waiting(told, 2);
        assert!(told.tell(7));
        assert_eq!(first.recv_timeout(SOON), Ok(Some(7)), "the first slept through the telling");
        assert_eq!(second.recv_timeout(SOON), Ok(Some(7)), "the second slept through the telling");
        assert_eq!(told.waiting(), 0);
    }
    #[test]
    fn the_first_telling_is_kept_and_an_untold_wait_ends_at_its_limit() {
        let told = Told::new();
        assert_eq!(told.wait(Duration::ZERO), None);
        assert_eq!(told.wait(Duration::from_millis(20)), None);
        assert!(told.tell(1));
        assert!(!told.tell(2));
        assert_eq!(told.wait(Duration::ZERO), Some(1));
        assert_eq!(told.waiting(), 0);
    }
}
