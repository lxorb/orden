use std::path::{Path, PathBuf};
use tauri::AppHandle;

use orden_base::paths::{at_most, data_dir, lies, Place, MOST_PICTURE};
use orden_base::real::{real_inside, real_spelling};

const WORK_FOLDERS: [&str; 2] = ["opencode", "ai"];
const PICTURES: [&str; 9] = ["png", "apng", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"];
#[tauri::command(async)]
pub fn agent_work_picture(app: AppHandle, target: String) -> Result<tauri::ipc::Response, String> {
    let local = data_dir(&app)?;
    let roots: Vec<PathBuf> = WORK_FOLDERS.iter().map(|one| local.join(one)).collect();
    let found = work_picture(&roots, &target)
        .ok_or_else(|| format!("{target} is not a picture in an agent's working folder"))?;
    let Some(bytes) = at_most(&found, MOST_PICTURE)? else {
        return Err(format!("{target} is larger than 24 MB"));
    };
    Ok(tauri::ipc::Response::new(bytes))
}
fn is_picture(path: &Path) -> bool {
    path.extension()
        .and_then(|one| one.to_str())
        .is_some_and(|one| PICTURES.contains(&one.to_ascii_lowercase().as_str()))
}
pub fn work_picture(roots: &[PathBuf], target: &str) -> Option<PathBuf> {
    let asked = Path::new(target.trim());
    if !is_picture(asked) {
        return None;
    }
    let name = asked.file_name()?;
    for root in roots {
        let Some(within) = real_spelling(root) else {
            continue;
        };
        let candidates = if asked.has_root() {
            vec![asked.to_path_buf()]
        } else {
            vec![root.join(asked), root.join("assets").join(name), root.join(name)]
        };
        let named_inside = |one: &PathBuf| {
            [root, &within].into_iter().any(|root| match lies(root, one) {
                Place::In => true,
                Place::Out | Place::Unsure => false,
            })
        };
        let found = candidates
            .into_iter()
            .filter(named_inside)
            .filter_map(|one| real_inside(root, &one))
            .find(|real| real.is_file() && is_picture(real));
        if found.is_some() {
            return found;
        }
    }
    None
}
#[cfg(test)]
mod tests {
    use super::work_picture;
    use std::fs;

    #[test]
    fn a_picture_an_agent_wrote_in_its_own_folder_is_found_and_nothing_outside_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let work = dir.path().join("opencode");
        fs::create_dir_all(work.join("assets")).expect("the agent's folder");
        orden_base::paths::put(work.join("assets").join("plot.png"), [0x89, b'P', b'N', b'G'])
            .expect("a picture");
        orden_base::paths::put(work.join("notes.txt"), "words").expect("a text file");
        orden_base::paths::put(dir.path().join("secret.png"), [1])
            .expect("a picture beside the folder");
        let roots = vec![work.clone(), dir.path().join("ai")];
        let found = work_picture(&roots, "assets/plot.png").expect("found by its relative path");
        assert!(found.ends_with("assets/plot.png"));
        assert!(work_picture(&roots, "plot.png").is_some(), "found by its name in assets");
        let absolute = work.join("assets").join("plot.png");
        assert!(work_picture(&roots, &absolute.to_string_lossy()).is_some());
        assert!(work_picture(&roots, "../secret.png").is_none(), "nothing above the folder");
        let outside = dir.path().join("secret.png");
        assert!(work_picture(&roots, &outside.to_string_lossy()).is_none());
        assert!(work_picture(&roots, "notes.txt").is_none(), "only pictures");
        assert!(work_picture(&roots, "assets/missing.png").is_none());
    }
    #[cfg(unix)]
    #[test]
    fn a_picture_named_outside_the_folder_is_never_looked_up() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let work = dir.path().join("opencode");
        fs::create_dir_all(&work).expect("the agent's folder");
        orden_base::paths::put(work.join("plot.png"), [1]).expect("a picture");
        std::os::unix::fs::symlink(&work, dir.path().join("door")).expect("a way in from outside");
        let through = dir.path().join("door").join("plot.png");
        assert!(through.is_file());
        assert_eq!(work_picture(&[work], &through.to_string_lossy()), None);
    }
}
