use std::path::{Path, PathBuf};

use tauri::AppHandle;

use crate::secrets::{delete, filed, get};

const SIDECAR_SECRET: &str = "sidecar-signal-cli";
fn sidecars_under(local: &Path) -> PathBuf {
    local.join("sidecars")
}
fn retire_sidecars(sidecars: &Path) -> bool {
    sidecars.exists() && orden_base::carry::delete(sidecars).is_ok()
}
fn real_folder(root: &Path, names: &[&str]) -> Option<PathBuf> {
    let real = |one: &Path| std::fs::symlink_metadata(one).is_ok_and(|one| one.is_dir());
    let mut at = root.to_path_buf();
    for name in names {
        if !real(&at) {
            return None;
        }
        at.push(name);
    }
    real(&at).then_some(at)
}
fn retire_opencode(root: &Path) {
    if real_folder(root, &[]).is_none() {
        return;
    }
    if let Some(locked) = real_folder(root, &["config", "opencode"]) {
        let _ = orden_base::paths::with_mode(&locked, 0o700);
    }
    if let Some(data) = real_folder(root, &["data", "opencode"]) {
        let _ = orden_base::kept::delete_own_file(data.join("auth.json"));
    }
    for made in ["engine", "bin", "config", "cache", "state"].map(|one| root.join(one)) {
        if made.exists() {
            let _ = orden_base::carry::delete(made);
        }
    }
}
fn retire_opencode_keys(
    identifier: &str,
    get: impl Fn(&str) -> Option<String>,
    delete: impl Fn(&str) -> bool,
) {
    let named = |name: &str| Some(format!("withheld.{}", filed(name, identifier).ok()?));
    let Some(index) = named("opencode-keys") else {
        return;
    };
    let providers = get(&index).and_then(|text| serde_json::from_str::<Vec<String>>(&text).ok());
    let key = |provider: &String| named(&format!("opencode-key-{provider}"));
    let stays = |one: &String| !delete(one);
    if providers.is_some_and(|all| all.iter().filter_map(key).filter(stays).count() == 0) {
        delete(&index);
    }
}
pub fn clear_leftovers(app: &AppHandle) {
    let Ok(local) = orden_base::paths::data_dir(app) else {
        return;
    };
    let keys = app.clone();
    orden_base::lane::aside(move || {
        retire_opencode_keys(
            &keys.config().identifier,
            |name| get(&keys, name).ok().flatten(),
            |name| delete(&keys, name).is_ok(),
        );
    });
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
        if let Ok(name) = filed(SIDECAR_SECRET, &app.config().identifier) {
            let _ = delete(&app, &name);
        }
    });
}
#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::collections::BTreeMap;

    use super::{retire_opencode, retire_opencode_keys, retire_sidecars, sidecars_under};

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
        let login = put("data/opencode/auth.json");
        let kept = ["data/opencode/opencode.db", "home/draft.md", "plot.png"].map(put);
        let locked = gone[2].parent().expect("its folder");
        orden_base::paths::with_mode(locked, 0o555).expect("locked");
        retire_opencode(dir.path());
        assert!(gone.iter().chain([&login]).all(|one| !one.exists()));
        assert!(kept.iter().all(|one| one.exists()));
        retire_opencode(dir.path());
    }
    #[cfg(unix)]
    #[test]
    fn no_link_leads_the_clearing_out_of_orden_s_own_folder() {
        use std::os::unix::fs::{symlink, PermissionsExt as _};
        let dir = tempfile::tempdir().expect("a folder");
        let theirs = dir.path().join("their-opencode");
        std::fs::create_dir_all(theirs.join("bin")).expect("theirs");
        let files = ["auth.json", "bin/script"].map(|one| theirs.join(one));
        for one in &files {
            orden_base::paths::put(one, "x").expect("a file");
        }
        orden_base::paths::with_mode(&theirs, 0o755).expect("open");
        let root = dir.path().join("opencode");
        for one in ["config", "data"] {
            std::fs::create_dir_all(root.join(one)).expect("made");
            symlink(&theirs, root.join(one).join("opencode")).expect("a link");
        }
        retire_opencode(&root);
        symlink(&theirs, root.join("cache")).expect("a link");
        retire_opencode(&root);
        let linked = dir.path().join("linked");
        symlink(&theirs, &linked).expect("a link");
        retire_opencode(&linked);
        assert!(files.iter().all(|one| one.exists()));
        let mode = std::fs::metadata(&theirs).expect("theirs").permissions().mode();
        assert_eq!(mode & 0o777, 0o755);
    }
    #[test]
    fn the_keys_typed_for_opencode_go_and_every_other_key_stays() {
        let index = r#"["openai","../a","my-gateway_2"]"#;
        let all = [
            ("openai", "a"),
            ("withheld.openai", "b"),
            ("withheld.opencode-key-openai@so.orden.Other", "c"),
            ("withheld.opencode-key-my-gateway_2", "d"),
            ("withheld.opencode-key-openai", "e"),
            ("withheld.opencode-keys", index),
        ];
        let kept = RefCell::new(BTreeMap::from(all));
        let clear = |stuck: &str| {
            retire_opencode_keys(
                "so.orden.Orden",
                |name| kept.borrow().get(name).map(ToString::to_string),
                |name| {
                    let goes = name != stuck;
                    kept.borrow_mut().retain(|one, _| *one != name || !goes);
                    goes
                },
            );
        };
        clear("withheld.opencode-key-openai");
        assert_eq!(kept.borrow().get("withheld.opencode-keys"), Some(&index));
        clear("");
        assert_eq!(*kept.borrow(), BTreeMap::from_iter(all.into_iter().take(3)));
    }
    #[test]
    fn nothing_to_clear_is_no_trouble() {
        let dir = tempfile::tempdir().expect("a folder");
        assert!(!retire_sidecars(&sidecars_under(dir.path())));
    }
}
