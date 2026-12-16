use crate::paths::{path_key, space_root, spaces_dir};
use crate::Held;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex, TryLockError};
use tauri::AppHandle;

static TREES: Mutex<BTreeMap<String, Arc<Mutex<()>>>> = Mutex::new(BTreeMap::new());

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trees(Vec<String>);
pub fn trees_of(app: &AppHandle, paths: &[impl AsRef<Path>]) -> Trees {
    trees_in(spaces_dir(app).ok().as_deref(), paths)
}
pub fn trees_in(spaces: Option<&Path>, paths: &[impl AsRef<Path>]) -> Trees {
    let mut keys: Vec<String> = paths.iter().map(|path| tree_key(spaces, path.as_ref())).collect();
    keys.sort();
    keys.dedup();
    Trees(keys)
}
impl Trees {
    pub async fn held_off<T: Send + 'static>(self, work: impl FnOnce() -> T + Send + 'static) -> T {
        crate::lane::off_the_runtime(move || self.hold(work)).await
    }
    pub fn hold<T>(&self, work: impl FnOnce() -> T) -> T {
        held(self.0.clone(), |_| {}, work)
    }
    #[must_use]
    pub fn inside_spaces(self) -> Self {
        Trees(self.0.into_iter().filter(|key| !key.is_empty()).collect())
    }
}
fn tree_key(spaces: Option<&Path>, path: &Path) -> String {
    spaces
        .and_then(|spaces| space_root(spaces, path))
        .map(|root| path_key(&root))
        .unwrap_or_default()
}
fn gates_of(keys: &[String]) -> Vec<Arc<Mutex<()>>> {
    let mut trees = TREES.held();
    keys.iter().map(|key| Arc::clone(trees.entry(key.clone()).or_default())).collect()
}
fn held<T>(mut keys: Vec<String>, waiting: impl Fn(&str), work: impl FnOnce() -> T) -> T {
    keys.sort();
    keys.dedup();
    let gates = gates_of(&keys);
    let _taken: Vec<_> = keys
        .iter()
        .zip(&gates)
        .map(|(key, gate)| match gate.try_lock() {
            Ok(taken) => taken,
            Err(TryLockError::Poisoned(taken)) => taken.into_inner(),
            Err(TryLockError::WouldBlock) => {
                waiting(key);
                gate.held()
            }
        })
        .collect();
    work()
}
#[cfg(test)]
mod tests {
    use super::{held, tree_key, trees_in};
    use std::path::{Path, PathBuf};
    use std::sync::mpsc::{channel, Receiver, Sender};
    use std::thread::{self, JoinHandle};

    fn spaces(test: &str) -> PathBuf {
        std::env::temp_dir().join("orden-trees").join(test)
    }
    fn key(spaces: &Path, rest: &[&str]) -> String {
        tree_key(
            Some(spaces),
            &rest.iter().fold(spaces.to_path_buf(), |path, part| path.join(part)),
        )
    }
    fn holding(key: String, said: &Sender<String>) -> (JoinHandle<()>, Sender<()>) {
        let (go, wait) = channel::<()>();
        let said = said.clone();
        let holder = thread::spawn(move || {
            held(
                vec![key],
                |_| {},
                || {
                    said.send("holding".into()).unwrap();
                    let _ = wait.recv();
                    said.send("let go".into()).unwrap();
                },
            );
        });
        (holder, go)
    }
    fn after(keys: Vec<String>, said: &Sender<String>, done: &'static str) -> JoinHandle<()> {
        let (waits, did) = (said.clone(), said.clone());
        thread::spawn(move || {
            held(
                keys,
                |key| waits.send(format!("waiting {key}")).unwrap(),
                || {
                    did.send(done.into()).unwrap();
                },
            );
        })
    }
    fn never_waits(keys: Vec<String>) {
        held(keys, |key| panic!("waited on {key}, which another space holds"), || {});
    }
    fn heard(hear: &Receiver<String>) -> String {
        hear.recv().unwrap()
    }
    #[test]
    fn a_folder_move_waits_for_a_write_inside_its_space() {
        let spaces = spaces("move");
        let key = |rest: &[&str]| key(&spaces, rest);
        let (said, hear) = channel();
        let (writer, go) = holding(key(&["Alpha", "Folder", "note.md"]), &said);
        assert_eq!(heard(&hear), "holding");
        let space = key(&["Alpha"]);
        let mover =
            after(vec![key(&["Alpha", "Folder"]), key(&["Alpha", "Moved"])], &said, "moved");
        assert_eq!(heard(&hear), format!("waiting {space}"));
        go.send(()).unwrap();
        writer.join().unwrap();
        mover.join().unwrap();
        assert_eq!(hear.try_iter().collect::<Vec<_>>(), ["let go", "moved"]);
    }
    #[test]
    fn a_held_space_holds_up_no_other_space() {
        let spaces = spaces("other");
        let key = |rest: &[&str]| key(&spaces, rest);
        let (said, hear) = channel();
        let (writer, go) = holding(key(&["Alpha", "note.md"]), &said);
        assert_eq!(heard(&hear), "holding");
        never_waits(vec![key(&["Beta", "note.md"])]);
        go.send(()).unwrap();
        writer.join().unwrap();
    }
    #[test]
    fn a_move_between_two_spaces_takes_them_in_one_order() {
        let spaces = spaces("order");
        let key = |rest: &[&str]| key(&spaces, rest);
        let (said, hear) = channel();
        let (first, second) = (key(&["Alpha"]), key(&["Beta"]));
        assert!(first < second);
        let (writer, go) = holding(key(&["Alpha", "note.md"]), &said);
        assert_eq!(heard(&hear), "holding");
        let mover = after(vec![key(&["Beta", "a.md"]), key(&["Alpha", "a.md"])], &said, "moved");
        assert_eq!(heard(&hear), format!("waiting {first}"));
        never_waits(vec![key(&["Beta", "b.md"])]);
        go.send(()).unwrap();
        writer.join().unwrap();
        mover.join().unwrap();
        assert_eq!(hear.try_iter().collect::<Vec<_>>(), ["let go", "moved"]);
    }
    #[test]
    fn paths_outside_every_space_share_one_lock() {
        let (said, hear) = channel();
        let spaces = spaces("outside");
        let outside = |name: &str| tree_key(Some(&spaces), &std::env::temp_dir().join(name));
        let (writer, go) = holding(outside("one.md"), &said);
        assert_eq!(heard(&hear), "holding");
        let other = after(vec![outside("two.md")], &said, "written");
        assert_eq!(heard(&hear), "waiting ");
        assert_eq!(outside("one.md"), tree_key(None, &spaces.join("Alpha")));
        go.send(()).unwrap();
        writer.join().unwrap();
        other.join().unwrap();
        assert_eq!(hear.try_iter().collect::<Vec<_>>(), ["let go", "written"]);
    }
    #[test]
    fn inside_spaces_never_waits_for_paths_outside_every_space() {
        let (said, hear) = channel();
        let spaces = spaces("inside");
        let outside = std::env::temp_dir().join("one.md");
        let (writer, go) = holding(tree_key(Some(&spaces), &outside), &said);
        assert_eq!(heard(&hear), "holding");
        let note = spaces.join("Alpha").join("a.md");
        let trees = trees_in(Some(&spaces), &[outside, note]).inside_spaces();
        assert_eq!(trees.0, [key(&spaces, &["Alpha"])]);
        never_waits(trees.0);
        go.send(()).unwrap();
        writer.join().unwrap();
    }
}
