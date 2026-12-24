use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::icons::{data_url, png_url, SIDE};

const MOST_PNG: u64 = 4 * 1024 * 1024;
pub struct Wanted {
    context: &'static str,
    folder: &'static str,
    most_svg: u64,
}
pub const APPS: Wanted = Wanted { context: "Applications", folder: "apps", most_svg: 256 * 1024 };
pub const KINDS: Wanted = Wanted { context: "MimeTypes", folder: "mimetypes", most_svg: 35 * 1024 };
#[cfg(any(target_os = "linux", test))]
pub fn system_dirs(given: &str) -> impl Iterator<Item = PathBuf> + '_ {
    let given = if given.trim().is_empty() { "/usr/local/share:/usr/share" } else { given };
    given.split(':').filter(|one| !one.is_empty()).map(PathBuf::from)
}
#[cfg(target_os = "linux")]
pub fn data_dirs() -> Vec<PathBuf> {
    let home = dirs::home_dir();
    let mut folders: Vec<PathBuf> =
        match std::env::var_os("XDG_DATA_HOME").filter(|one| !one.is_empty()) {
            Some(own) => vec![PathBuf::from(own)],
            None => home.iter().map(|one| one.join(".local/share")).collect(),
        };
    folders.extend(system_dirs(&std::env::var("XDG_DATA_DIRS").unwrap_or_default()));
    let exports = home
        .iter()
        .map(|one| one.join(".local/share/flatpak/exports/share"))
        .chain(["/var/lib/flatpak/exports/share", "/var/lib/snapd/desktop"].map(PathBuf::from));
    for one in exports {
        if one.is_dir() && !folders.contains(&one) {
            folders.push(one);
        }
    }
    folders
}
#[cfg(target_os = "linux")]
fn current() -> String {
    let read = |file: &str, group: &str, key: &str| {
        let text = std::fs::read_to_string(dirs::config_dir()?.join(file)).ok()?;
        groups(&text).remove(group)?.remove(key).filter(|one| !one.is_empty())
    };
    let kde = || read("kdeglobals", "Icons", "Theme");
    let gnome = || {
        let out = orden_base::printed::output(
            orden_base::outside::command("gsettings").args([
                "get",
                "org.gnome.desktop.interface",
                "icon-theme",
            ]),
            std::time::Duration::from_secs(3),
        )
        .ok()?;
        let name = String::from_utf8(out.stdout).ok()?.trim().trim_matches('\'').to_owned();
        (out.status.success() && !name.is_empty()).then_some(name)
    };
    let gtk = || {
        ["gtk-4.0/settings.ini", "gtk-3.0/settings.ini"]
            .into_iter()
            .find_map(|file| read(file, "Settings", "gtk-icon-theme-name"))
    };
    let on_kde = std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|one| one.contains("KDE"));
    let found =
        if on_kde { kde().or_else(gnome).or_else(gtk) } else { gnome().or_else(gtk).or_else(kde) };
    found.unwrap_or_else(|| "hicolor".to_owned())
}
pub fn groups(text: &str) -> HashMap<String, HashMap<String, String>> {
    let mut groups: HashMap<String, HashMap<String, String>> = HashMap::new();
    let mut within = None;
    for line in text.lines().map(str::trim).filter(|one| !one.starts_with('#')) {
        if let Some(name) = line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
            within = Some(name.to_owned());
        } else if let (Some(name), Some((key, value))) = (&within, line.split_once('=')) {
            let keys = groups.entry(name.clone()).or_default();
            keys.entry(key.trim().to_owned()).or_insert_with(|| value.trim().to_owned());
        }
    }
    groups
}
struct Dir {
    path: String,
    size: u32,
    scalable: bool,
}
pub struct Themes {
    bases: Vec<PathBuf>,
    chain: Vec<(String, Vec<Dir>)>,
    pixmaps: Vec<PathBuf>,
    most_svg: u64,
}
impl Themes {
    #[cfg(target_os = "linux")]
    pub fn of_this_computer(folders: &[PathBuf], wanted: &Wanted) -> Themes {
        Themes::read(folders, dirs::home_dir().as_deref(), &current(), wanted)
    }
    fn read(folders: &[PathBuf], home: Option<&Path>, theme: &str, wanted: &Wanted) -> Themes {
        let mut bases: Vec<PathBuf> = home.map(|one| one.join(".icons")).into_iter().collect();
        bases.extend(folders.iter().map(|one| one.join("icons")));
        let mut chain: Vec<(String, Vec<Dir>)> = Vec::new();
        let mut next = vec!["hicolor".to_owned(), "Adwaita".to_owned(), theme.to_owned()];
        while let Some(name) = next.pop() {
            if chain.iter().any(|(one, _)| *one == name) || chain.len() > 16 {
                continue;
            }
            let index = bases.iter().find_map(|base| {
                std::fs::read_to_string(base.join(&name).join("index.theme")).ok()
            });
            if let Some(index) = index {
                let (dirs, inherits) = dirs_of(&index, wanted);
                next.extend(inherits.into_iter().rev());
                chain.push((name, dirs));
            }
        }
        if !chain.iter().any(|(one, _)| one == "hicolor") {
            chain.push(("hicolor".to_owned(), hicolor(wanted)));
        }
        let pixmaps = folders.iter().map(|one| one.join("pixmaps")).collect();
        Themes { bases, chain, pixmaps, most_svg: wanted.most_svg }
    }
    pub fn find(&self, icon: &str) -> Option<String> {
        let path = Path::new(icon);
        if path.is_absolute() {
            return self.picture(path);
        }
        let icon = icon.strip_suffix(".png").or_else(|| icon.strip_suffix(".svg")).unwrap_or(icon);
        if icon.is_empty() || icon.contains('/') {
            return None;
        }
        let themed = self.chain.iter().flat_map(|(theme, dirs)| {
            dirs.iter().flat_map(move |dir| {
                let endings = if dir.scalable { ["svg", "png"] } else { ["png", "svg"] };
                self.bases.iter().flat_map(move |base| {
                    endings.map(|ending| {
                        base.join(theme).join(&dir.path).join(format!("{icon}.{ending}"))
                    })
                })
            })
        });
        let loose = self.pixmaps.iter().flat_map(|folder| {
            ["png", "svg"].map(|ending| folder.join(format!("{icon}.{ending}")))
        });
        themed.chain(loose).find_map(|one| self.picture(&one))
    }
    fn picture(&self, path: &Path) -> Option<String> {
        let about = std::fs::metadata(path).ok().filter(std::fs::Metadata::is_file)?;
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "png" if about.len() <= MOST_PNG => png_url(&std::fs::read(path).ok()?),
            "svg" if about.len() <= self.most_svg => {
                Some(data_url("image/svg+xml", &std::fs::read(path).ok()?))
            }
            _ => None,
        }
    }
}
fn hicolor(wanted: &Wanted) -> Vec<Dir> {
    let mut dirs: Vec<Dir> = [64, 48, 96, 128, 256, 32, 24, 16]
        .into_iter()
        .map(|size| Dir { path: format!("{size}x{size}/{}", wanted.folder), size, scalable: false })
        .collect();
    dirs.push(Dir { path: format!("scalable/{}", wanted.folder), size: 0, scalable: true });
    sort(&mut dirs);
    dirs
}
fn dirs_of(index: &str, wanted: &Wanted) -> (Vec<Dir>, Vec<String>) {
    let groups = groups(index);
    let listed = |key: &str| {
        let line = groups.get("Icon Theme").and_then(|head| head.get(key));
        let names = line.into_iter().flat_map(|one| one.split(',')).map(str::trim);
        names.filter(|one| !one.is_empty()).map(str::to_owned).collect::<Vec<String>>()
    };
    let mut all = Vec::new();
    let mut fitting = Vec::new();
    for path in listed("Directories").into_iter().chain(listed("ScaledDirectories")) {
        let Some(keys) = groups.get(&path) else {
            continue;
        };
        let Some(size) = keys.get("Size").and_then(|one| one.parse::<u32>().ok()) else {
            continue;
        };
        let scale: u32 = keys.get("Scale").and_then(|one| one.parse().ok()).unwrap_or(1);
        let fits = keys.get("Context").is_some_and(|one| one == wanted.context)
            || path.split('/').any(|part| part == wanted.folder);
        let scalable = keys.get("Type").is_some_and(|one| one == "Scalable");
        let dir = Dir { path, size: size.saturating_mul(scale), scalable };
        let into = if fits { &mut fitting } else { &mut all };
        into.push(dir);
    }
    let mut dirs = if fitting.is_empty() { all } else { fitting };
    sort(&mut dirs);
    (dirs, listed("Inherits"))
}
fn sort(dirs: &mut [Dir]) {
    dirs.sort_by_key(|one| {
        if one.scalable {
            (1, 0)
        } else if one.size >= SIDE {
            (0, one.size - SIDE)
        } else {
            (2, SIDE - one.size)
        }
    });
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::icons::tests::png_of;

    #[test]
    fn an_icon_is_read_from_the_theme_its_parents_hicolor_and_pixmaps_nearest_to_its_size() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        let put = |path: &str, bytes: &[u8]| {
            let file = root.join(path);
            std::fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
            orden_base::paths::put(file, bytes).expect("a file");
        };
        let [small, right, large, kind, plain, loose, whole] =
            [1, 2, 3, 4, 5, 6, 7].map(|shade| png_of(&[shade, 0, 0, 255], 1, 1));
        put(
            "icons/Mine/index.theme",
            b"# mine\n[Icon Theme]\nInherits=Parent\nDirectories=16x16/apps,256x256/apps,64x64/apps,48x48/mimetypes,scalable/apps\n\
              [16x16/apps]\nSize=16\nContext=Applications\n[256x256/apps]\nSize=256\nContext=Applications\n\
              [64x64/apps]\nSize=64\nContext=Applications\n[48x48/mimetypes]\nSize=48\nContext=MimeTypes\n\
              [scalable/apps]\nSize=64\nType=Scalable\nContext=Applications\n",
        );
        put(
            "icons/Parent/index.theme",
            b"[Icon Theme]\nDirectories=apps/48\n[apps/48]\nSize=48\nContext=Applications\n",
        );
        put("icons/Mine/16x16/apps/sized.png", &small);
        put("icons/Mine/64x64/apps/sized.png", &right);
        put("icons/Mine/256x256/apps/sized.png", &large);
        put("icons/Mine/scalable/apps/drawn.svg", b"<svg/>");
        put("icons/Mine/48x48/mimetypes/kind.png", &kind);
        put("icons/Parent/apps/48/inherited.svg", b"<svg id='p'/>");
        put("icons/hicolor/48x48/apps/plain.png", &plain);
        put("pixmaps/loose.png", &loose);
        put("elsewhere/whole.png", &whole);
        let png = |bytes: &[u8]| Some(data_url("image/png", bytes));
        let themes = Themes::read(&[root.to_path_buf()], None, "Mine", &APPS);
        assert_eq!(themes.find("sized"), png(&right));
        assert_eq!(themes.find("drawn.svg"), Some(data_url("image/svg+xml", b"<svg/>")));
        assert_eq!(themes.find("inherited"), Some(data_url("image/svg+xml", b"<svg id='p'/>")));
        assert_eq!(themes.find("plain"), png(&plain));
        assert_eq!(themes.find("loose"), png(&loose));
        assert_eq!(themes.find(&root.join("elsewhere/whole.png").to_string_lossy()), png(&whole));
        assert_eq!(themes.find("kind"), None);
        assert_eq!(themes.find("../pixmaps/loose"), None);
        assert_eq!(themes.find("nothing"), None);
        let kinds = Themes::read(&[root.to_path_buf()], None, "Mine", &KINDS);
        assert_eq!(kinds.find("kind"), png(&kind));
        assert_eq!(kinds.find("sized"), None);
    }
}
