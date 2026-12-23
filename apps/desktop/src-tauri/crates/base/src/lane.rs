use std::any::Any;
use std::future::Future;
use std::sync::mpsc::{channel, Sender};

type Made = Box<dyn Any + Send>;

pub fn lane<T: Send + 'static>(work: impl Fn(T) + Send + 'static) -> Sender<T> {
    let (send, taken) = channel::<T>();
    std::thread::spawn(move || taken.into_iter().for_each(work));
    send
}
pub fn waited<T: Send, F: Future<Output = T>>(work: impl FnOnce() -> F + Send) -> Option<T> {
    std::thread::scope(|on| on.spawn(|| tauri::async_runtime::block_on(work())).join().ok())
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
    use super::{lane, off_the_runtime};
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
                    let _ = released.lock().expect("the channel").recv();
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
