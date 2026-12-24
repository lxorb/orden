use std::path::Path;

use tauri::utils::config::BundleType;

const PACKAGES: [&str; 2] = ["nib", "orden"];
const CASKROOMS: [&str; 2] = ["/opt/homebrew/Caskroom", "/usr/local/Caskroom"];
struct Install<'a> {
    os: &'a str,
    exe: &'a str,
    bundle: Option<BundleType>,
    env: &'a dyn Fn(&str) -> Option<String>,
    exists: &'a dyn Fn(&str) -> bool,
}
fn folded(path: &str) -> String {
    let path = path.strip_prefix(r"\\?\").unwrap_or(path);
    path.replace('\\', "/").to_lowercase()
}
fn under(path: &str, root: &str) -> bool {
    path.strip_prefix(root.trim_end_matches('/')).is_some_and(|rest| rest.starts_with('/'))
}
fn kept_by(at: &Install) -> Option<&'static str> {
    match at.os {
        "linux" => linux(at),
        "windows" => windows(at),
        "macos" => mac(at),
        _ => None,
    }
}
fn linux(at: &Install) -> Option<&'static str> {
    if (at.exists)("/.flatpak-info") {
        return Some("flatpak");
    }
    if (at.env)("SNAP").is_some_and(|snap| under(at.exe, &snap)) {
        return Some("snap");
    }
    if under(at.exe, "/nix/store") {
        return Some("nix");
    }
    match at.bundle {
        Some(BundleType::Deb) if (at.exists)("/var/lib/pacman") => Some("aur"),
        Some(BundleType::Deb) => Some("apt"),
        Some(BundleType::Rpm) => Some("dnf"),
        _ => None,
    }
}
fn windows(at: &Install) -> Option<&'static str> {
    let exe = folded(at.exe);
    let scoop = ["SCOOP", "SCOOP_GLOBAL"]
        .iter()
        .filter_map(|name| (at.env)(name))
        .any(|root| under(&exe, &format!("{}/apps", folded(&root).trim_end_matches('/'))));
    if scoop || exe.contains("/scoop/apps/") {
        return Some("scoop");
    }
    if at.bundle == Some(BundleType::Msi) {
        let root = (at.env)("ChocolateyInstall")
            .or_else(|| (at.env)("ProgramData").map(|data| format!(r"{data}\chocolatey")))?;
        let root = root.trim_end_matches('\\');
        if PACKAGES.iter().any(|id| (at.exists)(&format!(r"{root}\lib\{id}"))) {
            return Some("choco");
        }
    }
    None
}
fn mac(at: &Install) -> Option<&'static str> {
    CASKROOMS
        .iter()
        .any(|room| PACKAGES.iter().any(|cask| (at.exists)(&format!("{room}/{cask}"))))
        .then_some("brew")
}
#[tauri::command(async)]
pub fn install_manager() -> Option<&'static str> {
    let exe = std::env::current_exe().ok()?;
    let env = |name: &str| std::env::var(name).ok().filter(|value| !value.is_empty());
    let exists = |path: &str| Path::new(path).exists();
    kept_by(&Install {
        os: std::env::consts::OS,
        exe: &exe.to_string_lossy(),
        bundle: tauri::utils::platform::bundle_type(),
        env: &env,
        exists: &exists,
    })
}
#[cfg(test)]
mod tests {
    use super::BundleType::{App, AppImage, Deb, Msi, Nsis, Rpm};
    use super::{install_manager, kept_by, BundleType, Install};

    fn on(
        (os, exe): (&str, &str),
        bundle: Option<BundleType>,
        var: &str,
        path: &str,
    ) -> Option<&'static str> {
        let env = |name: &str| Some(var.strip_prefix(name)?.strip_prefix('=')?.to_owned());
        let exists = |asked: &str| asked == path;
        kept_by(&Install { os, exe, bundle, env: &env, exists: &exists })
    }
    #[test]
    fn a_linux_install_is_kept_by_its_sandbox_its_store_or_its_package() {
        let usr = ("linux", "/usr/bin/orden");
        assert_eq!(on(usr, Some(Deb), "", ""), Some("apt"));
        assert_eq!(on(usr, Some(Deb), "", "/var/lib/pacman"), Some("aur"));
        assert_eq!(on(usr, Some(Rpm), "", ""), Some("dnf"));
        assert_eq!(on(usr, None, "", ""), None);
        assert_eq!(on(("linux", "/app/bin/orden"), None, "", "/.flatpak-info"), Some("flatpak"));
        let snap = ("linux", "/snap/orden/12/usr/bin/orden");
        assert_eq!(on(snap, Some(Deb), "SNAP=/snap/orden/12", ""), Some("snap"));
        let mounted = ("linux", "/tmp/.mount_x/usr/bin/orden");
        assert_eq!(on(mounted, Some(AppImage), "SNAP=/snap/code/200", ""), None);
        assert_eq!(on(mounted, Some(AppImage), "APPIMAGE=/a/Orden.AppImage", ""), None);
        let nix = ("linux", "/nix/store/abc-orden-0.15.0-extracted/usr/bin/orden");
        assert_eq!(on(nix, Some(AppImage), "APPIMAGE=/nix/store/a", ""), Some("nix"));
        assert_eq!(on(("linux", "/nix/storefront/orden"), None, "", ""), None);
    }
    #[test]
    fn a_windows_install_is_scoops_by_its_folder_and_chocolateys_by_its_record() {
        let scoop = ("windows", r"C:\Users\A\scoop\apps\orden\current\orden.exe");
        assert_eq!(on(scoop, Some(Nsis), "", ""), Some("scoop"));
        let moved = ("windows", r"\\?\D:\Tools\Apps\orden\0.15.0\orden.exe");
        assert_eq!(on(moved, Some(Nsis), r"SCOOP=D:\Tools\", ""), Some("scoop"));
        let own = ("windows", r"C:\Program Files\Orden\orden.exe");
        let choco = r"ChocolateyInstall=C:\choco";
        assert_eq!(on(own, Some(Msi), choco, r"C:\choco\lib\nib"), Some("choco"));
        let record = r"C:\Data\chocolatey\lib\orden";
        assert_eq!(on(own, Some(Msi), r"ProgramData=C:\Data", record), Some("choco"));
        assert_eq!(on(own, Some(Msi), choco, ""), None);
        assert_eq!(on(own, Some(Nsis), choco, r"C:\choco\lib\nib"), None);
        assert_eq!(on(own, Some(Nsis), "", ""), None);
    }
    #[test]
    fn a_mac_install_is_homebrews_by_its_caskroom() {
        let own = ("macos", "/Applications/Orden.app/Contents/MacOS/orden");
        assert_eq!(on(own, Some(App), "", "/opt/homebrew/Caskroom/orden"), Some("brew"));
        assert_eq!(on(own, Some(App), "", "/usr/local/Caskroom/nib"), Some("brew"));
        assert_eq!(on(own, Some(App), "", ""), None);
    }
    #[test]
    fn a_test_build_was_installed_by_no_package_manager() {
        assert_eq!(install_manager(), None);
    }
}
