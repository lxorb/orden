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
        std::thread::spawn(move || {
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
#[allow(unsafe_code)]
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
        let _ =
            unsafe { SetHandleInformation(HANDLE(raw), HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0)) };
    }
}
