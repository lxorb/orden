use std::fs::{self, DirEntry};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use tauri::{AppHandle, Manager as _};

pub const KEPT: Duration = Duration::from_secs(24 * 60 * 60);
pub fn folder(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let cache = app.path().app_cache_dir();
    cache.map(|dir| dir.join(name)).map_err(|error| format!("there is no cache folder: {error}"))
}
pub fn outdated(folder: &Path, now: SystemTime) -> impl Iterator<Item = DirEntry> {
    let old = move |one: &DirEntry| {
        let made = one.metadata().and_then(|about| about.modified());
        made.is_ok_and(|made| now.duration_since(made).unwrap_or_default() > KEPT)
    };
    fs::read_dir(folder).into_iter().flatten().flatten().filter(old)
}
