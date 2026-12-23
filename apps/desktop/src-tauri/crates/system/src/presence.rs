use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    pub idle_ms: u64,
    pub front: bool,
}
#[tauri::command(async)]
pub fn input_idle() -> Option<Input> {
    platform::system_input()
}
#[tauri::command]
pub async fn window_in_front(window: tauri::Window) -> bool {
    orden_base::lane::off_the_runtime(move || orden_base::labels::in_front(&window)).await
}
#[tauri::command]
pub async fn device_name() -> Option<String> {
    orden_base::lane::off_the_runtime(|| -> Option<String> {
        platform::computer_name().and_then(|name| shown(&name, LONGEST))
    })
    .await
}
const LONGEST: usize = 60;
pub(crate) fn shown(name: &str, most: usize) -> Option<String> {
    let one_line: String = name
        .chars()
        .map(|character| if character.is_control() { ' ' } else { character })
        .collect();
    let trimmed = one_line.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(most).collect::<String>().trim_end().to_owned())
}
#[cfg(windows)]
pub(crate) use platform::front;
#[cfg(windows)]
#[allow(unsafe_code)]
mod platform {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    use super::Input;

    pub fn front() -> (HWND, u32) {
        let mut process = 0u32;
        let window = unsafe { GetForegroundWindow() };
        unsafe { GetWindowThreadProcessId(window, Some(&raw mut process)) };
        (window, process)
    }
    pub fn system_input() -> Option<Input> {
        let size = u32::try_from(std::mem::size_of::<LASTINPUTINFO>()).ok()?;
        let mut last = LASTINPUTINFO { cbSize: size, dwTime: 0 };
        unsafe { GetLastInputInfo(&raw mut last) }.ok().ok()?;
        let idle = unsafe { GetTickCount() }.wrapping_sub(last.dwTime);
        Some(Input { idle_ms: u64::from(idle), front: front().1 == std::process::id() })
    }
    pub fn computer_name() -> Option<String> {
        None
    }
}
#[cfg(target_os = "macos")]
mod platform {
    use objc2_app_kit::NSRunningApplication;

    use super::Input;

    const COMBINED: i32 = 0;
    const ANY_INPUT: u32 = !0;
    #[allow(unsafe_code)]
    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
    }
    pub fn system_input() -> Option<Input> {
        #[allow(unsafe_code)]
        let seconds = unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED, ANY_INPUT) };
        if !seconds.is_finite() || seconds < 0.0 {
            return None;
        }
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        let idle_ms = (seconds * 1000.0) as u64;
        Some(Input { idle_ms, front: NSRunningApplication::currentApplication().isActive() })
    }
    pub fn computer_name() -> Option<String> {
        orden_base::printed::words("scutil", &["--get", "ComputerName"])
    }
}
#[cfg(target_os = "linux")]
mod platform {
    pub use crate::front_x::input as system_input;

    pub fn computer_name() -> Option<String> {
        None
    }
}
#[cfg(test)]
mod tests {
    use super::shown;

    #[test]
    fn a_name_is_one_readable_line() {
        assert_eq!(shown("  Emil's laptop\n", 60).as_deref(), Some("Emil's laptop"));
        assert_eq!(shown("a\tb", 60).as_deref(), Some("a b"));
        assert_eq!(shown("   ", 60), None);
        assert_eq!(shown(&"x".repeat(200), 60).map(|one| one.len()), Some(60));
    }
    #[test]
    fn the_system_is_asked_without_trouble() {
        let _ = super::input_idle();
    }
}
