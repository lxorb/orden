use std::fs;
use std::path::{Path, PathBuf};

use tauri::AppHandle;

use super::bin::{self, Stays, Ticket};
use super::jobs::Failed;
use super::listing::{asked, touches};
use super::reach::Use;

pub(super) fn bad_name(name: &str) -> Option<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return Some("a name has to say something".to_owned());
    }
    if name.contains('/') || (cfg!(windows) && name.contains(['\\', ':'])) || name.contains('\0') {
        return Some(format!("{name} is more than one name"));
    }
    None
}
#[tauri::command]
pub async fn explorer_make(
    app: AppHandle,
    folder: String,
    name: String,
    file: bool,
) -> Result<String, String> {
    orden_base::lane::off_the_runtime(move || -> Result<String, String> {
        if let Some(why) = bad_name(&name) {
            return Err(why);
        }
        let folder = asked(&app, &folder, Use::Into)?;
        made(&folder, &name, file, &touches(&app)).map(|path| path.display().to_string())
    })
    .await
}
fn made(
    folder: &Path,
    name: &str,
    file: bool,
    may: &dyn Fn(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let path = folder.join(name.trim());
    may(&path)?;
    orden_base::paths::claimed(&path, file.then_some(&[][..]), |_| false)
}
#[tauri::command]
pub async fn explorer_write(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let (said, bytes): (Written, _) =
        orden_base::sent::raw_sent(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    orden_base::lane::off_the_runtime(move || {
        let folder = asked(&app, &said.folder, Use::Into)?;
        wrote(&folder, &said, &bytes, &touches(&app)).map(|path| path.display().to_string())
    })
    .await
}
#[derive(serde::Deserialize)]
struct Written {
    folder: String,
    under: String,
    #[serde(default)]
    more: bool,
    #[serde(default)]
    fresh: bool,
}
fn wrote(
    folder: &Path,
    said: &Written,
    bytes: &[u8],
    may: &dyn Fn(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let path = placed(folder, &said.under)?;
    may(&path)?;
    if said.fresh {
        if let Some((top, _)) = said.under.split_once('/') {
            let top = folder.join(top);
            fs::create_dir(&top).map_err(|why| format!("{}: {why}", top.display()))?;
        }
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|why| format!("{}: {why}", parent.display()))?;
    }
    let opened = if said.more {
        fs::OpenOptions::new().append(true).open(&path)
    } else {
        fs::File::create_new(&path)
    };
    let mut file = opened.map_err(|why| format!("{}: {why}", path.display()))?;
    std::io::Write::write_all(&mut file, bytes)
        .map_err(|why| format!("{}: {why}", path.display()))?;
    Ok(path)
}
pub(super) fn placed(folder: &Path, under: &str) -> Result<PathBuf, String> {
    let steps: Vec<&str> = under.split('/').collect();
    if steps.iter().any(|step| bad_name(step).is_some()) {
        return Err(format!("{under} is not a place in a folder"));
    }
    Ok(steps.iter().fold(folder.to_path_buf(), |path, step| path.join(step)))
}
#[tauri::command]
pub async fn explorer_rename(app: AppHandle, path: String, name: String) -> Result<String, String> {
    orden_base::lane::off_the_runtime(move || -> Result<String, String> {
        if let Some(why) = bad_name(&name) {
            return Err(why);
        }
        let from = asked(&app, &path, Use::Change)?;
        renamed(&from, &name, &touches(&app)).map(|to| to.display().to_string())
    })
    .await
}
fn renamed(
    from: &Path,
    name: &str,
    may: &dyn Fn(&Path) -> Result<(), String>,
) -> Result<PathBuf, String> {
    let to = from
        .parent()
        .map(|folder| folder.join(name.trim()))
        .ok_or_else(|| format!("{} has no folder", from.display()))?;
    may(&to)?;
    let taken = fs::symlink_metadata(&to).is_ok();
    if taken && !orden_base::paths::same_entry(from, &to) {
        return Err(format!("{} is there already", to.display()));
    }
    if taken {
        orden_base::carry::respell(from, &to)?;
    } else {
        orden_base::carry::rename_new(from, &to)
            .map_err(|why| format!("{}: {why}", from.display()))?;
    }
    Ok(to)
}
#[tauri::command]
pub async fn explorer_trash(app: AppHandle, paths: Vec<String>) -> Result<Vec<Ticket>, Trashing> {
    orden_base::lane::off_the_runtime(move || {
        trashed_each(&paths, |one| bin::trash(&asked(&app, one, Use::Change)?))
    })
    .await
}
fn trashed_each(
    paths: &[String],
    trash: impl Fn(&str) -> Result<Ticket, Stays>,
) -> Result<Vec<Ticket>, Trashing> {
    let mut out = Trashing::default();
    for one in paths {
        match trash(one) {
            Ok(ticket) => out.went.push(ticket),
            Err(Stays { why, binless }) => {
                out.failed.push(Failed { path: one.clone(), why });
                out.binless.extend(binless.then(|| one.clone()));
            }
        }
    }
    if out.failed.is_empty() {
        Ok(out.went)
    } else {
        Err(out)
    }
}
#[derive(serde::Serialize, Debug, Default)]
pub struct Trashing {
    pub went: Vec<Ticket>,
    pub failed: Vec<Failed>,
    pub binless: Vec<String>,
}
#[tauri::command]
pub async fn explorer_untrash(app: AppHandle, tickets: Vec<Ticket>) -> Vec<String> {
    orden_base::lane::off_the_runtime(move || -> Vec<String> {
        tickets
            .iter()
            .filter(|ticket| asked(&app, &ticket.path, Use::Change).is_ok())
            .filter_map(|ticket| bin::untrash(ticket).ok())
            .map(|path| path.display().to_string())
            .collect()
    })
    .await
}
#[tauri::command]
pub async fn explorer_delete(app: AppHandle, paths: Vec<String>) -> Result<(), Vec<Failed>> {
    orden_base::lane::off_the_runtime(move || -> Result<(), Vec<Failed>> {
        let judged: Vec<PathBuf> = paths
            .iter()
            .map(|one| {
                asked(&app, one, Use::Change).map_err(|why| vec![Failed { path: one.clone(), why }])
            })
            .collect::<Result<_, _>>()?;
        let failed = gone_each(&judged);
        if failed.is_empty() {
            Ok(())
        } else {
            Err(failed)
        }
    })
    .await
}
fn gone_each(paths: &[PathBuf]) -> Vec<Failed> {
    paths
        .iter()
        .filter_map(|path| {
            gone(path).err().map(|why| Failed { path: path.display().to_string(), why })
        })
        .collect()
}
fn gone(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|why| format!("{}: {why}", path.display()))?;
    let done = if meta.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) };
    done.map_err(|why| format!("{}: {why}", path.display()))
}
#[cfg(test)]
mod tests {
    use super::super::reach::{fenced_tree, judged, touched, Explored, Use};
    use super::{bad_name, gone_each, made, renamed, trashed_each, wrote, Stays, Ticket, Written};
    use std::fs;
    use std::path::Path;

    #[test]
    fn trashing_several_goes_past_one_that_will_not_go_and_names_it() {
        let paths: Vec<String> =
            ["/a/one.txt", "/a/locked.txt", "/nas/a.txt", "/a/two.txt"].map(str::to_owned).to_vec();
        let stopped = trashed_each(&paths, |one| {
            if one.ends_with("locked.txt") {
                Err(format!("{one}: in use").into())
            } else if one.starts_with("/nas") {
                Err(Stays { why: format!("{one}: no bin"), binless: true })
            } else {
                Ok(Ticket { path: one.to_owned(), back: one.to_owned(), at: 1 })
            }
        })
        .expect_err("one stayed");
        let went: Vec<&str> = stopped.went.iter().map(|one| one.path.as_str()).collect();
        assert_eq!(went, ["/a/one.txt", "/a/two.txt"]);
        let why: Vec<&str> = stopped.failed.iter().map(|one| one.why.as_str()).collect();
        assert_eq!(why, ["/a/locked.txt: in use", "/nas/a.txt: no bin"]);
        assert_eq!(stopped.failed[0].path, "/a/locked.txt");
        assert_eq!(stopped.binless, ["/nas/a.txt"]);
        let all = trashed_each(&paths, |one| {
            Ok(Ticket { path: one.to_owned(), back: one.to_owned(), at: 1 })
        })
        .expect("all went");
        assert_eq!(all.len(), 4);
    }
    #[test]
    fn deleting_several_goes_past_one_that_will_not_go_and_names_it() {
        let dir = tempfile::tempdir().expect("a folder");
        let one = dir.path().join("one.txt");
        let missing = dir.path().join("missing.txt");
        let folder = dir.path().join("folder");
        orden_base::paths::put(&one, "1").expect("one");
        fs::create_dir(&folder).expect("a folder");
        orden_base::paths::put(folder.join("inside.txt"), "in").expect("inside");
        let failed = gone_each(&[one.clone(), missing.clone(), folder.clone()]);
        assert!(fs::symlink_metadata(&one).is_err());
        assert!(fs::symlink_metadata(&folder).is_err());
        assert_eq!(failed.len(), 1);
        assert_eq!(failed[0].path, missing.display().to_string());
        assert!(failed[0].why.starts_with(&missing.display().to_string()));
        assert!(gone_each(&[]).is_empty());
    }
    #[test]
    fn a_dropped_folder_is_made_new_and_never_written_into_one_already_there() {
        let dir = tempfile::tempdir().expect("a folder");
        let mine = dir.path().join("Photos");
        fs::create_dir(&mine).expect("a folder of one's own");
        orden_base::paths::put(mine.join("a.png"), "mine").expect("a picture");
        let said = |under: &str, fresh: bool| Written {
            folder: String::new(),
            under: under.to_owned(),
            more: false,
            fresh,
        };
        let any = |_: &Path| Ok::<(), String>(());
        assert!(wrote(dir.path(), &said("Photos/b.png", true), b"new", &any).is_err());
        assert!(!mine.join("b.png").exists());
        assert!(wrote(dir.path(), &said("Photos.png", true), b"new", &any).is_ok());
        assert!(wrote(dir.path(), &said("Photos.png", true), b"again", &any).is_err());
        wrote(dir.path(), &said("Photos 2/b.png", true), b"new", &any).expect("a new folder");
        wrote(dir.path(), &said("Photos 2/c.png", false), b"new", &any).expect("into it");
        assert!(dir.path().join("Photos 2").join("c.png").is_file());
        assert_eq!(fs::read_to_string(mine.join("a.png")).expect("kept"), "mine");
    }
    #[test]
    fn a_drop_never_writes_through_a_shown_folder_into_a_space_or_orden_s_own() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, fences) = fenced_tree(dir.path());
        let may = |to: &Path| touched(&fences, &orden_base::paths::real, to);
        let documents = root.join("Documents");
        for (under, more) in
            [("Orden/Work/new.md", false), ("Orden/Work/plan.md", true), ("Orden/Else/a.md", false)]
        {
            let why = wrote(&documents, &said(under, more), b"in", &may).expect_err(under);
            assert!(why.contains("is in your spaces"), "{why}");
        }
        let space = documents.join("Orden");
        assert!(!space.join("Work").join("new.md").exists());
        assert!(!space.join("Else").exists());
        assert_eq!(fs::read_to_string(space.join("Work").join("plan.md")).expect("kept"), "plan");
        let own = wrote(&root, &said(".config/orden/grants.json", false), b"in", &may);
        assert!(own.expect_err("orden's own").contains("Orden's own folder"));
        wrote(&documents, &said("Letters/a.txt", false), b"in", &may).expect("beside the spaces");
    }
    fn said(under: &str, more: bool) -> Written {
        Written { folder: String::new(), under: under.to_owned(), more, fresh: false }
    }
    #[cfg(windows)]
    #[test]
    fn a_name_shaped_like_a_short_alias_never_slips_into_a_space() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, fences) = fenced_tree(dir.path());
        let may = |to: &Path| touched(&fences, &orden_base::paths::real, to);
        let documents = root.join("Documents");
        for under in ["Orden/Work/A~1.md", "Orden/NEW~1/x.md", "Orden/.orden/K~1.md"] {
            let why = wrote(&documents, &said(under, false), b"in", &may).expect_err(under);
            assert!(why.ends_with("is not a file name"), "{why}");
        }
        let space = documents.join("Orden");
        assert!(!space.join("Work").join("A~1.md").exists());
        assert!(!space.join("NEW~1").exists());
        assert!(made(&space, "A~1.md", true, &may).is_err());
        assert!(!space.join("A~1.md").exists());
    }
    #[test]
    fn nothing_is_written_while_the_spaces_folder_is_not_known() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, mut fences) = fenced_tree(dir.path());
        fences.spaces = None;
        let may = |to: &Path| touched(&fences, &orden_base::paths::real, to);
        let why = wrote(&root, &said("Letters/a.txt", false), b"in", &may).expect_err("unknown");
        assert!(why.ends_with("the spaces folder is not decided yet"), "{why}");
        assert!(made(&root, "Letters", false, &may).is_err());
        assert!(!root.join("Letters").exists());
    }
    #[test]
    fn a_made_or_renamed_name_never_is_the_spaces_folder_or_in_a_space() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, fences) = fenced_tree(dir.path());
        let may = |to: &Path| touched(&fences, &orden_base::paths::real, to);
        let documents = root.join("Documents");
        let work = documents.join("Orden").join("Work");
        for (folder, name) in [(&documents, "Orden"), (&work, "new.md")] {
            let why = made(folder, name, true, &may).expect_err(name);
            assert!(why.contains("is in your spaces"), "{why}");
        }
        assert!(!documents.join("Orden 2").exists());
        assert!(!work.join("new.md").exists());
        let letters = documents.join("Letters");
        orden_base::paths::put(&letters, "letters").expect("a file to rename");
        let why = renamed(&letters, "Orden", &may).expect_err("onto the spaces");
        assert!(why.contains("is in your spaces"), "{why}");
        assert_eq!(fs::read_to_string(&letters).expect("kept"), "letters");
        made(&documents, "Plans", false, &may).expect("beside the spaces");
        renamed(&letters, "Old letters", &may).expect("beside the spaces");
        assert!(documents.join("Plans").is_dir() && documents.join("Old letters").is_file());
    }
    #[test]
    fn nothing_is_binned_in_a_space_above_the_spaces_or_through_a_link_into_one() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, fences) = fenced_tree(dir.path());
        let seen = Explored::default();
        let trash = |path: &Path| {
            seen.saw(path.parent().expect("a folder"));
            let asked = path.display().to_string();
            judged(&fences, &|one| seen.seen(one), &orden_base::paths::real, &asked, Use::Change)
        };
        let (documents, desktop) = (root.join("Documents"), root.join("Desktop"));
        let work = documents.join("Orden").join("Work");
        fs::create_dir_all(&desktop).expect("a desktop");
        for refused in [work.join("plan.md"), work.clone(), documents, root.join(".config")] {
            assert!(trash(&refused).is_err(), "{}", refused.display());
        }
        trash(&desktop.join("a.txt")).expect("a file beside the spaces");
        if orden_base::paths::link_to(&work, &desktop.join("work")) {
            assert!(trash(&desktop.join("work").join("plan.md")).is_err());
        }
    }
    #[test]
    fn a_dropped_file_lands_under_the_folder_and_nowhere_else() {
        let folder = std::path::Path::new("/a/b");
        assert_eq!(
            super::placed(folder, "Photos/2026/x.png").expect("placed"),
            folder.join("Photos").join("2026").join("x.png")
        );
        for bad in ["../x", "a/../../x", "/x", "a//b", "a/./b"] {
            assert!(super::placed(folder, bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn a_name_is_one_name() {
        for bad in ["", "  ", ".", "..", "a/b", "a\0b"] {
            assert!(bad_name(bad).is_some(), "{bad:?}");
        }
        for good in ["Plan.md", ".config", "Photos 2026", "a..b"] {
            assert!(bad_name(good).is_none(), "{good:?}");
        }
    }
    #[test]
    fn a_rename_never_lands_on_another_file() {
        let dir = tempfile::tempdir().expect("a folder");
        let (one, other) = (dir.path().join("one.txt"), dir.path().join("other.txt"));
        orden_base::paths::put(&one, "1").expect("one");
        orden_base::paths::put(&other, "2").expect("other");
        let any = |_: &Path| Ok::<(), String>(());
        assert!(renamed(&one, "other.txt", &any).is_err());
        assert_eq!(fs::read_to_string(&other).expect("other"), "2");
        let third = dir.path().join("third.txt");
        assert_eq!(renamed(&one, "third.txt", &any), Ok(third.clone()));
        assert!(third.is_file() && !one.exists());
    }
    #[test]
    fn a_name_changes_only_its_case() {
        let dir = tempfile::tempdir().expect("a folder");
        let any = |_: &Path| Ok::<(), String>(());
        orden_base::paths::put(dir.path().join("one.txt"), "1").expect("a file");
        fs::create_dir(dir.path().join("letters")).expect("a folder in it");
        renamed(&dir.path().join("one.txt"), "One.txt", &any).expect("the file");
        renamed(&dir.path().join("letters"), "Letters", &any).expect("the folder");
        let mut names: Vec<_> = fs::read_dir(dir.path())
            .expect("the folder")
            .map(|one| one.expect("an entry").file_name())
            .collect();
        names.sort();
        assert_eq!(names, ["Letters", "One.txt"]);
    }
    #[cfg(unix)]
    #[test]
    fn a_link_goes_and_what_it_leads_to_stays() {
        use super::gone;

        let dir = tempfile::tempdir().expect("a folder");
        let real = dir.path().join("real");
        fs::create_dir(&real).expect("a folder");
        orden_base::paths::put(real.join("kept.txt"), "kept").expect("a file");
        let link = dir.path().join("link");
        std::os::unix::fs::symlink(&real, &link).expect("a link");
        gone(&link).expect("gone");
        assert!(real.join("kept.txt").is_file());
        assert!(fs::symlink_metadata(&link).is_err());
    }
}
