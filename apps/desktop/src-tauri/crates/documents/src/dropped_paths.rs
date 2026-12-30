use orden_base::Held as _;
use std::cmp::Reverse;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use tauri::AppHandle;

use orden_base::carry::entries_of;
use orden_base::paths::{
    below, folded, is_pdf, own_folders, path_key, really_under, slashed, spaces_dir, Place, Rooted,
    ORDEN_DIR, WORK_DIR,
};

static HANDED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);
struct Fences(Vec<(Rooted, bool)>);
impl Fences {
    fn of(app: &AppHandle) -> Self {
        Self::around(spaces_dir(app).ok(), &own_folders(app))
    }
    fn around(spaces: Option<PathBuf>, own: &[PathBuf]) -> Self {
        let kept = spaces.as_ref().map(|spaces| spaces.join(ORDEN_DIR));
        let working = kept.as_ref().map(|kept| kept.join(WORK_DIR));
        let mut inmost_first: Vec<_> = [(working, true), (kept, false), (spaces, true)]
            .into_iter()
            .filter_map(|(at, open)| at.map(|at| (Rooted::of(&at), open)))
            .chain(own.iter().map(|at| (Rooted::of(at), false)))
            .collect();
        inmost_first.sort_by_key(|(at, open)| (Reverse(at.real().components().count()), *open));
        Self(inmost_first)
    }
    fn let_through(&self, path: &Path) -> bool {
        let path = Rooted::of(path);
        let ruled = self.0.iter().find_map(|(at, open)| match path.within(at) {
            Place::In => Some(*open),
            Place::Unsure => (!open).then_some(false),
            Place::Out => None,
        });
        path.unread().is_none() && ruled.unwrap_or(true)
    }
}
fn handed(
    held: &Mutex<HashSet<String>>,
    fences: impl FnOnce() -> Fences,
    path: &str,
) -> Option<(PathBuf, Fences)> {
    let path = folded(Path::new(path));
    let from = {
        let held = held.held();
        path.ancestors().find(|one| held.contains(&path_key(one)))?
    };
    let fences = fences();
    let open = fences.let_through(&path) && really_under(from, &path).is_ok();
    open.then_some((path, fences))
}
fn handed_here(app: &AppHandle, path: &str) -> Option<(PathBuf, Fences)> {
    handed(&HANDED, || Fences::of(app), path)
}
pub fn dropped_readable(app: &AppHandle, path: &str) -> Option<PathBuf> {
    handed_here(app, path).map(|(path, _)| path)
}
#[derive(serde::Serialize, Debug, PartialEq, Eq)]
pub struct Below {
    files: Vec<String>,
    whole: bool,
}
fn files_below(root: &Path, fences: &Fences) -> Below {
    let mut files = Vec::new();
    let mut whole = true;
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        let Ok(entries) = entries_of(&folder) else {
            whole = false;
            continue;
        };
        for entry in entries {
            let path = entry.path();
            match entry.file_type() {
                Ok(kind) if kind.is_file() => files.extend(below(root, &path).map(slashed)),
                Ok(kind) if kind.is_dir() && fences.let_through(&path) => folders.push(path),
                _ => whole = false,
            }
        }
    }
    files.sort_unstable();
    whole &= !files.is_empty();
    Below { files, whole }
}
#[tauri::command]
pub async fn dropped_files(app: AppHandle, path: String) -> Result<Option<Below>, String> {
    orden_base::lane::off_the_runtime(move || {
        let (root, fences) =
            handed_here(&app, &path).ok_or_else(|| format!("{path} was not dropped here"))?;
        Ok(root.is_dir().then(|| files_below(&root, &fences)))
    })
    .await
}
pub fn dropped(app: &AppHandle, paths: &[PathBuf]) {
    HANDED.held().extend(paths.iter().map(|one| path_key(one)));
    let pdfs: Vec<PathBuf> = paths.iter().filter(|one| is_pdf(one)).cloned().collect();
    crate::handed_pdfs::admit_handed(app, pdfs);
}
#[cfg(test)]
mod tests {
    use super::{files_below, handed, path_key, Below, Fences};
    use std::sync::Mutex;

    #[test]
    fn what_was_dropped_is_read_with_all_below_it_and_nothing_else() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let home = orden_base::real::plain(&dir.path().canonicalize().expect("the folder"));
        let put = |at: &str| {
            let file = home.join(at);
            std::fs::create_dir_all(file.parent().expect("a folder")).expect("folders");
            orden_base::paths::put(file, "words").expect("a file");
        };
        for at in ["Trip/a.md", "Trip/deep/b.png", "Else/c.md", "one.pdf", "two.pdf"] {
            put(at);
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(home.join("Else"), home.join("Trip/out")).expect("a link");
        let held = Mutex::new(["Trip", "one.pdf"].map(|one| path_key(&home.join(one))).into());
        let own = home.join("Trip/own");
        for at in
            ["key", "Spaces/Work/d.md", "Spaces/.orden/Work/Work", "Spaces/.orden/.work/Work/e.md"]
        {
            put(&format!("Trip/own/{at}"));
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(own.join("key"), own.join("Spaces/Work/key")).expect("a link");
        let kept = [own.clone(), own.join("Spaces/Work/cache")];
        put("Trip/own/Spaces/Work/cache/f");
        let fences = || Fences::around(Some(own.join("Spaces")), &kept);
        let reads = |at: &str| handed(&held, fences, &home.join(at).to_string_lossy()).is_some();
        for at in [
            "Trip",
            "Trip/a.md",
            "Trip/deep/b.png",
            "Trip/none.md",
            "Trip/own/Spaces/Work/d.md",
            "Trip/own/Spaces/.orden/.work/Work/e.md",
            "one.pdf",
        ] {
            assert!(reads(at), "{at}");
        }
        for at in [
            "",
            "Else/c.md",
            "two.pdf",
            "Trip/own",
            "Trip/own/key",
            "Trip/own/Spaces/Work/cache/f",
            "Trip/own/Spaces/.orden",
            "Trip/own/Spaces/.orden/Work/Work",
            "Trip/../two.pdf",
        ] {
            assert!(!reads(at), "{at}");
        }
        #[cfg(unix)]
        assert!(!reads("Trip/out/c.md") && !reads("Trip/own/Spaces/Work/key"));
        assert!(!Fences::around(Some(own.clone()), &kept).let_through(&own.join("key")));
        assert!(handed(&held, || unreachable!("the disk was asked"), "//host/share").is_none());
        let listed = |at: &str| {
            let Below { files, whole } = files_below(&home.join(at), &fences());
            (files.join(" "), whole)
        };
        assert_eq!(listed("Trip"), ("a.md deep/b.png".to_owned(), false));
        assert_eq!(listed("Trip/deep"), ("b.png".to_owned(), true));
        assert_eq!(listed("Trip/own/Spaces/.orden/.work"), ("Work/e.md".to_owned(), true));
        assert_eq!(listed("Trip/none"), (String::new(), false));
    }
}
