#[cfg(windows)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Found {
    Nothing,
    Handed,
    Silent,
}
#[cfg(windows)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Asked {
    End,
    Leave,
    Answered,
    Gone,
}
use orden_base::one_app::Answer;

static ENDED: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
#[cfg(windows)]
pub fn handed_over(identifier: &str) -> Answer {
    let names = Names::of(identifier);
    let launch = arguments();
    match handed(&names, &launch, ANSWER) {
        Found::Nothing => Answer::Unheard,
        Found::Handed => Answer::Taken,
        Found::Silent => match asked(&names, &launch) {
            Asked::Answered | Asked::Leave => Answer::Taken,
            Asked::Gone => Answer::Unheard,
            Asked::End => match names.owner() {
                None => Answer::Unheard,
                Some(pid) if ended(pid) => {
                    let _ = ENDED.set(pid);
                    Answer::Unheard
                }
                Some(_) => Answer::Unasked,
            },
        },
    }
}
#[cfg(target_os = "linux")]
pub fn handed_over(identifier: &str) -> Answer {
    let mut launch: Vec<String> =
        std::env::args_os().map(|arg| arg.to_string_lossy().into_owned()).collect();
    if let Some(token) = orden_base::linux::launched_with() {
        launch.push(format!("{}{token}", crate::launch::TOKEN_FLAG));
    }
    let bus = zbus::blocking::connection::Builder::session()
        .and_then(|bus| bus.method_timeout(ANSWER).build());
    let Ok(bus) = bus else {
        return Answer::Unasked;
    };
    if on_the_bus(&bus, identifier, &launch).unwrap_or(false) {
        Answer::Taken
    } else {
        Answer::Unheard
    }
}
#[cfg(target_os = "linux")]
fn on_the_bus(
    bus: &zbus::blocking::Connection,
    identifier: &str,
    launch: &[String],
) -> zbus::Result<bool> {
    let name = format!("{identifier}.SingleInstance");
    let path = format!("/{}", name.replace('.', "/").replace('-', "_"));
    let taken: bool = bus
        .call_method(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            Some("org.freedesktop.DBus"),
            "NameHasOwner",
            &(name.as_str(),),
        )?
        .body()
        .deserialize()?;
    if !taken {
        return Ok(false);
    }
    let cwd = std::env::current_dir().unwrap_or_default().to_string_lossy().into_owned();
    bus.call_method(
        Some(name.as_str()),
        path.as_str(),
        Some("org.SingleInstance.DBus"),
        "ExecuteCallback",
        &(launch, cwd.as_str()),
    )?;
    Ok(true)
}
#[cfg(target_os = "macos")]
pub fn handed_over(identifier: &str) -> Answer {
    if on_the_socket(identifier).is_ok() {
        Answer::Taken
    } else {
        Answer::Unheard
    }
}
#[cfg(target_os = "macos")]
fn on_the_socket(identifier: &str) -> std::io::Result<()> {
    use std::io::{Read as _, Write as _};
    let name = identifier.replace(['.', '-'], "_");
    let mut there = std::os::unix::net::UnixStream::connect(format!("/tmp/{name}_si.sock"))?;
    there.set_read_timeout(Some(ANSWER))?;
    let args: Vec<_> = std::env::args_os().map(|arg| arg.to_string_lossy().into_owned()).collect();
    let cwd = std::env::current_dir().unwrap_or_default();
    write!(there, "{}\0\0{}", cwd.display(), args.join("\0"))?;
    there.shutdown(std::net::Shutdown::Write)?;
    there.read_to_end(&mut Vec::new()).map(|_| ())
}
pub fn said(app: &tauri::AppHandle) {
    if let Some(pid) = ENDED.get() {
        orden_base::logs::say(
            app,
            "warn",
            &format!(
                "stall: a launch ended the Orden before it, which was not responding (pid {pid})"
            ),
        );
    }
}
const ANSWER: std::time::Duration = std::time::Duration::from_secs(2);
#[cfg(windows)]
const MARK: usize = 1543;
#[cfg(windows)]
struct Names {
    class: Vec<u16>,
    window: Vec<u16>,
}
#[cfg(windows)]
impl Names {
    fn of(identifier: &str) -> Self {
        let wide = |text: String| text.encode_utf16().chain(std::iter::once(0)).collect();
        Self { class: wide(format!("{identifier}-sic")), window: wide(format!("{identifier}-siw")) }
    }
    #[allow(unsafe_code, reason = "a window is found through FindWindowW")]
    fn find(&self) -> Option<windows::Win32::Foundation::HWND> {
        use windows::core::PCWSTR;
        use windows::Win32::UI::WindowsAndMessaging::FindWindowW;
        unsafe { FindWindowW(PCWSTR(self.class.as_ptr()), PCWSTR(self.window.as_ptr())) }
            .ok()
            .filter(|window| !window.is_invalid())
    }
    #[allow(unsafe_code, reason = "a window's process is asked through GetWindowThreadProcessId")]
    fn owner(&self) -> Option<u32> {
        use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
        let window = self.find()?;
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(window, Some(&raw mut pid)) };
        (pid != 0 && pid != std::process::id()).then_some(pid)
    }
}
#[cfg(windows)]
fn arguments() -> Vec<u8> {
    let folder = std::env::current_dir().unwrap_or_default().into_os_string();
    let said = std::iter::once(folder).chain(std::env::args_os());
    said.map(|one| one.to_string_lossy().into_owned()).collect::<Vec<_>>().join("\0").into_bytes()
}
#[cfg(windows)]
#[allow(unsafe_code, reason = "the hand-over is a WM_COPYDATA message, which only Win32 sends")]
fn handed(names: &Names, launch: &[u8], within: std::time::Duration) -> Found {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::DataExchange::COPYDATASTRUCT;
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageTimeoutW, SMTO_ABORTIFHUNG, WM_COPYDATA,
    };

    let Some(window) = names.find() else {
        return Found::Nothing;
    };
    let data = COPYDATASTRUCT {
        dwData: MARK,
        cbData: u32::try_from(launch.len()).unwrap_or(u32::MAX),
        lpData: launch.as_ptr().cast_mut().cast(),
    };
    let mut result = 0usize;
    let sent = unsafe {
        SendMessageTimeoutW(
            window,
            WM_COPYDATA,
            WPARAM(0),
            LPARAM(std::ptr::from_ref(&data) as isize),
            SMTO_ABORTIFHUNG,
            u32::try_from(within.as_millis()).unwrap_or(u32::MAX),
            Some(&raw mut result),
        )
    };
    if sent.0 != 0 {
        Found::Handed
    } else if names.find().is_none() {
        Found::Nothing
    } else {
        Found::Silent
    }
}
#[cfg(windows)]
#[allow(unsafe_code, reason = "the question is a Win32 message box")]
fn asked(names: &Names, launch: &[u8]) -> Asked {
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Arc;
    use windows::core::w;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, PostThreadMessageW, IDCANCEL, IDOK, MB_ICONWARNING, MB_OKCANCEL,
        MB_SETFOREGROUND, WM_QUIT,
    };

    let asking = Arc::new(AtomicU32::new(unsafe { GetCurrentThreadId() }));
    let answered = Arc::new(AtomicBool::new(false));
    let done = Arc::new(AtomicBool::new(false));
    let trying = {
        let (asking, answered, done) = (asking.clone(), answered.clone(), done.clone());
        let launch = launch.to_vec();
        let names = Names { class: names.class.clone(), window: names.window.clone() };
        std::thread::spawn(move || {
            while !done.load(Ordering::SeqCst) {
                let found = handed(&names, &launch, std::time::Duration::from_millis(500));
                if found != Found::Silent {
                    answered.store(true, Ordering::SeqCst);
                    let _ = unsafe {
                        PostThreadMessageW(
                            asking.load(Ordering::SeqCst),
                            WM_QUIT,
                            WPARAM(0),
                            LPARAM(0),
                        )
                    };
                    return found;
                }
                std::thread::sleep(std::time::Duration::from_millis(500));
            }
            Found::Silent
        })
    };
    let chosen = if orden_placement::placement::asked_away() {
        match std::env::var("ORDEN_PROBE_NOT_RESPONDING").as_deref() {
            Ok("end") => IDOK,
            Ok("wait") => {
                let until = std::time::Instant::now() + std::time::Duration::from_secs(20);
                while !answered.load(Ordering::SeqCst) && std::time::Instant::now() < until {
                    std::thread::sleep(std::time::Duration::from_millis(50));
                }
                IDCANCEL
            }
            _ => IDCANCEL,
        }
    } else {
        unsafe {
            MessageBoxW(
                None,
                w!("Orden is not responding.\n\nEnd it and open Orden again?"),
                w!("Orden"),
                MB_OKCANCEL | MB_ICONWARNING | MB_SETFOREGROUND,
            )
        }
    };
    done.store(true, Ordering::SeqCst);
    match trying.join() {
        Ok(Found::Handed) => Asked::Answered,
        Ok(Found::Nothing) => Asked::Gone,
        _ if chosen == IDOK => Asked::End,
        _ => Asked::Leave,
    }
}
#[cfg(windows)]
#[allow(unsafe_code, reason = "a process is ended through TerminateProcess")]
fn ended(pid: u32) -> bool {
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    };

    const GOING: u32 = 10_000;
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) else {
            return false;
        };
        let _ = TerminateProcess(process, 1);
        let gone = WaitForSingleObject(process, GOING) == WAIT_OBJECT_0;
        let _ = CloseHandle(process);
        gone
    }
}
#[cfg(all(test, windows))]
mod tests {
    use super::{arguments, handed, Found, Names};
    use std::time::Duration;

    #[test]
    fn nothing_running_is_nothing_to_hand_to() {
        let names = Names::of("so.orden.Orden.test.nobody-runs-this");
        assert_eq!(handed(&names, &arguments(), Duration::from_millis(50)), Found::Nothing);
        assert_eq!(names.owner(), None);
    }
}
