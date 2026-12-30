use orden_base::Held as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Url};
use tauri_plugin_updater::{Update, UpdaterBuilder, UpdaterExt};

pub struct Lifecycle {
    pub quit: fn(&tauri::AppHandle),
    pub before_installer: fn(&tauri::AppHandle),
}
static LIFECYCLE: std::sync::OnceLock<Lifecycle> = std::sync::OnceLock::new();
pub fn hand_lifecycle(lifecycle: Lifecycle) {
    let _ = LIFECYCLE.set(lifecycle);
}
pub(crate) fn lifecycle() -> Option<&'static Lifecycle> {
    LIFECYCLE.get()
}
const UNSTABLE: &str = "unstable";
const EDGE: &str = "https://github.com/lxorb/orden/releases/download/edge/latest.json";
const PREFIX: &str = "Orden-";
const RELEASES: &str = "https://github.com/lxorb/orden/releases/download/";
fn offered(channel: &str, version: &str, download: &str) -> Result<(), String> {
    let Some(file) = download.strip_prefix(RELEASES).and_then(|rest| rest.rsplit('/').next())
    else {
        return Err(format!("that version is not served from {RELEASES}"));
    };
    let platform = file.strip_prefix(&format!("{PREFIX}{version}-")).unwrap_or_default();
    if version.is_empty() || !platform.starts_with(|first: char| first.is_ascii_alphabetic()) {
        return Err(format!("{file} is not version {version}"));
    }
    if channel != UNSTABLE && version.contains('-') {
        return Err(format!("{version} is a build of main, not a release"));
    }
    Ok(())
}
fn moved_target(os: &str, built: &str, native: Option<&str>) -> Option<String> {
    let native = native?;
    let moves = matches!(os, "windows" | "darwin") && built == "x86_64" && native == "aarch64";
    moves.then(|| format!("{os}-{native}"))
}
#[cfg(target_os = "windows")]
#[allow(unsafe_code)]
fn native_arch() -> Option<&'static str> {
    use windows::Win32::System::SystemInformation::{
        IMAGE_FILE_MACHINE, IMAGE_FILE_MACHINE_AMD64, IMAGE_FILE_MACHINE_ARM64,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, IsWow64Process2};
    let (mut process, mut native) = (IMAGE_FILE_MACHINE(0), IMAGE_FILE_MACHINE(0));
    unsafe { IsWow64Process2(GetCurrentProcess(), &raw mut process, Some(&raw mut native)) }
        .ok()?;
    match native {
        IMAGE_FILE_MACHINE_ARM64 => Some("aarch64"),
        IMAGE_FILE_MACHINE_AMD64 => Some("x86_64"),
        _ => None,
    }
}
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
fn native_arch() -> Option<&'static str> {
    let mut translated: libc::c_int = 0;
    let mut size = std::mem::size_of::<libc::c_int>();
    let read = unsafe {
        libc::sysctlbyname(
            c"sysctl.proc_translated".as_ptr(),
            (&raw mut translated).cast(),
            &raw mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    match (read, translated) {
        (0, 1) => Some("aarch64"),
        (0, _) => Some(std::env::consts::ARCH),
        _ => None,
    }
}
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn native_arch() -> Option<&'static str> {
    None
}
fn machine_target() -> Option<String> {
    let os = if cfg!(target_os = "macos") { "darwin" } else { std::env::consts::OS };
    moved_target(os, std::env::consts::ARCH, native_arch())
}
pub struct Fetched {
    channel: String,
    version: String,
    installed: AtomicBool,
    installer: Box<dyn Fn() -> Result<(), String> + Send + Sync>,
}
impl Fetched {
    pub fn install(&self) -> Result<(), String> {
        if !self.installed.load(Ordering::SeqCst) {
            (self.installer)()?;
            self.installed.store(true, Ordering::SeqCst);
        }
        Ok(())
    }
}
static FETCHED: Mutex<Option<Arc<Fetched>>> = Mutex::new(None);
static LOOKING: tauri::async_runtime::Mutex<()> = tauri::async_runtime::Mutex::const_new(());
const SILENT: Duration = Duration::from_secs(60);
pub fn fetched(channel: &str) -> Option<Arc<Fetched>> {
    FETCHED.held().clone().filter(|one| one.channel == channel)
}
fn keep(
    channel: String,
    version: String,
    installer: impl Fn() -> Result<(), String> + Send + Sync + 'static,
) {
    *FETCHED.held() = Some(Arc::new(Fetched {
        channel,
        version,
        installed: AtomicBool::new(false),
        installer: Box::new(installer),
    }));
}
#[cfg(any(target_os = "macos", test))]
pub(crate) fn forget() {
    *FETCHED.held() = None;
}
fn endpoints(channel: &str) -> Option<Vec<Url>> {
    if channel != UNSTABLE {
        return None;
    }
    Url::parse(EDGE).ok().map(|url| vec![url])
}
#[tauri::command]
pub async fn update_look(app: AppHandle, channel: String) -> Result<Option<String>, String> {
    let _one_at_a_time = LOOKING.lock().await;
    if let Some(one) = fetched(&channel) {
        return Ok(Some(one.version.clone()));
    }
    *FETCHED.held() = None;
    let going = app.clone();
    let mut builder = app
        .updater_builder()
        .configure_client(|client| client.read_timeout(SILENT))
        .on_before_exit(move || {
            if let Some(lifecycle) = lifecycle() {
                (lifecycle.before_installer)(&going);
            }
        });
    let ours = crate::package_manager::install_manager().is_none();
    if let Some(target) = machine_target() {
        builder = builder.target(target);
        if ours {
            builder = builder.version_comparator(|current, release| release.version >= current);
        }
    }
    let Some(update) = found(builder, &channel).await? else {
        return Ok(None);
    };
    let version = update.version.clone();
    if ours {
        let bytes = update
            .download(|_, _| (), || ())
            .await
            .map_err(|error| format!("could not fetch {version}: {error}"))?;
        keep(channel, version.clone(), move || {
            update.install(&bytes).map_err(|error| error.to_string())
        });
    }
    Ok(Some(version))
}
pub(crate) async fn found(
    mut builder: UpdaterBuilder,
    channel: &str,
) -> Result<Option<Update>, String> {
    if let Some(endpoints) = endpoints(channel) {
        builder = builder
            .endpoints(endpoints)
            .map_err(|error| format!("could not follow the {channel} channel: {error}"))?;
    }
    let updater =
        builder.build().map_err(|error| format!("could not ask for a new version: {error}"))?;
    let update = updater
        .check()
        .await
        .map_err(|error| format!("could not look for a new version: {error}"))?;
    if let Some(update) = &update {
        offered(channel, &update.version, update.download_url.as_str())?;
    }
    Ok(update)
}
#[cfg(test)]
mod tests {
    use super::{
        endpoints, fetched, forget, keep, moved_target, offered, EDGE, PREFIX, RELEASES, UNSTABLE,
    };
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tauri::Url;

    fn bundle(version: &str) -> String {
        format!("{RELEASES}v{version}/{PREFIX}{version}-windows-x64-setup.exe")
    }
    #[test]
    fn what_is_fetched_is_installed_once_on_its_own_channel_and_again_only_after_a_failure() {
        static RUNS: AtomicUsize = AtomicUsize::new(0);
        assert!(fetched("stable").is_none());
        keep("stable".into(), "1.4.0".into(), || {
            let first = RUNS.fetch_add(1, Ordering::SeqCst) == 0;
            if first {
                Err("refused".into())
            } else {
                Ok(())
            }
        });
        assert!(fetched(UNSTABLE).is_none());
        let done = [(); 3].map(|()| fetched("stable").expect("still there").install());
        assert_eq!(done, [Err("refused".to_owned()), Ok(()), Ok(())]);
        assert_eq!(RUNS.load(Ordering::SeqCst), 2);
        forget();
        assert!(fetched("stable").is_none());
    }
    #[test]
    fn a_version_is_offered_only_from_a_file_of_ours_that_is_that_whole_version() {
        for (channel, version, file, taken) in [
            ("stable", "0.9.0", "0.9.0", true),
            ("stable", "0.10.0", "0.10.0", true),
            (UNSTABLE, "0.8.1-421", "0.8.1-421", true),
            ("stable", "0.8.1-421", "0.8.1-421", false),
            ("stable", "99.0.0", "0.5.0", false),
            (UNSTABLE, "99.0.0", "0.5.0", false),
            ("stable", "0.1", "0.10.0", false),
            ("stable", "0.1", "0.1.0", false),
            ("stable", "0.10", "0.10.0", false),
            ("stable", "10.0", "0.10.0", false),
            ("stable", "0.8.1", "0.8.1-421", false),
            (UNSTABLE, "0.8.1", "0.8.1-421", false),
            (UNSTABLE, "0.8.1-42", "0.8.1-421", false),
            ("stable", "", "0.9.0", false),
        ] {
            let offer = offered(channel, version, &bundle(file));
            assert_eq!(offer.is_ok(), taken, "{version} from {file} on {channel}: {offer:?}");
        }
        for (address, taken) in [
            ("https://evil.example/Orden-9.0.0-windows-x64-setup.exe", false),
            ("https://github.com/someone/else/releases/download/v9.0.0/Orden-9.0.0-windows-x64-setup.exe", false),
            ("http://github.com/lxorb/orden/releases/download/v9.0.0/Orden-9.0.0-windows-x64-setup.exe", false),
            ("https://github.com.evil.example/lxorb/orden/releases/download/v9.0.0/Orden-9.0.0-windows-x64-setup.exe", false),
            ("https://github.com/lxorb/ordenx/releases/download/v9.0.0/Orden-9.0.0-windows-x64-setup.exe", false),
            ("https://github.com/lxorb/orden.evil.example/releases/download/v9.0.0/Orden-9.0.0-windows-x64-setup.exe", false),
            (&format!("{RELEASES}v9.0.0/Other-9.0.0-windows-x64-setup.exe"), false),
            (&format!("{RELEASES}v9.0.0/Orden-9.0.0windows-x64-setup.exe"), false),
            (&format!("{RELEASES}v9.0.0/orden-9.0.0-windows-x64-setup.exe"), false),
            (&format!("{RELEASES}v9.0.0/Orden9.0.0-windows-x64-setup.exe"), false),
            (&format!("{RELEASES}v9.0.0/evil-Orden-9.0.0-windows-x64-setup.exe"), false),
            (&format!("{RELEASES}v9.0.0/Orden-9.0.0-windows-x64-setup.exe"), true),
            (&format!("{RELEASES}v9.0.0/Orden-9.0.0-windows-arm64-setup.exe"), true),
            (&format!("{RELEASES}v9.0.0/Orden-9.0.0-linux-x64.AppImage"), true),
            (&format!("{RELEASES}v9.0.0/Orden-9.0.0-linux-arm64.AppImage"), true),
            (&format!("{RELEASES}v9.0.0/Orden-9.0.0-macos-universal.app.tar.gz"), true),
        ] {
            assert_eq!(offered("stable", "9.0.0", address).is_ok(), taken, "{address}");
        }
    }
    #[test]
    fn unstable_follows_the_rolling_build_and_every_other_word_the_releases() {
        assert_eq!(endpoints(UNSTABLE), Some(vec![Url::parse(EDGE).expect("the manifest url")]));
        assert_eq!(EDGE.strip_prefix(RELEASES), Some("edge/latest.json"));
        for channel in ["stable", "", "STABLE", "Unstable", "beta", "main"] {
            assert_eq!(endpoints(channel), None, "{channel} should follow the releases");
        }
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../../tauri.conf.json")).expect("the config");
        assert_eq!(
            config["plugins"]["updater"]["endpoints"],
            serde_json::json!([
                "https://github.com/lxorb/orden/releases/latest/download/latest.json"
            ])
        );
    }
    #[test]
    fn only_an_x64_install_on_an_arm_machine_moves_to_the_arm_build() {
        for (os, built, native, moved) in [
            ("windows", "x86_64", Some("aarch64"), Some("windows-aarch64")),
            ("darwin", "x86_64", Some("aarch64"), Some("darwin-aarch64")),
            ("windows", "x86_64", Some("x86_64"), None),
            ("windows", "aarch64", Some("aarch64"), None),
            ("darwin", "aarch64", Some("aarch64"), None),
            ("darwin", "x86_64", Some("x86_64"), None),
            ("windows", "x86_64", None, None),
            ("linux", "x86_64", Some("aarch64"), None),
            ("windows", "aarch64", Some("x86_64"), None),
        ] {
            assert_eq!(
                moved_target(os, built, native).as_deref(),
                moved,
                "{os} {built} {native:?}"
            );
        }
    }
    #[test]
    fn the_arm_builds_are_in_the_manifest_under_the_names_the_updater_asks_for() {
        let manifest = include_str!("../../../../../../scripts/update-manifest.mjs");
        for key in ["windows-aarch64", "darwin-aarch64"] {
            assert!(manifest.contains(&format!("'{key}'")), "{key}");
        }
    }
}
