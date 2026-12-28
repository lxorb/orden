use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use tauri::ipc::Channel;
use tauri::AppHandle;

use crate::notes::words_of;
use crate::space_watch::{space_files, MOST_CHANGES};
use orden_base::lane::off_the_runtime;
use orden_base::mark::FileMark;
use orden_base::paths::{relative_to, walked_in_spaces};

const AT_ONCE: usize = 1 << 18;
#[derive(Serialize, Clone)]
pub struct SpaceFile {
    path: String,
    size: u64,
    mtime: u64,
    ctime: u64,
    mark: FileMark,
}
#[derive(Serialize, Clone, Default)]
pub struct FilesListing {
    files: Vec<SpaceFile>,
    away: Vec<String>,
    unread: bool,
    done: bool,
}
#[tauri::command]
pub async fn list_files(
    app: AppHandle,
    root: String,
    listing: Channel<FilesListing>,
) -> Result<(), String> {
    off_the_runtime(move || {
        listed_in(&walked_in_spaces(&app, &root)?, &mut |some| {
            listing.send(some).map_err(|error| error.to_string())
        })
    })
    .await
}
#[tauri::command]
pub async fn read_words(
    app: AppHandle,
    root: String,
    paths: Vec<String>,
) -> Result<Vec<Option<String>>, String> {
    off_the_runtime(move || {
        let dir = walked_in_spaces(&app, &root)?;
        Ok(words_in(&paths, |path| {
            words_of(&walked_in_spaces(&app, &inside(&dir, path)?.to_string_lossy())?)
        }))
    })
    .await
}
fn listed_in(
    dir: &Path,
    tell: &mut dyn FnMut(FilesListing) -> Result<(), String>,
) -> Result<(), String> {
    let mut walked = space_files(dir)?;
    walked.files.sort_by(|one, other| one.rel.cmp(&other.rel));
    let said = |rel: &Path| relative_to(dir, &dir.join(rel));
    for some in walked.files.chunks(MOST_CHANGES) {
        let files = some.iter().map(|one| SpaceFile {
            path: said(&one.rel),
            size: one.size,
            mtime: one.mtime,
            ctime: one.ctime,
            mark: one.mark.clone().unwrap_or_default(),
        });
        tell(FilesListing { files: files.collect(), ..FilesListing::default() })?;
    }
    let away = walked.links.iter().map(|rel| said(rel)).collect();
    tell(FilesListing { away, unread: walked.unread, done: true, ..FilesListing::default() })
}
fn inside(dir: &Path, path: &str) -> Result<PathBuf, String> {
    let rel = Path::new(path);
    let below = rel.components().all(|part| matches!(part, Component::Normal(_)));
    (below && !path.is_empty())
        .then(|| dir.join(rel))
        .ok_or_else(|| format!("{path} is not in this space"))
}
fn words_in(
    paths: &[String],
    read: impl Fn(&str) -> Result<String, String>,
) -> Vec<Option<String>> {
    let mut held = 0;
    let mut all = Vec::new();
    for path in paths {
        if held >= AT_ONCE {
            break;
        }
        let words = read(path).ok();
        held += words.as_ref().map_or(0, String::len);
        all.push(words);
    }
    all
}
#[cfg(test)]
mod tests {
    use super::{inside, listed_in, words_in, AT_ONCE};
    use std::path::Path;

    #[test]
    fn the_files_of_a_space_are_listed_in_order_with_what_leads_out_of_it_apart() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let put = |name: &str| {
            orden_base::paths::put(dir.path().join(name), b"words").expect("a file");
        };
        std::fs::create_dir(dir.path().join("Work")).expect("a folder");
        for name in ["b.md", "Work/a.md", "a.png", ".hidden.md"] {
            put(name);
        }
        let mut told = Vec::new();
        listed_in(dir.path(), &mut |some| {
            told.push(some);
            Ok(())
        })
        .expect("listed");
        let files: Vec<_> = told.iter().flat_map(|one| &one.files).collect();
        let paths: Vec<_> = files.iter().map(|one| one.path.as_str()).collect();
        assert_eq!(paths, ["Work/a.md", "a.png", "b.md"]);
        assert!(files.iter().all(|one| one.size == 5 && one.mtime > 0 && one.ctime > 0));
        assert!(files.iter().all(|one| !one.mark.said().is_empty()));
        assert_eq!(told.iter().map(|one| one.done).collect::<Vec<_>>(), [false, true]);
    }
    #[test]
    fn only_a_path_below_the_space_names_a_note_of_it() {
        let dir = Path::new("/spaces/Work");
        assert_eq!(inside(dir, "Deep/a.md"), Ok(dir.join("Deep/a.md")));
        for path in ["", "../Other/a.md", "Deep/../../a.md", "/etc/hosts", "."] {
            assert!(inside(dir, path).is_err(), "{path}");
        }
    }
    #[test]
    fn words_come_a_load_at_a_time_and_a_note_that_cannot_be_read_as_none() {
        let paths = ["a", "shut", "big", "b"].map(str::to_owned);
        let read = |path: &str| match path {
            "shut" => Err("shut".to_owned()),
            "big" => Ok("x".repeat(AT_ONCE)),
            _ => Ok(path.to_owned()),
        };
        let words = words_in(&paths, read);
        assert_eq!(words.len(), 3);
        assert_eq!((words[0].as_deref(), &words[1]), (Some("a"), &None));
        assert_eq!(words_in(&paths[3..], read), [Some("b".to_owned())]);
    }
}
