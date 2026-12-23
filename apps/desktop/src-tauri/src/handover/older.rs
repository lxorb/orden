#![allow(
    unsafe_code,
    reason = "an older Orden is told through what only the C library and Win32 offer"
)]
use orden_base::one_app::Start;

#[derive(PartialEq, Eq, PartialOrd, Ord)]
pub enum Told {
    Nobody,
    Heard,
    Unanswered,
}

#[cfg(target_os = "linux")]
pub fn told(identifier: &str, start: &Start) -> Told {
    let name = format!("{identifier}.SingleInstance");
    let path = format!("/{}", name.replace('.', "/").replace('-', "_"));
    let said = zbus::blocking::connection::Builder::session()
        .and_then(|bus| bus.method_timeout(ANSWERS_WITHIN).build())
        .and_then(|bus| {
            bus.call_method(
                Some(name.as_str()),
                path.as_str(),
                Some("org.SingleInstance.DBus"),
                "ExecuteCallback",
                &(&start.argv, start.cwd.as_str()),
            )
        });
    match said {
        Ok(_) => Told::Heard,
        Err(zbus::Error::InputOutput(why)) if why.kind() == std::io::ErrorKind::TimedOut => {
            Told::Unanswered
        }
        Err(_) => Told::Nobody,
    }
}
#[cfg(target_os = "macos")]
pub fn told(identifier: &str, start: &Start) -> Told {
    use std::io::{Read as _, Write as _};
    use std::os::fd::AsRawFd as _;
    let there = format!("/tmp/{}_si.sock", identifier.replace(['.', '-'], "_"));
    let Ok(mut there) = std::os::unix::net::UnixStream::connect(there) else { return Told::Nobody };
    let (mut user, mut group) = (0, 0);
    let known = unsafe { libc::getpeereid(there.as_raw_fd(), &raw mut user, &raw mut group) } == 0;
    if !known || user != unsafe { libc::geteuid() } {
        return Told::Nobody;
    }
    write!(there, "{}\0\0{}", start.cwd, start.argv.join("\0"))
        .and_then(|()| there.shutdown(std::net::Shutdown::Write))
        .and_then(|()| there.set_read_timeout(Some(ANSWERS_WITHIN)))
        .and_then(|()| there.read(&mut [0]))
        .map_or(Told::Unanswered, |_| Told::Heard)
}
#[cfg(windows)]
pub fn told(identifier: &str, start: &Start) -> Told {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::DataExchange::COPYDATASTRUCT;
    use windows::Win32::UI::WindowsAndMessaging::{
        FindWindowW, SendMessageTimeoutW, SMTO_ABORTIFHUNG, WM_COPYDATA,
    };

    const CWD_AND_ARGUMENTS: usize = 1543;
    let wide = |end: &str| -> Vec<u16> { format!("{identifier}{end}\0").encode_utf16().collect() };
    let (class, name) = (wide("-sic"), wide("-siw"));
    let said = format!("{}\0{}", start.cwd, start.argv.join("\0"));
    let data = COPYDATASTRUCT {
        dwData: CWD_AND_ARGUMENTS,
        cbData: u32::try_from(said.len()).unwrap_or(0),
        lpData: said.as_ptr().cast_mut().cast(),
    };
    let window = unsafe { FindWindowW(PCWSTR(class.as_ptr()), PCWSTR(name.as_ptr())) };
    let Ok(window) = window else { return Told::Nobody };
    let answered = unsafe {
        SendMessageTimeoutW(
            window,
            WM_COPYDATA,
            WPARAM(0),
            LPARAM(std::ptr::from_ref(&data) as isize),
            SMTO_ABORTIFHUNG,
            u32::try_from(ANSWERS_WITHIN.as_millis()).unwrap_or(u32::MAX),
            None,
        )
    };
    if answered.0 == 0 {
        Told::Unanswered
    } else {
        Told::Heard
    }
}
const ANSWERS_WITHIN: std::time::Duration = std::time::Duration::from_secs(2);
