use std::path::{Path, PathBuf};

use tauri::AppHandle;

const SIDECAR_SECRET: &str = "sidecar-signal-cli";
fn sidecars_under(local: &Path) -> PathBuf {
    local.join("sidecars")
}
fn retire_sidecars(sidecars: &Path) -> bool {
    sidecars.exists() && orden_base::carry::delete(sidecars).is_ok()
}
fn retire_opencode(root: &Path) {
    let _ = orden_base::paths::with_mode(&root.join("config").join("opencode"), 0o700);
    for made in ["engine", "bin", "config", "cache", "state"].map(|one| root.join(one)) {
        if made.exists() {
            let _ = orden_base::carry::delete(made);
        }
    }
}
pub fn clear_leftovers(app: &AppHandle) {
    let Ok(local) = orden_base::paths::data_dir(app) else {
        return;
    };
    let opencode = local.join("opencode");
    if opencode.exists() {
        orden_base::lane::aside(move || retire_opencode(&opencode));
    }
    let sidecars = sidecars_under(&local);
    if !sidecars.exists() {
        return;
    }
    let app = app.clone();
    orden_base::lane::aside(move || {
        retire_sidecars(&sidecars);
        if let Ok(name) = crate::secrets::filed(SIDECAR_SECRET, &app.config().identifier) {
            let _ = crate::secrets::delete(&app, &name);
        }
    });
}
#[cfg(test)]
mod tests {
    use super::{retire_opencode, retire_sidecars, sidecars_under};

    #[test]
    fn the_downloaded_chat_programs_and_their_state_go() {
        let dir = tempfile::tempdir().expect("a folder");
        let sidecars = sidecars_under(dir.path());
        let program = sidecars.join("signal-cli").join("program").join("0.14.9-25.0.5");
        std::fs::create_dir_all(&program).expect("program");
        orden_base::paths::put(program.join("signal-cli.jar"), "PK").expect("jar");
        orden_base::paths::put(sidecars.join("signal-cli").join("state.sealed"), "OSS1")
            .expect("state");
        orden_base::paths::put(dir.path().join("secrets.json"), "{}").expect("other");
        assert!(retire_sidecars(&sidecars));
        assert!(!sidecars.exists());
        assert!(dir.path().join("secrets.json").exists());
    }
    #[test]
    fn the_downloaded_opencode_goes_and_what_was_written_with_it_stays() {
        let dir = tempfile::tempdir().expect("a folder");
        let put = |name: &str| {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().expect("a folder")).expect("made");
            orden_base::paths::put(&path, "x").expect("a file");
            path
        };
        let own = ["engine/1.2.3/opencode", "bin/bash", "config/opencode/orden.ts", "cache/a"];
        let gone = own.map(put);
        let kept = ["data/opencode/opencode.db", "home/draft.md", "plot.png"].map(put);
        let locked = gone[2].parent().expect("its folder");
        orden_base::paths::with_mode(locked, 0o555).expect("locked");
        retire_opencode(dir.path());
        assert!(gone.iter().all(|one| !one.exists()));
        assert!(kept.iter().all(|one| one.exists()));
        retire_opencode(dir.path());
    }
    #[test]
    fn nothing_to_clear_is_no_trouble() {
        let dir = tempfile::tempdir().expect("a folder");
        assert!(!retire_sidecars(&sidecars_under(dir.path())));
    }
}
