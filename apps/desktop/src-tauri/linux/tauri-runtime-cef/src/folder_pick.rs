use std::path::{Path, PathBuf};
use std::sync::Mutex;

static PICKED: Mutex<Vec<(String, PathBuf)>> = Mutex::new(Vec::new());

pub fn pick_folder_for(label: &str, folder: Option<&Path>) {
  let mut picked = PICKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
  picked.retain(|(one, _)| one != label);
  if let Some(folder) = folder {
    picked.push((label.to_owned(), folder.to_path_buf()));
  }
}

pub(crate) fn picked(label: &str) -> Option<PathBuf> {
  let mut picked = PICKED.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
  let at = picked.iter().position(|(one, _)| one == label)?;
  Some(picked.remove(at).1)
}

#[cfg(test)]
mod tests {
  use super::{pick_folder_for, picked};
  use std::path::Path;

  #[test]
  fn a_folder_is_picked_once_for_its_own_page_only() {
    pick_folder_for("page-a", Some(Path::new("/x/one")));
    pick_folder_for("page-a", Some(Path::new("/x/two")));
    assert_eq!(picked("page-b"), None);
    assert_eq!(picked("page-a").as_deref(), Some(Path::new("/x/two")));
    assert_eq!(picked("page-a"), None);
    pick_folder_for("page-c", Some(Path::new("/x/three")));
    pick_folder_for("page-c", None);
    assert_eq!(picked("page-c"), None);
  }
}
