use orden_base::Held as _;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

use tauri::AppHandle;

use orden_base::carry::entries_of;
use orden_base::paths::{
    below, cannot, folded, is_pdf, own_folders, path_key, really_under, slashed, spaces_dir,
    Rooted, ORDEN_DIR,
};

static HANDED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);
struct Fences(Vec<Rooted>);
impl Fences {
    fn of(app: &AppHandle) -> Self {
        let kept = spaces_dir(app).ok().map(|spaces| spaces.join(ORDEN_DIR));
        Self(own_folders(app).iter().chain(&kept).map(|one| Rooted::of(one)).collect())
    }
    fn let_through(&self, path: &Path) -> bool {
        let path = Rooted::of(path);
        path.unread().is_none() && self.0.iter().all(|fence| path.clear_of(fence))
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
fn files_below(root: &Path, fences: &Fences) -> Result<Vec<String>, String> {
    let mut files = Vec::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in entries_of(&folder).map_err(|error| cannot("read", &folder, &error))? {
            let path = entry.path();
            let kind = entry.file_type().map_err(|error| cannot("read", &path, &error))?;
            if kind.is_file() {
                files.extend(below(root, &path).map(slashed));
            } else if kind.is_dir() && fences.let_through(&path) {
                folders.push(path);
            }
        }
    }
    files.sort_unstable();
    Ok(files)
}
#[tauri::command]
pub async fn dropped_files(app: AppHandle, path: String) -> Result<Option<Vec<String>>, String> {
    orden_base::lane::off_the_runtime(move || {
        let (root, fences) =
            handed_here(&app, &path).ok_or_else(|| format!("{path} was not dropped here"))?;
        if root.is_dir() {
            files_below(&root, &fences).map(Some)
        } else {
            Ok(None)
        }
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
    use super::{files_below, handed, path_key, Fences, Rooted};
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
        for at in
            ["Trip/a.md", "Trip/deep/b.png", "Trip/own/key", "Else/c.md", "one.pdf", "two.pdf"]
        {
            put(at);
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(home.join("Else"), home.join("Trip/out")).expect("a link");
        let held = Mutex::new(["Trip", "one.pdf"].map(|one| path_key(&home.join(one))).into());
        let fences = || Fences(vec![Rooted::of(&home.join("Trip/own"))]);
        let reads = |at: &str| handed(&held, fences, &home.join(at).to_string_lossy()).is_some();
        for at in ["Trip", "Trip/a.md", "Trip/deep/b.png", "Trip/none.md", "one.pdf"] {
            assert!(reads(at), "{at}");
        }
        for at in ["", "Else/c.md", "two.pdf", "Trip/own/key", "Trip/../two.pdf"] {
            assert!(!reads(at), "{at}");
        }
        #[cfg(unix)]
        assert!(!reads("Trip/out/c.md"));
        assert!(handed(&held, || unreachable!("the disk was asked"), "//host/share").is_none());
        let listed = files_below(&home.join("Trip"), &fences()).expect("a listing");
        assert_eq!(listed, ["a.md", "deep/b.png"]);
    }
}
