use tauri::Manager as _;
use windows::core::HSTRING;
use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

fn kept(key: &HSTRING, name: &str, value: &str) {
    let wide: Vec<u16> = value.encode_utf16().chain([0]).collect();
    let bytes = u32::try_from(wide.len() * 2).unwrap_or(u32::MAX);
    let _ = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            key,
            &HSTRING::from(name),
            REG_SZ.0,
            Some(wide.as_ptr().cast()),
            bytes,
        )
    };
}
pub(crate) fn named(app: &tauri::AppHandle) {
    let key =
        HSTRING::from(format!(r"Software\Classes\AppUserModelId\{}", app.config().identifier));
    kept(&key, "DisplayName", &app.package_info().name);
    let icon = std::env::current_exe()
        .ok()
        .and_then(|exe| Some(exe.parent()?.join("app").join("icon.png")))
        .filter(|icon| icon.is_file());
    if let Some(icon) = icon {
        kept(&key, "IconUri", &icon.to_string_lossy());
    }
}
