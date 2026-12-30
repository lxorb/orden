use std::collections::HashSet;
use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use crate::outside::{leaf_name, lines_in_file, undotted_folders};
use orden_base::carry::{copy_over, entries_of};
use orden_base::paths::{
    self, added_to, cannot, if_there, made_private, write_atomically, SCRATCHPAD_FILE,
};

const THREADS: &str = "ai/threads";
const ADOPTED: &str = "former";
const CARRIED: &str = "old-home-carried";

pub fn carry(app: &AppHandle) {
    let (Ok(config), Ok(data)) = (paths::config_dir(app), paths::data_dir(app)) else { return };
    let app = app.clone();
    let tell = move |done: Result<(), String>| {
        if let Err(error) = done {
            orden_base::logs::say(&app, "error", &format!("the words of the old app: {error}"));
        }
    };
    let [was, held] = [&config, &data].map(|home| home.with_file_name("ch.emilvinu.nib"));
    tell(pad_came(&was, &config));
    orden_base::lane::aside(move || tell(chats_came(&held, &data, &config)));
}
fn pad_came(old: &Path, config: &Path) -> Result<(), String> {
    each_once(config, vec![old.join(SCRATCHPAD_FILE)], |_| pad_joined(old, config))
}
fn chats_came(old: &Path, data: &Path, config: &Path) -> Result<(), String> {
    let former = made_private(data.join(THREADS).join(ADOPTED))?;
    let spaces = undotted_folders(&old.join(THREADS)).into_iter();
    let chats = spaces.flat_map(|space| entries_of(&space).unwrap_or_default());
    each_once(config, chats.map(|chat| chat.path()).collect(), |chat| {
        copy_over(chat, &former.join(leaf_name(chat)))
    })
}
fn each_once(
    config: &Path,
    items: Vec<PathBuf>,
    work: impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let ledger = made_private(config.to_path_buf())?.join(CARRIED);
    let before: HashSet<String> = lines_in_file(&ledger).into_iter().collect();
    let mut came = added_to(&ledger).map_err(|error| cannot("write", &ledger, &error))?;
    let mut left = Ok(());
    for from in items {
        let item = from.to_string_lossy();
        if before.contains(&*item) {
            continue;
        }
        left = left.and(work(&from).and_then(|()| {
            writeln!(came, "{item}").map_err(|error| cannot("write", &ledger, &error))
        }));
    }
    left
}
fn pad_joined(old: &Path, new: &Path) -> Result<(), String> {
    let words = |home: &Path| {
        let path = home.join(SCRATCHPAD_FILE);
        let read = if_there(&path, fs::read_to_string(&path));
        read.map(Option::unwrap_or_default).map_err(|error| cannot("read", &path, &error))
    };
    let (was, now) = (words(old)?, words(new)?);
    if now.contains(&was) {
        return Ok(());
    }
    let all = if now.is_empty() { was } else { format!("{now}\n\n{was}") };
    write_atomically(&new.join(SCRATCHPAD_FILE), all.as_bytes())
}
#[cfg(test)]
mod tests {
    use super::*;
    use orden_base::kept::delete_own_file;
    use orden_base::paths::put;

    #[test]
    fn the_words_of_the_old_app_come_once_and_never_over_those_of_this_one() {
        let dir = tempfile::tempdir().expect("a folder");
        let [old, new] = ["ch.emilvinu.nib", "now"].map(|name| dir.path().join(name));
        let lay = |path: &str, words: &str| {
            let at = dir.path().join(path);
            fs::create_dir_all(at.parent().expect("a parent")).expect("its folder");
            put(at, words).expect("a file");
        };
        let pad = || fs::read_to_string(new.join(SCRATCHPAD_FILE)).expect("the Scratchpad");
        let taken = |id: &str| new.join(THREADS).join(ADOPTED).join(format!("{id}.json"));
        let run = || {
            pad_came(&old, &new).expect("the pad, before anything else");
            chats_came(&old, &new, &new)
        };
        lay("ch.emilvinu.nib/Scratchpad.md", "old pad");
        lay("ch.emilvinu.nib/ai/threads/.DS_Store", "no chats");
        lay("ch.emilvinu.nib/ai/threads/two/b.json", "{}");
        lay("now/Scratchpad.md", "new pad");
        let unread = old.join(THREADS).join("one").join("a.json");
        fs::create_dir_all(unread).expect("one that cannot be read");
        assert!(run().is_err());
        assert_eq!(pad(), "new pad\n\nold pad");
        delete_own_file(taken("b")).expect("a chat taken over");
        lay("now/Scratchpad.md", "");
        assert!(run().is_err());
        assert_eq!((pad().as_str(), taken("b").exists()), ("", false));
        delete_own_file(new.join(CARRIED)).expect("stopped before it was noted");
        assert!(run().is_err());
        assert_eq!((pad().as_str(), taken("b").exists()), ("old pad", true));
    }
}
