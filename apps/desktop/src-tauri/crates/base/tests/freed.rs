#![cfg(all(target_os = "linux", target_env = "gnu"))]

const LARGE: usize = 4 << 20;

#[allow(unsafe_code, reason = "glibc tells of its memory by a call of C")]
fn given_back_when_freed() -> usize {
    unsafe { libc::mallinfo2() }.hblkhd
}
#[test]
fn a_large_block_goes_back_to_the_system_however_often_one_was_freed() {
    orden_base::linux::freed_goes_back();
    for _ in 0..3 {
        let before = given_back_when_freed();
        let held = std::hint::black_box(vec![1_u8; LARGE]);
        assert!(given_back_when_freed() >= before + LARGE);
        drop(held);
        assert_eq!(given_back_when_freed(), before);
    }
}
