use std::path::{Path, PathBuf};

use objc2_foundation::{NSFileManager, NSString, NSURL};

pub fn binned(path: &Path) -> Result<PathBuf, super::Stays> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
    let mut went = None;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, Some(&mut went))
        .map_err(|error| format!("{}: {}", path.display(), error.localizedDescription()))?;
    let lies = went
        .and_then(|url| url.path())
        .ok_or_else(|| format!("{} went to the trash, which did not say where", path.display()))?;
    Ok(PathBuf::from(lies.to_string()))
}
pub fn forget(_: &Path) {}
