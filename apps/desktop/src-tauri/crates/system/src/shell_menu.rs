use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};
use windows_registry::CURRENT_USER;

const KEY: &str = r"Software\Classes\.md\ShellNew";
const EXTENSION: &str = r"Software\Classes\.md";
const TYPE: &str = "Orden.Markdown";
#[allow(unsafe_code)]
pub fn forget() {
    if CURRENT_USER.open(KEY).is_err() {
        return;
    }
    let _ = CURRENT_USER.remove_tree(KEY);
    if let Ok(key) = CURRENT_USER.options().read().write().open(EXTENSION) {
        if key.get_string("").is_ok_and(|one| one == TYPE) {
            let _ = key.remove_value("");
        }
    }
    let _ = CURRENT_USER.remove_tree(format!(r"Software\Classes\{TYPE}"));
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}
#[cfg(test)]
mod tests {
    use super::{forget, CURRENT_USER, KEY};

    #[test]
    fn an_entry_an_older_build_put_in_explorers_new_menu_goes() {
        if std::env::var_os("CI").is_none() {
            return;
        }
        CURRENT_USER
            .create(KEY)
            .and_then(|key| key.set_string("NullFile", ""))
            .expect("an entry left by an older build");
        assert!(CURRENT_USER.open(KEY).is_ok());
        forget();
        assert!(CURRENT_USER.open(KEY).is_err());
        forget();
        assert!(CURRENT_USER.open(KEY).is_err());
    }
}
