use orden_base::real::real_spelling;
use orden_base::Held as _;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Source {
    pub path: Option<PathBuf>,
    pub class: Option<String>,
}
const MOST_KNOWN: usize = 256;
#[derive(Default)]
struct App {
    source: Option<Source>,
    drawn: Option<Option<String>>,
}
static APPS: LazyLock<Mutex<HashMap<String, App>>> = LazyLock::new(Mutex::default);
fn known(app: &str, change: impl FnOnce(&mut App)) {
    let mut apps = APPS.held();
    if apps.len() >= MOST_KNOWN && !apps.contains_key(app) {
        apps.clear();
    }
    change(apps.entry(app.to_owned()).or_default());
}
pub fn seen(app: &str, source: Source) {
    known(app, |one| {
        if one.source.as_ref() != Some(&source) {
            *one = App { source: Some(source), drawn: None };
        }
    });
}
#[tauri::command]
pub async fn app_icon(app: String) -> Option<String> {
    orden_base::lane::off_the_runtime(move || icon(&app)).await
}
fn icon(app: &str) -> Option<String> {
    let (seen, drawn) =
        APPS.held().get(app).map(|one| (one.source.clone(), one.drawn.clone())).unwrap_or_default();
    if let Some(drawn) = drawn {
        return drawn;
    }
    let drawn = seen.clone().or_else(|| platform::find(app)).and_then(|mut source| {
        source.path = source.path.map(|path| real_spelling(&path).unwrap_or(path));
        platform::drawn(&source)
    });
    known(app, |one| {
        if one.source == seen {
            one.drawn = Some(drawn.clone());
        }
    });
    drawn
}
#[cfg(any(target_os = "linux", test))]
mod freedesktop {
    use std::path::{Path, PathBuf};

    use super::Source;
    use crate::icon_theme::groups;

    #[derive(Clone, Debug, PartialEq, Eq)]
    pub struct Entry {
        stem: String,
        class: Option<String>,
        exec: Option<String>,
        icon: String,
    }
    fn entry(stem: &str, text: &str) -> Option<Entry> {
        let keys = groups(text).remove("Desktop Entry")?;
        let icon = keys.get("Icon").filter(|one| !one.is_empty())?.clone();
        let exec = keys.get("Exec").and_then(|line| {
            line.split_whitespace()
                .map(|one| one.trim_matches(['"', '\'']))
                .find(|one| *one != "env" && !one.contains('='))
                .and_then(|one| Path::new(one).file_name()?.to_str().map(str::to_lowercase))
        });
        Some(Entry {
            stem: stem.to_lowercase(),
            class: keys.get("StartupWMClass").map(|one| one.to_lowercase()),
            exec,
            icon,
        })
    }
    pub fn entries(folders: &[PathBuf]) -> Vec<Entry> {
        let mut found = Vec::new();
        let mut walk: Vec<(PathBuf, u8)> =
            folders.iter().rev().map(|one| (one.join("applications"), 0)).collect();
        while let Some((folder, depth)) = walk.pop() {
            let Ok(listed) = std::fs::read_dir(&folder) else {
                continue;
            };
            for one in listed.flatten() {
                let path = one.path();
                if path.is_dir() && depth < 2 {
                    walk.push((path, depth + 1));
                } else if path.extension().is_some_and(|ending| ending == "desktop") {
                    let stem = path.file_stem().and_then(|stem| stem.to_str()).unwrap_or_default();
                    if let Some(read) =
                        std::fs::read_to_string(&path).ok().and_then(|text| entry(stem, &text))
                    {
                        found.push(read);
                    }
                }
            }
        }
        found
    }
    pub fn chosen<'a>(entries: &'a [Entry], source: &Source) -> Option<&'a Entry> {
        let class = source.class.as_deref().map(str::to_lowercase);
        let exe = source
            .path
            .as_deref()
            .and_then(|path| path.file_name()?.to_str().map(str::to_lowercase));
        let rank = |entry: &Entry| -> Option<u8> {
            let class = class.as_deref();
            if class.is_some() && entry.class.as_deref() == class {
                return Some(0);
            }
            if let Some(class) = class {
                if entry.stem == class || entry.stem.ends_with(&format!(".{class}")) {
                    return Some(1);
                }
            }
            if exe.is_some() && entry.exec == exe {
                return Some(2);
            }
            (class.is_some() && entry.exec.as_deref() == class).then_some(3)
        };
        entries
            .iter()
            .filter_map(|one| Some((rank(one)?, one)))
            .min_by_key(|(rank, _)| *rank)
            .map(|(_, one)| one)
    }
    pub fn names(entry: Option<&Entry>, source: &Source) -> Vec<String> {
        let mut names: Vec<String> = entry.map(|one| one.icon.clone()).into_iter().collect();
        names.extend(source.class.iter().flat_map(|one| [one.clone(), one.to_lowercase()]));
        names.extend(
            source.path.as_deref().and_then(|path| path.file_name()?.to_str().map(str::to_owned)),
        );
        names.dedup();
        names
    }
}
#[cfg(target_os = "linux")]
mod platform {
    use std::sync::OnceLock;

    use super::freedesktop::{chosen, entries, names, Entry};
    use super::Source;
    use crate::icon_theme::{data_dirs, Themes, APPS};

    #[allow(clippy::unnecessary_wraps)]
    pub fn find(app: &str) -> Option<Source> {
        Some(Source { path: None, class: Some(app.to_owned()) })
    }
    pub fn drawn(source: &Source) -> Option<String> {
        static KNOWN: OnceLock<(Vec<Entry>, Themes)> = OnceLock::new();
        let (listed, themes) = KNOWN.get_or_init(|| {
            let folders = data_dirs();
            (entries(&folders), Themes::of_this_computer(&folders, &APPS))
        });
        names(chosen(listed, source), source).iter().find_map(|name| themes.find(name))
    }
}
#[cfg(windows)]
mod platform {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::SHDefExtractIconW;
    use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, HICON};

    use super::Source;
    use crate::icons;

    pub fn find(app: &str) -> Option<Source> {
        crate::win_apps::find(app)
    }
    #[allow(unsafe_code)]
    pub fn drawn(source: &Source) -> Option<String> {
        let file = source.path.as_deref()?;
        if file.extension().is_some_and(|ending| ending.eq_ignore_ascii_case("png")) {
            let size = std::fs::metadata(file).ok()?.len();
            return (size <= 1024 * 1024)
                .then(|| std::fs::read(file).ok())
                .flatten()
                .and_then(|bytes| icons::png_url(&bytes));
        }
        let path = HSTRING::from(file.as_os_str());
        let mut icon = HICON::default();
        unsafe { SHDefExtractIconW(&path, 0, 0, Some(&raw mut icon), None, icons::SIDE) }
            .ok()
            .ok()?;
        if icon.is_invalid() {
            return None;
        }
        let drawn = icons::drawn(icon);
        unsafe {
            let _ = DestroyIcon(icon);
        }
        drawn
    }
}
#[cfg(target_os = "macos")]
mod platform {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::NSString;

    use super::Source;

    #[allow(deprecated)]
    pub fn find(app: &str) -> Option<Source> {
        let workspace = NSWorkspace::sharedWorkspace();
        let running = workspace.runningApplications().iter().find_map(|one| {
            (one.localizedName()?.to_string() == app).then(|| one.bundleURL()?.path()).flatten()
        });
        let path = running
            .map(|path| std::path::PathBuf::from(path.to_string()))
            .or_else(|| {
                let found = workspace.fullPathForApplication(&NSString::from_str(app))?;
                Some(std::path::PathBuf::from(found.to_string()))
            })
            .or_else(|| {
                let home = dirs::home_dir().map(|one| one.join("Applications"));
                ["/Applications", "/System/Applications", "/System/Applications/Utilities"]
                    .into_iter()
                    .map(std::path::PathBuf::from)
                    .chain(home)
                    .map(|folder| folder.join(format!("{app}.app")))
                    .find(|one| one.is_dir())
            })?;
        Some(Source { path: Some(path), class: None })
    }
    pub fn drawn(source: &Source) -> Option<String> {
        let path = NSString::from_str(source.path.as_deref()?.to_str()?);
        crate::icons::drawn(&NSWorkspace::sharedWorkspace().iconForFile(&path))
    }
}
#[cfg(test)]
mod tests {
    use super::freedesktop::{chosen, entries, names};
    use super::Source;
    use std::path::{Path, PathBuf};

    fn put(root: &Path, path: &str, bytes: &[u8]) {
        let file = root.join(path);
        std::fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
        orden_base::paths::put(file, bytes).expect("a file");
    }
    fn source(class: Option<&str>, exe: Option<&str>) -> Source {
        Source { class: class.map(str::to_owned), path: exe.map(PathBuf::from) }
    }
    #[test]
    fn an_app_is_found_by_its_window_class_its_file_name_or_what_it_runs() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        put(
            root,
            "applications/firefox.desktop",
            b"[Desktop Entry]\nName=Firefox\nExec=firefox %u\nIcon=firefox\n",
        );
        put(
            root,
            "applications/code.desktop",
            b"[Desktop Entry]\nExec=/usr/share/code/code --unity-launch %F\nIcon=vscode\nStartupWMClass=Code\n[Desktop Action new]\nIcon=other\n",
        );
        put(
            root,
            "applications/org.gnome.Nautilus.desktop",
            b"[Desktop Entry]\nExec=nautilus\nIcon=org.gnome.Nautilus\n",
        );
        put(
            root,
            "applications/kde/term.desktop",
            b"[Desktop Entry]\nExec=env A=1 \"/opt/Term/term\"\nIcon=/opt/term.png\n",
        );
        put(root, "applications/plain.desktop", b"[Desktop Entry]\nExec=plain\n");
        let listed = entries(&[root.to_path_buf()]);
        assert_eq!(listed.len(), 4);
        let icon = |class: Option<&str>, exe: Option<&str>| {
            let source = source(class, exe);
            names(chosen(&listed, &source), &source).into_iter().next()
        };
        assert_eq!(icon(Some("Code"), Some("/usr/share/code/code")).as_deref(), Some("vscode"));
        assert_eq!(icon(Some("firefox"), None).as_deref(), Some("firefox"));
        assert_eq!(icon(Some("Nautilus"), None).as_deref(), Some("org.gnome.Nautilus"));
        assert_eq!(
            icon(Some("term-window"), Some("/opt/Term/term")).as_deref(),
            Some("/opt/term.png")
        );
        assert_eq!(icon(Some("Unknown"), None).as_deref(), Some("Unknown"));
        assert_eq!(icon(None, None), None);
    }
    #[test]
    fn an_app_no_desktop_knows_has_no_icon() {
        assert_eq!(super::icon("never seen by the tracker"), None);
        super::seen("tested app", Source::default());
        assert_eq!(super::icon("tested app"), super::icon("tested app"));
    }
    #[cfg(windows)]
    #[test]
    fn explorer_has_an_icon() {
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_owned());
        let source = Source { path: Some(PathBuf::from(root).join("explorer.exe")), class: None };
        assert!(super::platform::drawn(&source)
            .is_some_and(|one| one.starts_with("data:image/png;base64,")));
    }
    #[cfg(windows)]
    #[test]
    fn edge_is_found_by_its_name_without_being_seen() {
        let found = super::platform::find("msedge");
        assert!(found
            .and_then(|one| super::platform::drawn(&one))
            .is_some_and(|one| one.starts_with("data:image/png;base64,")));
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn safari_is_found_by_its_name_without_being_seen() {
        let found = super::platform::find("Safari");
        assert!(found
            .and_then(|one| super::platform::drawn(&one))
            .is_some_and(|one| one.starts_with("data:image/png;base64,")));
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn finder_has_an_icon() {
        let source = Source {
            path: Some(PathBuf::from("/System/Library/CoreServices/Finder.app")),
            class: None,
        };
        assert!(super::platform::drawn(&source)
            .is_some_and(|one| one.starts_with("data:image/png;base64,")));
    }
}
