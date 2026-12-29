use std::{thread, time::Duration};

use cef::{sys::cef_thread_id_t, *};

const LOOK_EVERY_MS: i64 = 30_000;
const QUIET: Duration = Duration::from_secs(1);

fn spent() -> Duration {
  let mut now = libc::timespec { tv_sec: 0, tv_nsec: 0 };
  unsafe { libc::clock_gettime(libc::CLOCK_PROCESS_CPUTIME_ID, &raw mut now) };
  Duration::new(now.tv_sec.unsigned_abs(), now.tv_nsec.unsigned_abs() as u32)
}

wrap_task! {
  struct Look {
    on: cef_thread_id_t,
    before: Duration,
    worked: bool,
  }

  impl Task {
    fn execute(&self) {
      let now = spent();
      let quiet = now.saturating_sub(self.before) < QUIET;
      if quiet && self.worked {
        let _ = thread::Builder::new()
          .name("give-back".to_owned())
          .spawn(|| unsafe { libc::malloc_trim(0) });
      }
      look_later(self.on, now, !quiet);
    }
  }
}

fn look_later(on: cef_thread_id_t, before: Duration, worked: bool) {
  post_delayed_task(on.into(), Some(&mut Look::new(on, before, worked)), LOOK_EVERY_MS);
}

pub(crate) fn give_back_when_quiet(on: cef_thread_id_t) {
  look_later(on, spent(), true);
}
