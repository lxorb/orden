use std::ops::Deref;
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::Duration;

use crate::Held as _;

#[derive(Default)]
pub struct Watched<T>(Mutex<T>, Condvar);
impl<T> Watched<T> {
    pub const fn new(value: T) -> Self {
        Self(Mutex::new(value), Condvar::new())
    }
    pub fn seen(&self) -> impl Deref<Target = T> + '_ {
        self.0.held()
    }
    pub fn change<R>(&self, change: impl FnOnce(&mut T) -> R) -> R {
        let done = change(&mut self.0.held());
        self.1.notify_all();
        done
    }
    pub fn until(&self, patience: Duration, mut ready: impl FnMut(&T) -> bool) -> bool {
        let mut is_ready = false;
        let waits = |value: &mut T| {
            is_ready = ready(value);
            !is_ready
        };
        drop(
            self.1
                .wait_timeout_while(self.0.held(), patience, waits)
                .unwrap_or_else(PoisonError::into_inner),
        );
        is_ready
    }
}
#[cfg(test)]
mod tests {
    use super::Watched;
    use std::sync::mpsc::channel;
    use std::time::{Duration, Instant};

    #[test]
    fn who_waits_is_woken_by_the_change_and_not_by_the_limit() {
        const LONG: Duration = Duration::from_secs(60);
        static COUNT: Watched<u32> = Watched::new(0);
        let (looks, looked) = channel();
        let waiting = crate::lane::beside(move || {
            COUNT.until(LONG, |count| {
                looks.send(()).expect("the test");
                *count == 2
            })
        });
        let started = Instant::now();
        for _ in 0..2 {
            looked.recv().expect("a look");
            COUNT.change(|count| *count += 1);
        }
        assert!(waiting.join());
        assert!(started.elapsed() < LONG / 2, "it slept through the change");
        assert!(!COUNT.until(Duration::ZERO, |count| *count == 3));
        assert_eq!(*COUNT.seen(), 2);
    }
}
