use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use crate::space_watch::identity::drive_identity;
use orden_base::clock;
use orden_base::mark::{look, FileMark};
use orden_base::paths::{
    cannot, held_paper, is_base, is_canvas, is_chat, is_html, is_markdown, is_pages, is_pdf,
    is_shortcut, is_term, lies_in, paper_of, space_root, spaces_dir, walked_in_spaces, Seen,
    MAX_DEPTH,
};

pub const MAX_ENTRIES: usize = 100_000;
#[derive(Serialize)]
#[allow(clippy::struct_excessive_bools)]
pub struct Entry {
    name: String,
    pub(crate) path: String,
    pub(crate) is_dir: bool,
    modified: u64,
    created: u64,
    pub(crate) children: Vec<Entry>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    evicted: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub(crate) unlisted: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    paper: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    drive: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mark: Option<FileMark>,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct TreeOptions {
    pub show_hidden: bool,
    pub papers: bool,
    pub every: bool,
    pub without: Vec<String>,
}
pub(crate) fn written_here(path: &Path) -> bool {
    [is_markdown, is_canvas, is_pages, is_base, is_chat, is_term, is_shortcut]
        .iter()
        .any(|is| is(path))
}
#[tauri::command(async)]
pub fn read_tree(
    app: AppHandle,
    root: String,
    options: Option<TreeOptions>,
) -> Result<Entry, String> {
    let spaces = spaces_dir(&app)?;
    let path = walked_in_spaces(&app, &root)?;
    let space = space_root(&spaces, &path).unwrap_or_else(|| path.clone());
    tree_at(&space, &path, &options.unwrap_or_default(), MAX_ENTRIES)
}
pub(crate) fn tree_at(
    space: &Path,
    path: &Path,
    options: &TreeOptions,
    most: usize,
) -> Result<Entry, String> {
    if !path.is_dir() {
        return Err("root is not a directory".into());
    }
    let space = fs::canonicalize(space).map_err(|error| cannot("resolve", space, &error))?;
    let mut left = most;
    let tree = walk(&space, path, options, 0, &mut Seen::default(), &mut left);
    orden_base::trace::mark(&format!("tree walked: {} entries", most - left));
    tree
}
fn walk(
    space: &Path,
    path: &Path,
    options: &TreeOptions,
    depth: usize,
    seen: &mut Seen,
    left: &mut usize,
) -> Result<Entry, String> {
    let mut children = Vec::new();
    let mut unlisted = true;
    if depth < MAX_DEPTH && seen.first_time(path) {
        if let Ok(entries) = fs::read_dir(path) {
            unlisted = false;
            for entry in entries {
                let Ok(entry) = entry else {
                    unlisted = true;
                    break;
                };
                let (child, name, evicted) = named(&entry);
                if name.starts_with('.') && !options.show_hidden {
                    continue;
                }
                if evicted && child.exists() {
                    continue;
                }
                let listing = entry.file_type().ok();
                let directory = !evicted
                    && match listing {
                        Some(kind) if kind.is_symlink() => child.is_dir(),
                        Some(kind) => kind.is_dir(),
                        None => child.is_dir(),
                    };
                if directory && options.without.contains(&name.to_lowercase()) {
                    continue;
                }
                if directory {
                    room(left)?;
                    children.push(if in_the_space(space, &child) {
                        walk(space, &child, options, depth + 1, seen, left)?
                    } else {
                        Entry { unlisted: true, ..folder(&child, name) }
                    });
                } else if options.every
                    || ((written_here(&child) || is_pdf(&child) || is_html(&child))
                        && (options.papers || !held_paper(&child)))
                {
                    room(left)?;
                    let meta = entry.metadata().ok();
                    #[cfg(target_os = "macos")]
                    let dataless = meta.as_ref().is_some_and(crate::notes::icloud::is_dataless);
                    #[cfg(not(target_os = "macos"))]
                    let dataless = false;
                    let mut one = listed(&child, name, false, meta);
                    one.evicted = evicted || dataless;
                    one.mark =
                        is_pdf(&child).then(|| look(&child).ok()).flatten().map(|pdf| pdf.mark);
                    one.paper = is_pages(&child) && paper_of(&child).is_file();
                    children.push(one);
                }
            }
        }
    }
    sort_children(&mut children);
    let mut here = folder(
        path,
        path.file_name().map_or_else(
            || path.to_string_lossy().to_string(),
            |name| name.to_string_lossy().to_string(),
        ),
    );
    here.children = children;
    here.unlisted = unlisted;
    here.drive = drive_identity(path);
    Ok(here)
}
fn named(entry: &fs::DirEntry) -> (PathBuf, String, bool) {
    let child = entry.path();
    let name = entry.file_name().to_string_lossy().to_string();
    #[cfg(target_os = "macos")]
    if let Some(real) = crate::notes::icloud::evicted_name(&name) {
        return (child.with_file_name(real), real.to_string(), true);
    }
    (child, name, false)
}
fn folder(path: &Path, name: String) -> Entry {
    listed(path, name, true, fs::metadata(path).ok())
}
fn listed(path: &Path, name: String, is_dir: bool, meta: Option<fs::Metadata>) -> Entry {
    Entry {
        name,
        path: path.to_string_lossy().to_string(),
        is_dir,
        modified: clock::of(meta.as_ref().and_then(|one| one.modified().ok())),
        created: clock::of(meta.as_ref().and_then(|one| one.created().ok())),
        children: Vec::new(),
        evicted: false,
        unlisted: false,
        paper: false,
        drive: None,
        mark: None,
    }
}
fn room(left: &mut usize) -> Result<(), String> {
    *left = left
        .checked_sub(1)
        .ok_or_else(|| format!("this space holds more than {MAX_ENTRIES} notes and folders"))?;
    Ok(())
}
fn in_the_space(space: &Path, child: &Path) -> bool {
    fs::canonicalize(child).is_ok_and(|real| lies_in(space, &real))
}
fn sort_children(children: &mut [Entry]) {
    children.sort_by_cached_key(|entry| (!entry.is_dir, entry.name.to_lowercase()));
}
#[cfg(test)]
mod tests {
    use super::{tree_at, Entry, TreeOptions, MAX_ENTRIES};
    use orden_base::paths::link_to;
    use std::path::Path;

    fn read(here: &Path, options: &TreeOptions) -> Entry {
        tree_at(here, here, options, MAX_ENTRIES).expect("a tree")
    }
    fn names(entries: &[Entry]) -> Vec<&str> {
        entries.iter().map(|one| one.name.as_str()).collect()
    }
    fn options() -> TreeOptions {
        TreeOptions::default()
    }
    #[test]
    fn a_folder_already_read_is_read_as_empty() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let inner = here.join("Notes");
        std::fs::create_dir_all(&inner).expect("a folder");
        orden_base::paths::put(inner.join("Idea.md"), "").expect("a note");
        link_to(here, &inner.join("up"));
        link_to(here, &inner.join("over"));
        let top = read(here, &options());
        assert_eq!(names(&top.children), ["Notes"]);
        let notes = &top.children[0];
        assert_eq!(names(&notes.children), ["over", "up", "Idea.md"]);
        for link in notes.children.iter().filter(|child| child.is_dir) {
            assert!(link.children.is_empty(), "{} was read twice", link.name);
        }
    }
    #[test]
    fn a_link_out_of_the_space_is_not_read() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let space = dir.path().join("Space");
        let elsewhere = dir.path().join("Elsewhere");
        std::fs::create_dir_all(&space).expect("a space");
        std::fs::create_dir_all(elsewhere.join("Deeper")).expect("somewhere else");
        orden_base::paths::put(elsewhere.join("Elsewhere.md"), "")
            .expect("a note nobody asked for");
        orden_base::paths::put(space.join("Idea.md"), "").expect("a note");
        link_to(&elsewhere, &space.join("out"));
        let top = read(&space, &options());
        assert_eq!(names(&top.children), ["out", "Idea.md"]);
        let out = &top.children[0];
        assert!(out.is_dir, "a folder is what it is");
        assert!(out.children.is_empty(), "the walk left the space");
        assert!(out.unlisted, "a link out is not read into");
        assert!(!top.unlisted, "the space itself is read");
    }
    #[test]
    fn a_folder_past_the_depth_limit_says_it_was_not_read() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let mut deep = here.to_path_buf();
        for _ in 0..super::MAX_DEPTH {
            deep = deep.join("d");
        }
        std::fs::create_dir_all(&deep).expect("a deep folder");
        orden_base::paths::put(deep.join("Deep.md"), "").expect("a note past the limit");
        let mut last = read(here, &options());
        while let Some(next) = last.children.pop() {
            last = next;
        }
        assert!(last.children.is_empty(), "past the limit nothing is read");
        assert!(last.unlisted, "and the folder says so");
    }
    #[test]
    fn a_folder_linked_to_itself_still_finishes() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let inner = here.join("Notes");
        std::fs::create_dir_all(&inner).expect("a folder");
        link_to(&inner, &inner.join("itself"));
        let top = read(here, &options());
        let notes = &top.children[0];
        assert_eq!(names(&notes.children), ["itself"]);
        assert!(notes.children[0].children.is_empty(), "read twice");
        assert!(notes.children[0].unlisted, "and says it was not read again");
    }
    #[test]
    fn a_space_larger_than_the_tree_says_so() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        std::fs::create_dir_all(here.join("Reading")).expect("a folder");
        orden_base::paths::put(here.join("Reading").join("Deep.md"), "").expect("a nested note");
        orden_base::paths::put(here.join("Idea.md"), "").expect("a note");
        let whole = tree_at(here, here, &options(), 3).expect("a tree");
        assert_eq!(names(&whole.children), ["Reading", "Idea.md"]);
        let Err(refused) = tree_at(here, here, &options(), 2) else {
            panic!("a space larger than the tree was read anyway");
        };
        assert!(refused.contains("notes and folders"), "{refused}");
    }
    #[test]
    fn a_folder_left_out_takes_no_room() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        std::fs::create_dir_all(here.join(".Git").join("objects")).expect("a repository");
        orden_base::paths::put(here.join("Idea.md"), "").expect("a note");
        let options = TreeOptions { show_hidden: true, without: vec![".git".into()], ..options() };
        let whole = tree_at(here, here, &options, 1).expect("a tree");
        assert_eq!(names(&whole.children), ["Idea.md"]);
    }
}
