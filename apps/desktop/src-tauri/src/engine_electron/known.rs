use std::path::{Path, PathBuf};

use objc2::rc::Retained;
use objc2_foundation::NSBundle;

#[link(name = "CoreServices", kind = "framework")]
unsafe extern "C" {
    fn LSRegisterURL(url: *const std::ffi::c_void, update: u8) -> i32;
}
pub(crate) fn made_known() {
    let main = NSBundle::mainBundle();
    if main.bundleIdentifier().is_none() {
        return;
    }
    let url = main.bundleURL();
    let said = unsafe { LSRegisterURL(Retained::as_ptr(&url).cast(), 0) };
    if said != 0 {
        eprintln!("notifications: Launch Services did not take the core's bundle: {said}");
    }
}
pub(crate) fn shell_around(exe: &Path) -> Option<PathBuf> {
    let helper = exe.parent()?.parent()?.parent()?;
    let frameworks = helper.parent()?;
    let shell = frameworks.parent()?.parent()?;
    let app = |path: &Path| path.extension().is_some_and(|extension| extension == "app");
    (frameworks.file_name()? == "Frameworks" && app(helper) && app(shell))
        .then(|| shell.to_path_buf())
}
pub(crate) fn hand_to_the_shell() {
    let Some(shell) = std::env::current_exe().ok().and_then(|exe| shell_around(&exe)) else {
        return;
    };
    let opened = orden_base::outside::command("/usr/bin/open").arg(&shell).status();
    std::process::exit(if opened.is_ok_and(|status| status.success()) { 0 } else { 2 });
}
