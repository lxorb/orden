#![allow(unsafe_code)]
use orden_base::Held as _;
use std::ffi::c_int;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

pub use super::unix::{place_of, trace};
use super::{frame_of, Raw, MOST_FRAMES, MOST_THREADS};

unsafe extern "C" {
    static mach_task_self_: libc::mach_port_t;
    fn mach_port_deallocate(task: libc::mach_port_t, name: libc::mach_port_t) -> c_int;
    fn thread_suspend(thread: libc::thread_act_t) -> c_int;
    fn thread_resume(thread: libc::thread_act_t) -> c_int;
    fn thread_get_state(
        thread: libc::thread_act_t,
        flavor: c_int,
        state: *mut u64,
        words: *mut u32,
    ) -> c_int;
    fn vm_read_overwrite(
        task: libc::mach_port_t,
        from: usize,
        size: usize,
        into: *mut u64,
        got: *mut usize,
    ) -> c_int;
}
const REGISTERS: usize = 34;
#[cfg(target_arch = "aarch64")]
mod cpu {
    pub const FLAVOR: std::ffi::c_int = 6;
    pub const WORDS: u32 = 68;
    pub const FRAME: usize = 29;
    pub const STACK: usize = 31;
    pub const AT: usize = 32;
    pub fn caller(held: &[u64; super::REGISTERS], _top: Option<u64>) -> u64 {
        held[30]
    }
}
#[cfg(target_arch = "x86_64")]
mod cpu {
    pub const FLAVOR: std::ffi::c_int = 4;
    pub const WORDS: u32 = 42;
    pub const FRAME: usize = 6;
    pub const STACK: usize = 7;
    pub const AT: usize = 16;
    pub fn caller(_held: &[u64; super::REGISTERS], top: Option<u64>) -> u64 {
        top.unwrap_or(0)
    }
}
static MAIN: OnceLock<libc::pthread_t> = OnceLock::new();
static ASKING: Mutex<()> = Mutex::new(());
pub struct Walking;
pub fn walking() -> Walking {
    Walking
}
pub fn start() {}
pub fn mark_main() {
    if unsafe { libc::pthread_main_np() } != 0 {
        let _ = MAIN.set(unsafe { libc::pthread_self() });
    }
}
fn plain(address: u64) -> usize {
    usize::try_from(address & 0x7fff_ffff_ffff).unwrap_or(0)
}
fn read(at: usize) -> Option<u64> {
    let mut word = 0;
    let mut got = 0;
    (unsafe { vm_read_overwrite(mach_task_self_, at, 8, &raw mut word, &raw mut got) } == 0)
        .then_some(word)
}
fn frames(held: &[u64; REGISTERS], ips: &mut [usize; MOST_FRAMES]) -> usize {
    ips[0] = plain(held[cpu::AT]);
    ips[1] = plain(cpu::caller(held, read(plain(held[cpu::STACK]))));
    let mut len = 2;
    let mut frame = plain(held[cpu::FRAME]);
    while len < ips.len() {
        let (Some(next), Some(back)) = (read(frame), read(frame.saturating_add(8))) else {
            break;
        };
        if back == 0 {
            break;
        }
        ips[len] = plain(back);
        len += 1;
        if plain(next) <= frame {
            break;
        }
        frame = plain(next);
    }
    len
}
fn walked(port: libc::thread_act_t) -> Vec<usize> {
    let mut held = [0u64; REGISTERS];
    let mut words = cpu::WORDS;
    let mut ips = [0usize; MOST_FRAMES];
    let mut len = 0;
    if unsafe { thread_suspend(port) } != 0 {
        return Vec::new();
    }
    if unsafe { thread_get_state(port, cpu::FLAVOR, held.as_mut_ptr(), &raw mut words) } == 0 {
        len = frames(&held, &mut ips);
    }
    unsafe {
        thread_resume(port);
    }
    code_only(&ips[..len])
}
fn code_only(ips: &[usize]) -> Vec<usize> {
    let from = |ip: usize| frame_of(ip).module;
    let waits = ips.first().is_some_and(|ip| from(*ip) == "libsystem_kernel.dylib");
    ips.iter()
        .enumerate()
        .filter(|(at, _)| waits || *at != 1)
        .map(|(_, ip)| *ip)
        .take_while(|ip| from(*ip) != "?")
        .collect()
}
pub fn every_thread(_within: Duration) -> Vec<Raw> {
    let _one_at_a_time = ASKING.held();
    let me = unsafe { libc::pthread_self() };
    let task = unsafe { mach_task_self_ };
    let mut list: libc::thread_act_array_t = std::ptr::null_mut();
    let mut count: libc::mach_msg_type_number_t = 0;
    if unsafe { libc::task_threads(task, &raw mut list, &raw mut count) } != 0 || list.is_null() {
        return Vec::new();
    }
    let ports: Vec<libc::thread_act_t> =
        (0..count as usize).map(|at| unsafe { *list.add(at) }).collect();
    let mut found = Vec::new();
    for port in &ports {
        let thread = unsafe { libc::pthread_from_mach_thread_np(*port) };
        if thread == 0 || unsafe { libc::pthread_equal(thread, me) } != 0 {
            continue;
        }
        if found.len() >= MOST_THREADS {
            break;
        }
        let mut named = [0u8; 64];
        let name =
            if unsafe { libc::pthread_getname_np(thread, named.as_mut_ptr().cast(), named.len()) }
                == 0
            {
                let len = named.iter().position(|one| *one == 0).unwrap_or(0);
                String::from_utf8_lossy(&named[..len]).into_owned()
            } else {
                String::new()
            };
        found.push(Raw { name, main: MAIN.get() == Some(&thread), ips: walked(*port) });
    }
    for port in ports {
        unsafe {
            mach_port_deallocate(task, port);
        }
    }
    unsafe {
        libc::vm_deallocate(
            task,
            list as libc::vm_address_t,
            count as usize * std::mem::size_of::<libc::thread_act_t>(),
        );
    }
    found
}
#[cfg(test)]
mod tests {
    use super::{code_only, cpu, every_thread, frames, plain, MOST_FRAMES, REGISTERS};
    use std::sync::mpsc;
    use std::time::Duration;

    #[test]
    fn what_a_register_points_at_is_never_told_as_a_frame() {
        let secret = 0x0073_6563_7265_u64;
        let data = [0, secret, secret];
        let at = every_thread as *const () as usize;
        let mut held = [secret; REGISTERS];
        held[cpu::AT] = at as u64;
        held[cpu::FRAME] = data.as_ptr() as u64;
        held[cpu::STACK] = data[1..].as_ptr() as u64;
        let mut ips = [0; MOST_FRAMES];
        let len = frames(&held, &mut ips);
        assert_eq!(ips[..len], [at, plain(secret), plain(secret)]);
        assert_eq!(code_only(&ips[..len]), [at]);
    }
    #[test]
    fn a_thread_that_waits_is_not_woken_by_being_walked() {
        let (ready, readied) = mpsc::channel::<()>();
        let (told, heard) = mpsc::channel();
        let waiter = orden_base::lane::beside(move || {
            ready.send(()).expect("ready");
            told.send(unsafe { libc::poll(std::ptr::null_mut(), 0, 1_000) }).expect("told");
        });
        readied.recv().expect("readied");
        let mut walks = 0;
        let woken = loop {
            if let Ok(woken) = heard.try_recv() {
                break woken;
            }
            assert!(!every_thread(Duration::from_secs(5)).is_empty());
            walks += 1;
        };
        waiter.join();
        assert!(walks > 0);
        assert_eq!(woken, 0);
    }
}
