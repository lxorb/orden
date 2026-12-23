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
    use super::{kept_by, BundleType, Install};

    fn on(
        os: &str,
        exe: &str,
        bundle: Option<BundleType>,
        vars: &[(&str, &str)],
        paths: &[&str],
    ) -> Option<&'static str> {
        let env = |name: &str| {
            vars.iter().find(|(key, _)| *key == name).map(|(_, value)| (*value).to_owned())
        };
        let exists = |path: &str| paths.contains(&path);
        kept_by(&Install { os, exe, bundle, env: &env, exists: &exists })
    }
    const DEB_EXE: &str = "/usr/bin/orden";
    #[test]
    fn an_appimage_updates_itself() {
        let exe = "/tmp/.mount_OrdenX/usr/bin/orden";
        let vars = [("APPIMAGE", "/home/a/Orden.AppImage")];
        assert_eq!(on("linux", exe, Some(BundleType::AppImage), &vars, &[]), None);
    }
    #[test]
    fn a_deb_is_apts_and_on_arch_the_aurs() {
        assert_eq!(on("linux", DEB_EXE, Some(BundleType::Deb), &[], &[]), Some("apt"));
        assert_eq!(
            on("linux", DEB_EXE, Some(BundleType::Deb), &[], &["/var/lib/pacman"]),
            Some("aur")
        );
    }
    #[test]
    fn an_rpm_is_dnfs() {
        assert_eq!(on("linux", DEB_EXE, Some(BundleType::Rpm), &[], &[]), Some("dnf"));
    }
    #[test]
    fn a_flatpak_is_known_by_its_sandbox_whatever_the_bundle() {
        assert_eq!(on("linux", "/app/bin/orden", None, &[], &["/.flatpak-info"]), Some("flatpak"));
    }
    #[test]
    fn a_snap_is_known_by_its_own_folder() {
        let vars = [("SNAP", "/snap/orden/12")];
        assert_eq!(
            on("linux", "/snap/orden/12/usr/bin/orden", Some(BundleType::Deb), &vars, &[]),
            Some("snap")
        );
        let vars = [("SNAP", "/snap/code/200")];
        assert_eq!(
            on("linux", "/tmp/.mount_x/usr/bin/orden", Some(BundleType::AppImage), &vars, &[]),
            None
        );
    }
    #[test]
    fn the_nix_store_is_nixs_even_for_the_appimage_it_wraps() {
        let exe = "/nix/store/abc-orden-0.15.0-extracted/usr/bin/orden";
        let vars = [("APPIMAGE", "/nix/store/abc-orden.AppImage")];
        assert_eq!(on("linux", exe, Some(BundleType::AppImage), &vars, &[]), Some("nix"));
        assert_eq!(on("linux", "/nix/storefront/orden", None, &[], &[]), None);
    }
    #[test]
    fn a_build_of_nobodys_updates_itself() {
        assert_eq!(on("linux", "/home/a/orden/target/debug/orden", None, &[], &[]), None);
    }
    #[test]
    fn scoop_is_known_by_where_it_unpacks() {
        let exe = r"C:\Users\A\scoop\apps\orden\current\orden.exe";
        assert_eq!(on("windows", exe, Some(BundleType::Nsis), &[], &[]), Some("scoop"));
        let exe = r"\\?\D:\Tools\Apps\orden\0.15.0\orden.exe";
        let vars = [("SCOOP", r"D:\Tools\")];
        assert_eq!(on("windows", exe, Some(BundleType::Nsis), &vars, &[]), Some("scoop"));
    }
    #[test]
    fn chocolatey_is_known_by_its_record_of_the_msi() {
        let exe = r"C:\Program Files\Orden\orden.exe";
        let vars = [("ChocolateyInstall", r"C:\ProgramData\chocolatey")];
        let record = [r"C:\ProgramData\chocolatey\lib\nib"];
        assert_eq!(on("windows", exe, Some(BundleType::Msi), &vars, &record), Some("choco"));
        let vars = [("ProgramData", r"C:\ProgramData")];
        assert_eq!(on("windows", exe, Some(BundleType::Msi), &vars, &record), Some("choco"));
        let exe = r"C:\Users\A\AppData\Local\Orden\orden.exe";
        assert_eq!(on("windows", exe, Some(BundleType::Nsis), &vars, &record), None);
    }
    #[test]
    fn a_downloaded_installer_updates_itself() {
        let vars = [("ChocolateyInstall", r"C:\ProgramData\chocolatey")];
        assert_eq!(
            on("windows", r"C:\Program Files\Orden\orden.exe", Some(BundleType::Msi), &vars, &[]),
            None
        );
        assert_eq!(
            on(
                "windows",
                r"C:\Users\A\AppData\Local\Orden\orden.exe",
                Some(BundleType::Nsis),
                &[],
                &[]
            ),
            None
        );
    }
    #[test]
    fn homebrew_is_known_by_its_caskroom() {
        let exe = "/Applications/Orden.app/Contents/MacOS/orden";
        for room in ["/opt/homebrew/Caskroom/orden", "/usr/local/Caskroom/nib"] {
            assert_eq!(
                on("macos", exe, Some(BundleType::App), &[], &[room]),
                Some("brew"),
                "{room}"
            );
        }
        assert_eq!(on("macos", exe, Some(BundleType::App), &[], &[]), None);
    }
}
