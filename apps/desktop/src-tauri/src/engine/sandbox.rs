#[cfg(target_os = "linux")]
#[tauri::command(async)]
pub(crate) fn sandbox_blocked() -> bool {
    tauri_runtime_cef::sandbox_blocked_by_apparmor() && linux::appimage().is_some()
}

#[cfg(target_os = "linux")]
#[tauri::command]
pub(crate) async fn sandbox_allow() -> Result<(), String> {
    linux::allow().await
}

#[cfg(not(target_os = "linux"))]
#[tauri::command(async)]
pub(crate) fn sandbox_blocked() -> bool {
    false
}

#[cfg(not(target_os = "linux"))]
#[tauri::command]
pub(crate) fn sandbox_allow() -> Result<(), String> {
    Err("only a Linux AppImage asks AppArmor for its sandbox".into())
}

#[cfg(target_os = "linux")]
mod linux {
    use std::path::{Path, PathBuf};

    const WRITE: &str = r#"set -e
case "$1" in /*) ;; *) exit 2 ;; esac
case "$1" in *[!A-Za-z0-9/._+@,~\ -]*) exit 2 ;; esac
[ -f "$1" ] || exit 2
printf 'abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile orden-appimage "%s" flags=(unconfined) {\n  userns,\n}\n' "$1" > /etc/apparmor.d/orden-appimage
apparmor_parser --replace --write-cache /etc/apparmor.d/orden-appimage"#;

    pub(super) async fn allow() -> Result<(), String> {
        let image = appimage().ok_or("no AppImage whose path a profile can name")?;
        tauri::async_runtime::spawn_blocking(move || {
            let status = orden_base::outside::command("pkexec")
                .args(["/bin/sh", "-c", WRITE, "sh"])
                .arg(&image)
                .status()
                .map_err(|error| format!("pkexec: {error}"))?;
            if status.success() {
                Ok(())
            } else {
                Err(format!("pkexec: {status}"))
            }
        })
        .await
        .map_err(|error| error.to_string())?
    }

    pub(super) fn appimage() -> Option<PathBuf> {
        let named = PathBuf::from(std::env::var_os("APPIMAGE")?);
        let real = named.canonicalize().ok()?;
        (real.is_file() && plain(&real)).then_some(real)
    }

    fn plain(path: &Path) -> bool {
        path.is_absolute()
            && path.to_str().is_some_and(|text| {
                text.chars().all(|one| one.is_ascii_alphanumeric() || "/._+@,~ -".contains(one))
            })
    }

    #[cfg(test)]
    mod tests {
        use std::path::Path;
        use std::process::Command;

        #[test]
        fn only_a_plain_absolute_path_is_named_in_the_profile() {
            assert!(super::plain(Path::new("/home/a/Apps/Orden-0.24.0-linux-x64.AppImage")));
            assert!(super::plain(Path::new("/home/a/My Apps/Orden.AppImage")));
            for odd in [
                "Orden.AppImage",
                "/a/*.AppImage",
                "/a/[x].AppImage",
                "/a/\"b",
                "/a/b\nc",
                "/a/{b}",
                "/a/$b",
            ] {
                assert!(!super::plain(Path::new(odd)), "{odd:?}");
            }
        }

        #[test]
        fn the_root_script_refuses_what_the_app_would_refuse() {
            let dir = tempfile::tempdir().expect("a folder");
            let odd = dir.path().join("a*b");
            orden_base::paths::put(&odd, "").expect("a file");
            let script =
                super::WRITE.replace("/etc/apparmor.d/", &format!("{}/", dir.path().display()));
            let ran = |path: &Path| {
                Command::new("/bin/sh")
                    .args(["-c", &script, "sh"])
                    .arg(path)
                    .status()
                    .expect("sh")
                    .code()
            };
            assert_eq!(ran(&odd), Some(2));
            assert_eq!(ran(Path::new("relative.AppImage")), Some(2));
            assert_eq!(ran(&dir.path().join("missing.AppImage")), Some(2));
            assert!(!dir.path().join("orden-appimage").exists());
            let image = dir.path().join("Orden 1.AppImage");
            orden_base::paths::put(&image, "").expect("a file");
            let script = script.replace("apparmor_parser", "true");
            let ran = Command::new("/bin/sh").args(["-c", &script, "sh"]).arg(&image).status();
            assert!(ran.expect("sh").success());
            assert_eq!(
                std::fs::read_to_string(dir.path().join("orden-appimage")).expect("the profile"),
                format!(
                    "abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile orden-appimage \"{}\" flags=(unconfined) {{\n  userns,\n}}\n",
                    image.display()
                )
            );
        }
    }
}

#[cfg(all(test, not(target_os = "linux")))]
mod elsewhere {
    #[test]
    fn only_linux_reports_a_sandbox_apparmor_blocks() {
        assert!(!super::sandbox_blocked());
    }
}
