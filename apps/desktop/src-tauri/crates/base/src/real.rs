use std::path::{Component, Path, PathBuf, Prefix};

use crate::paths::{lies, Place};

pub fn plain(path: &Path) -> PathBuf {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return path.to_path_buf();
    };
    let head = match prefix.kind() {
        Prefix::VerbatimDisk(drive) => format!("{}:", char::from(drive)),
        Prefix::VerbatimUNC(server, share) => {
            format!(r"\\{}\{}", server.to_string_lossy(), share.to_string_lossy())
        }
        _ => return path.to_path_buf(),
    };
    let mut out = PathBuf::from(head);
    out.push(std::path::MAIN_SEPARATOR_STR);
    out.extend(parts.filter(|part| !matches!(part, Component::RootDir)));
    out
}
pub fn real_spelling(path: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(path).ok().map(|found| plain(&found))
}
pub fn real_inside(root: &Path, path: &Path) -> Option<PathBuf> {
    let root = real_spelling(root)?;
    let real = real_spelling(path)?;
    match lies(&root, &real) {
        Place::In => Some(real),
        Place::Out | Place::Unsure => None,
    }
}
#[derive(serde::Serialize, Debug, PartialEq, Eq)]
pub struct Held {
    pub root: Option<PathBuf>,
    pub written: Option<PathBuf>,
    pub path: PathBuf,
}
pub fn space_roots(spaces: &Path) -> Result<Vec<PathBuf>, String> {
    let entries =
        std::fs::read_dir(spaces).map_err(|error| crate::paths::cannot("read", spaces, &error))?;
    Ok(entries
        .flatten()
        .filter(|entry| !entry.file_name().to_string_lossy().starts_with('.'))
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect())
}
pub fn held_at(path: &Path, spaces: &Path, roots: &[PathBuf]) -> Option<Held> {
    let real = real_spelling(path)?;
    let written = roots
        .iter()
        .filter(|root| match lies(root, path) {
            Place::In => true,
            Place::Out | Place::Unsure => false,
        })
        .max_by_key(|root| root.components().count())
        .cloned();
    let holders: Vec<_> = roots
        .iter()
        .filter_map(|root| {
            let real_root = real_spelling(root)?;
            let rest = crate::paths::below(&real_root, &real)?;
            Some((root, real_root.components().count(), rest))
        })
        .collect();
    let holding =
        holders.iter().find(|(root, _, _)| written.as_ref() == Some(*root)).or_else(|| {
            holders.iter().max_by(|one, other| one.1.cmp(&other.1).then(other.0.cmp(one.0)))
        });
    let in_spaces =
        real_spelling(spaces).is_some_and(|spaces| crate::paths::below(&spaces, &real).is_some());
    match holding {
        Some((root, _, rest)) => {
            Some(Held { root: Some((*root).clone()), written, path: root.join(rest) })
        }
        None if in_spaces => None,
        None => Some(Held { root: None, written, path: real }),
    }
}
