use std::path::{Path, PathBuf};
use std::sync::Mutex;

static PICKING: Mutex<Option<(String, Option<PathBuf>)>> = Mutex::new(None);

pub fn pick_folder_for(label: &str, folder: Option<&Path>) {
  let mut picking = PICKING.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
  match folder {
    Some(folder) => *picking = Some((label.to_owned(), Some(folder.to_path_buf()))),
    None if picking.as_ref().is_some_and(|(one, _)| one == label) => {
      *picking = Some((label.to_owned(), None));
    }
    None => {}
  }
}

pub(crate) fn picked(label: &str) -> Option<Option<PathBuf>> {
  let mut picking = PICKING.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
  match picking.as_mut() {
    Some((one, folder)) if one == label => Some(folder.take()),
    _ => None,
  }
}

#[cfg(test)]
mod tests {
  use super::{pick_folder_for, picked};
  use std::path::{Path, PathBuf};

  #[test]
  fn a_folder_is_picked_once_for_its_own_page_and_that_page_never_gets_a_picker_after() {
    let one = |folder: &str| Some(Some(PathBuf::from(folder)));
    assert_eq!(picked("page-a"), None);
    pick_folder_for("page-a", Some(Path::new("/x/one")));
    pick_folder_for("page-a", Some(Path::new("/x/two")));
    assert_eq!(picked("page-b"), None);
    assert_eq!(picked("page-a"), one("/x/two"));
    assert_eq!(picked("page-a"), Some(None));
    pick_folder_for("page-c", Some(Path::new("/x/three")));
    pick_folder_for("page-b", None);
    assert_eq!(picked("page-a"), None);
    pick_folder_for("page-c", None);
    assert_eq!(picked("page-c"), Some(None));
    assert_eq!(picked("page-b"), None);
  }
}
