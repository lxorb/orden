use std::io;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::Duration;

use crate::Held as _;

const LOOK: Duration = Duration::from_millis(15);
pub struct Family {
    pid: u32,
    #[cfg(windows)]
    job: Option<std::os::windows::io::OwnedHandle>,
}
pub fn spawn(command: &mut Command) -> io::Result<(Child, Family)> {
    #[cfg(windows)]
    keep_the_pipes();
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt as _;
        command.process_group(0);
    }
    let child = command.spawn()?;
    let family = Family {
        pid: child.id(),
        #[cfg(windows)]
        job: job_for(&child),
    };
    Ok((child, family))
}
pub fn reaped(child: &Mutex<Option<Child>>) -> Option<i32> {
    loop {
        {
            let mut held = child.held();
            match held.as_mut()?.try_wait() {
                Ok(None) => {}
                ended => {
                    *held = None;
                    return ended.ok().flatten().and_then(|status| status.code());
                }
            }
        }
        std::thread::sleep(LOOK);
    }
}
impl Family {
    #[cfg(unix)]
    #[allow(unsafe_code)]
    pub fn end(&self) {
        if let Some(group) = libc::pid_t::try_from(self.pid).ok().filter(|group| *group > 0) {
            let _ = unsafe { libc::killpg(group, libc::SIGKILL) };
        }
    }
    #[cfg(windows)]
    #[allow(unsafe_code)]
    pub fn end(&self) {
        use std::os::windows::io::AsRawHandle as _;
        use std::process::Stdio;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::JobObjects::TerminateJobObject;

        if let Some(job) = &self.job {
            let _ = unsafe { TerminateJobObject(HANDLE(job.as_raw_handle()), 1) };
            return;
        }
        let pid = self.pid.to_string();
        crate::lane::aside(move || {
            let _ = crate::outside::command("taskkill")
                .args(["/T", "/F", "/PID", &pid])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        });
    }
}
#[cfg(windows)]
#[allow(unsafe_code)]
fn job_for(child: &Child) -> Option<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{AsRawHandle as _, FromRawHandle as _, OwnedHandle};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    let size = u32::try_from(std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>()).ok()?;
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    unsafe {
        let job = CreateJobObjectW(None, PCWSTR::null()).ok()?;
        let owned = OwnedHandle::from_raw_handle(job.0);
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            std::ptr::from_ref(&limits).cast(),
            size,
        )
        .ok()?;
        AssignProcessToJobObject(job, HANDLE(child.as_raw_handle())).ok()?;
        Some(owned)
    }
}
#[cfg(windows)]
pub use streams::keep_the_pipes;
#[cfg(desktop)]
#[allow(unsafe_code)]
pub(crate) mod streams {
    #[cfg(windows)]
    pub fn keep_the_pipes() {
        use std::os::windows::io::AsRawHandle as _;
        use windows::Win32::Foundation::{
            SetHandleInformation, HANDLE, HANDLE_FLAGS, HANDLE_FLAG_INHERIT,
        };

        let handles = [
            std::io::stdin().as_raw_handle(),
            std::io::stdout().as_raw_handle(),
            std::io::stderr().as_raw_handle(),
        ];
        for raw in handles.into_iter().filter(|one| !one.is_null()) {
            let _ = unsafe {
                SetHandleInformation(HANDLE(raw), HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0))
            };
        }
    }
    #[cfg(any(target_os = "linux", all(test, unix)))]
    pub fn alone(command: &mut std::process::Command, mark: fn()) {
        use std::os::unix::process::CommandExt as _;
        unsafe {
            command.pre_exec(move || {
                mark();
                Ok(())
            });
        }
    }
    #[cfg(target_os = "linux")]
    pub fn all_at_once() {
        if unsafe { libc::syscall(libc::SYS_close_range, 3, u32::MAX, libc::CLOSE_RANGE_CLOEXEC) }
            == 0
        {
            return;
        }
        one_by_one();
    }
    #[cfg(unix)]
    pub fn one_by_one() {
        for one in 3..unsafe { libc::getdtablesize() } {
            unsafe { libc::fcntl(one, libc::F_SETFD, libc::FD_CLOEXEC) };
        }
    }
    #[cfg(all(test, target_os = "macos"))]
    pub fn copies() -> usize {
        use std::cell::Cell;
        thread_local!(static COPIES: Cell<usize> = const { Cell::new(0) });
        static COUNTED: std::sync::Once = std::sync::Once::new();
        unsafe extern "C" fn copied() {
            COPIES.with(|copies| copies.set(copies.get() + 1));
        }
        COUNTED.call_once(|| {
            assert_eq!(unsafe { libc::pthread_atfork(Some(copied), None, None) }, 0);
        });
        COPIES.with(Cell::get)
    }
    #[cfg(all(test, unix))]
    pub fn inherited(of: &impl std::os::fd::AsRawFd) -> std::os::fd::OwnedFd {
        use std::os::fd::FromRawFd as _;
        let made = unsafe { libc::fcntl(of.as_raw_fd(), libc::F_DUPFD, 100) };
        assert!(made >= 100, "a file that a program would inherit");
        unsafe { std::os::fd::OwnedFd::from_raw_fd(made) }
    }
}
