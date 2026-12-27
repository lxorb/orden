use std::fs;
use std::path::{Path, PathBuf};

use crate::paths::{below, write_atomically};

fn line_moved(line: &str, pairs: &[(PathBuf, PathBuf)]) -> Option<String> {
    pairs.iter().find_map(|(old, new)| {
        let rest = below(old, Path::new(line))?;
        let moved = if rest.as_os_str().is_empty() { new.clone() } else { new.join(rest) };
        Some(moved.to_string_lossy().into_owned())
    })
}
fn rebase_lines(file: &Path, pairs: &[(PathBuf, PathBuf)]) {
    let Ok(text) = fs::read_to_string(file) else {
        return;
    };
    let moved: Vec<String> = text
        .lines()
        .map(|line| line_moved(line.trim(), pairs).unwrap_or_else(|| line.to_owned()))
        .collect();
    let mut out = moved.join("\n");
    if text.ends_with('\n') {
        out.push('\n');
    }
    if out != text {
        let _ = write_atomically(file, out.as_bytes());
    }
}
pub fn rebase_spaces_home(home: &Path, pairs: &[(PathBuf, PathBuf)]) {
    let Ok(children) = fs::read_dir(home) else {
        return;
    };
    rebase_lines(&home.join(".retired"), pairs);
    for child in children.flatten() {
        let path = child.path();
        if path.is_dir() {
            rebase_lines(&path.join(".from"), pairs);
            rebase_lines(&path.join(".converting"), pairs);
        }
    }
}
