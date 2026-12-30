use tauri::{AppHandle, Manager};

pub const MAIN: &str = "main";
pub const PRINT: &str = "print-";
pub fn document_windows(app: &AppHandle) -> Vec<tauri::Window> {
    app.windows().into_values().filter(|window| is_document_window(window.label())).collect()
}
pub fn host(app: &AppHandle) -> Option<tauri::Window> {
    app.get_window(MAIN).or_else(|| document_windows(app).into_iter().next())
}
#[cfg(windows)]
pub fn in_front(window: &tauri::Window) -> bool {
    window.hwnd().is_ok_and(|ours| page_in_front(ours.0 as usize as u64))
}
#[cfg(windows)]
#[allow(unsafe_code, reason = "the window in front is read through Win32")]
pub fn page_in_front(page: u64) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GetForegroundWindow, GA_ROOT};
    let front = unsafe { GetForegroundWindow() };
    let of = |page: usize| unsafe { GetAncestor(HWND(page as *mut _), GA_ROOT) };
    !front.0.is_null() && usize::try_from(page).is_ok_and(|page| of(page) == front)
}
#[cfg(not(windows))]
#[expect(clippy::disallowed_methods, reason = "a page's keyboard is its window's here")]
pub fn in_front(window: &tauri::Window) -> bool {
    window.is_focused().unwrap_or(false)
}
pub fn is_document_window(label: &str) -> bool {
    label == MAIN
        || label
            .strip_prefix("orden-")
            .is_some_and(|number| !number.is_empty() && number.bytes().all(|b| b.is_ascii_digit()))
}
pub fn kept_for_the_documents(label: &str) -> bool {
    !is_document_window(label) && !label.starts_with(PRINT)
}
#[cfg(test)]
mod tests {
    use super::{is_document_window, kept_for_the_documents};

    #[test]
    fn a_document_window_is_main_or_a_numbered_one() {
        assert!(is_document_window("main"));
        assert!(is_document_window("orden-2"));
        assert!(is_document_window("orden-12"));
        assert!(!is_document_window("orden-quick-add"));
        assert!(!is_document_window("orden-"));
        assert!(!is_document_window("orden-2a"));
        assert!(!is_document_window("web-1"));
    }
    #[test]
    fn a_helper_window_lives_for_the_documents_and_a_print_for_its_job() {
        assert!(kept_for_the_documents("orden-quick-add"));
        assert!(kept_for_the_documents("anything-else"));
        assert!(!kept_for_the_documents("main"));
        assert!(!kept_for_the_documents("orden-3"));
        assert!(!kept_for_the_documents("print-12-1700000000-0"));
    }
}
