use std::fs::canonicalize;
use std::path::Path;

use tauri::AppHandle;

use crate::secrets::{delete, filed, get};

const FILES: [&str; 7] = [
    "opencode/bin",
    "opencode/cache",
    "opencode/config",
    "opencode/data/opencode/auth.json",
    "opencode/engine",
    "opencode/state",
    "sidecars",
];
const SECRET: &str = "sidecar-signal-cli";
const KEYS: &str = "opencode-keys";

pub fn clear(app: &AppHandle) {
    let Ok(data) = orden_base::paths::data_dir(app) else { return };
    let app = app.clone();
    orden_base::lane::aside(move || {
        clear_files(&data);
        let named = |name: &str| filed(name, &app.config().identifier).unwrap_or_default();
        let _ = delete(&app, &named(SECRET));
        let withheld = |name: &str| format!("withheld.{}", named(name));
        let index = get(&app, &withheld(KEYS)).ok().flatten().unwrap_or_default();
        let providers: Vec<String> = serde_json::from_str(&index).unwrap_or_default();
        let mut keys = providers.iter().map(|one| format!("opencode-key-{one}"));
        if keys.all(|one| delete(&app, &withheld(&one)).is_ok()) {
            let _ = delete(&app, &withheld(KEYS));
        }
    });
}
fn clear_files(data: &Path) {
    let Ok(own) = canonicalize(data) else { return };
    let no_link = |at: &Path| canonicalize(at).is_ok_and(|real| real == at);
    let locked = own.join("opencode/config/opencode");
    if no_link(&locked) {
        let _ = orden_base::paths::with_mode(&locked, 0o700);
    }
    for one in FILES.map(|one| own.join(one)) {
        if one.parent().is_some_and(no_link) {
            let _ = orden_base::carry::delete(one);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{clear_files, FILES};

    #[test]
    fn what_retired_features_left_goes_and_what_was_written_with_them_stays() {
        let dir = tempfile::tempdir().expect("a folder");
        let put = |name: &str| {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().expect("a folder")).expect("made");
            orden_base::paths::put(&path, "x").expect("a file");
            path
        };
        let gone = ["opencode/config/opencode/orden.ts", FILES[3], "sidecars/signal/a"].map(put);
        let kept =
            ["opencode/data/opencode/opencode.db", "opencode/home/draft.md", "their/auth.json"]
                .map(put);
        orden_base::paths::with_mode(gone[0].parent().expect("its folder"), 0o555).expect("locked");
        clear_files(dir.path());
        assert!(gone.iter().all(|one| !one.exists()));
        #[cfg(unix)]
        {
            let link = dir.path().join("opencode/data/opencode");
            orden_base::carry::delete(&link).expect("the folder");
            std::os::unix::fs::symlink(dir.path().join("their"), &link).expect("a link");
            clear_files(dir.path());
            assert!(kept[1..].iter().all(|one| one.exists()));
        }
        #[cfg(not(unix))]
        assert!(kept.iter().all(|one| one.exists()));
    }
}
