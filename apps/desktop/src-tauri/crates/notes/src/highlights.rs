use std::fs;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use orden_base::paths::{
    cannot, highlights_of, if_there, in_spaces, is_pdf, opened_file, unless_missing, write_in_place,
};
use orden_base::trees::trees_of;

const LIMIT: u64 = 8 * 1024 * 1024;
pub(crate) fn sidecar_of(pdf: &Path) -> Result<PathBuf, String> {
    if !is_pdf(pdf) {
        return Err(format!("{} is not a PDF", pdf.display()));
    }
    Ok(highlights_of(pdf))
}
pub(crate) fn read_sidecar(target: &Path) -> Result<String, String> {
    let unread = |error: std::io::Error| cannot("read", target, &error);
    let Some(file) = if_there(opened_file(target)).map_err(unread)? else {
        return Ok(String::new());
    };
    if file.metadata().map_err(unread)?.len() > LIMIT {
        return Err(format!("{} holds too much", target.display()));
    }
    std::io::read_to_string(file).map_err(unread)
}
pub(crate) fn write_sidecar(target: &Path, content: &str) -> Result<(), String> {
    if content.len() > usize::try_from(LIMIT).unwrap_or(usize::MAX) {
        return Err(format!("{} would hold too much", target.display()));
    }
    if content.is_empty() {
        return unless_missing(fs::remove_file(target))
            .map_err(|error| cannot("delete", target, &error));
    }
    write_in_place(target, content.as_bytes())
}
#[tauri::command(async)]
pub fn read_highlights(app: AppHandle, path: String) -> Result<String, String> {
    read_sidecar(&sidecar_of(&in_spaces(&app, &path)?)?)
}
#[tauri::command]
pub async fn write_highlights(app: AppHandle, path: String, content: String) -> Result<(), String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<(), String> {
            write_sidecar(&sidecar_of(&in_spaces(&app, &path)?)?, &content)
        })
        .await
}
#[cfg(test)]
mod tests {
    use super::{read_sidecar, sidecar_of, write_sidecar, LIMIT};

    #[test]
    fn marks_too_large_to_read_back_are_refused_on_the_way_in() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = sidecar_of(&dir.path().join("paper.pdf")).expect("a sidecar path");
        let too_much = "x".repeat(usize::try_from(LIMIT).unwrap_or(usize::MAX) + 1);
        assert!(write_sidecar(&target, &too_much).is_err());
        assert!(!target.exists(), "and nothing was written");
        write_sidecar(&target, "{}").expect("the write");
        assert_eq!(read_sidecar(&target), Ok("{}".to_string()));
    }
    #[cfg(unix)]
    #[test]
    fn only_marks_that_are_not_there_read_as_none() {
        let dir = tempfile::tempdir().expect("a temp folder");
        assert_eq!(read_sidecar(&dir.path().join("gone/paper.json")), Ok(String::new()));
        let file = dir.path().join("file");
        orden_base::paths::put(&file, "a file, not a folder").expect("a file");
        assert!(read_sidecar(&file.join("paper.json")).is_err());
    }
    #[test]
    fn a_sidecar_too_large_to_be_one_is_refused() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = sidecar_of(&dir.path().join("paper.pdf")).expect("a sidecar path");
        let big = vec![b'x'; usize::try_from(LIMIT).unwrap_or(usize::MAX) + 1];
        orden_base::paths::put(&target, big).expect("something far too big");
        assert!(read_sidecar(&target).is_err());
    }
}
