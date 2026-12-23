use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
use windows_registry::CURRENT_USER;

const CLASSES: &str = r"Software\Classes";
const TYPE: &str = "Orden.Markdown";
#[allow(unsafe_code)]
pub fn forget() {
    if gone_from(CLASSES) {
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    }
}
fn gone_from(classes: &str) -> bool {
    let extension = format!(r"{classes}\.md");
    let entry = format!(r"{extension}\ShellNew");
    if CURRENT_USER.open(&entry).is_err() {
        return false;
    }
    let _ = CURRENT_USER.remove_tree(&entry);
    if let Ok(key) = CURRENT_USER.options().read().write().open(&extension) {
        if key.get_string("").is_ok_and(|one| one == TYPE) {
            let _ = key.remove_value("");
        }
    }
    let _ = CURRENT_USER.remove_tree(format!(r"{classes}\{TYPE}"));
    true
}
#[cfg(test)]
mod tests {
    use super::{gone_from, CURRENT_USER};

    #[test]
    fn an_entry_an_older_build_put_in_explorers_new_menu_goes() {
        let classes = format!(r"Software\Orden test {}", std::process::id());
        let entry = format!(r"{classes}\.md\ShellNew");
        CURRENT_USER
            .create(&entry)
            .and_then(|key| key.set_string("NullFile", ""))
            .expect("an entry left by an older build");
        assert!(gone_from(&classes));
        assert!(CURRENT_USER.open(&entry).is_err());
        assert!(!gone_from(&classes));
        CURRENT_USER.remove_tree(&classes).expect("the test's own keys, gone");
    }
}
