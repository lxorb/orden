use std::ffi::{c_int, c_void};

use super::Place;

#[repr(C)]
struct UnwindContext {
    _opaque: [u8; 0],
}
type Step = extern "C" fn(*mut UnwindContext, *mut c_void) -> c_int;
#[allow(unsafe_code)]
unsafe extern "C" {
    fn _Unwind_Backtrace(step: Step, held: *mut c_void) -> c_int;
    fn _Unwind_GetIP(context: *mut UnwindContext) -> usize;
}
const NO_REASON: c_int = 0;
const END_OF_STACK: c_int = 5;
struct Gathered<'a> {
    ips: &'a mut [usize],
    len: usize,
}
#[allow(unsafe_code)]
extern "C" fn step(context: *mut UnwindContext, held: *mut c_void) -> c_int {
    let gathered = unsafe { &mut *held.cast::<Gathered>() };
    if gathered.len >= gathered.ips.len() {
        return END_OF_STACK;
    }
    let ip = unsafe { _Unwind_GetIP(context) };
    if ip == 0 {
        return END_OF_STACK;
    }
    gathered.ips[gathered.len] = ip;
    gathered.len += 1;
    NO_REASON
}
#[allow(unsafe_code)]
pub fn handled(signal: c_int, handler: usize, flags: c_int) -> libc::sigaction {
    unsafe {
        let mut before: libc::sigaction = std::mem::zeroed();
        let mut action: libc::sigaction = std::mem::zeroed();
        action.sa_sigaction = handler;
        action.sa_flags = flags;
        libc::sigemptyset(&raw mut action.sa_mask);
        libc::sigaction(signal, &raw const action, &raw mut before);
        before
    }
}
#[allow(unsafe_code)]
pub fn trace(ips: &mut [usize]) -> usize {
    let mut gathered = Gathered { ips, len: 0 };
    unsafe {
        _Unwind_Backtrace(step, (&raw mut gathered).cast());
    }
    gathered.len
}
#[allow(unsafe_code)]
pub fn place_of(ip: usize) -> Place {
    let mut place = Place::new();
    let mut found: libc::Dl_info = unsafe { std::mem::zeroed() };
    if unsafe { libc::dladdr(ip as *const c_void, &raw mut found) } == 0 {
        return place;
    }
    if !found.dli_fname.is_null() {
        let path = unsafe { std::ffi::CStr::from_ptr(found.dli_fname) };
        place.name_module(path.to_bytes());
    }
    place.base = found.dli_fbase as usize;
    if !found.dli_sname.is_null() && !found.dli_saddr.is_null() && !own_image(found.dli_fbase) {
        let name = unsafe { std::ffi::CStr::from_ptr(found.dli_sname) };
        place.name_symbol(name.to_bytes());
    }
    place
}
#[allow(unsafe_code)]
fn own_image(base: *mut c_void) -> bool {
    let mut info: libc::Dl_info = unsafe { std::mem::zeroed() };
    let here = own_image as fn(*mut c_void) -> bool as *const c_void;
    (unsafe { libc::dladdr(here, &raw mut info) } != 0) && info.dli_fbase == base
}
