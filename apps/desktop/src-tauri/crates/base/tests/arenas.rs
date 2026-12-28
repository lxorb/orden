#![cfg(all(target_os = "linux", target_env = "gnu"))]
use std::sync::Barrier;

#[allow(unsafe_code, reason = "glibc tells of its arenas by a call of C")]
fn arenas() -> usize {
    let mut text = std::ptr::null_mut();
    let mut long = 0;
    let told = unsafe {
        let into = libc::open_memstream(&raw mut text, &raw mut long);
        libc::malloc_info(0, into);
        libc::fclose(into);
        let told = std::slice::from_raw_parts(text.cast::<u8>(), long).to_vec();
        libc::free(text.cast());
        told
    };
    String::from_utf8_lossy(&told).matches("<heap nr=").count()
}
#[test]
fn many_threads_share_a_few_arenas() {
    orden_base::linux::few_arenas();
    let all = Barrier::new(16);
    std::thread::scope(|scope| {
        for at in 0..16 {
            let all = &all;
            scope.spawn(move || {
                all.wait();
                let held = vec![1_u8; 5_000 + at];
                all.wait();
                assert!(arenas() <= 2);
                all.wait();
                drop(held);
            });
        }
    });
}
