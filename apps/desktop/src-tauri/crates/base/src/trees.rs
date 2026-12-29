use crate::lane::off_the_runtime;
use crate::paths::{path_key, space_root, spaces_dir};
use crate::Held;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::AppHandle;
use tokio::sync::{OwnedSemaphorePermit, Semaphore as Gate};

pub const BUSY: &str =
    "another change to this space has not come back yet, so this one was not made: try again";
const WAIT: Duration = Duration::from_secs(14);
const HANDS: u32 = 32;
static TREES: Mutex<BTreeMap<String, Arc<Gate>>> = Mutex::new(BTreeMap::new());

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Trees(Vec<String>);
#[must_use]
pub struct Taken {
    _gates: Vec<OwnedSemaphorePermit>,
}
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
    pub async fn held_off<T: Send + 'static>(
        self,
        work: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        self.held_by(HANDS, work).await
    }
    pub async fn held_beside<T: Send + 'static>(
        self,
        work: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        self.held_by(1, work).await
    }
    async fn held_by<T: Send + 'static>(
        self,
        hands: u32,
        work: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let taken = self.taken_by(hands, WAIT).await?;
        off_the_runtime(move || {
            let _taken = taken;
            work()
        })
        .await
    }
    pub async fn taken(&self) -> Result<Taken, String> {
        self.taken_within(WAIT).await
    }
    async fn taken_within(&self, wait: Duration) -> Result<Taken, String> {
        self.taken_by(HANDS, wait).await
    }
    async fn taken_by(&self, hands: u32, wait: Duration) -> Result<Taken, String> {
        let gates = gates_of(&self.0);
        let all = async {
            let mut taken = Vec::with_capacity(gates.len());
            for gate in gates {
                taken.push(gate.acquire_many_owned(hands).await.ok()?);
            }
            Some(Taken { _gates: taken })
        };
        tokio::time::timeout(wait, all).await.ok().flatten().ok_or_else(|| BUSY.to_owned())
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
fn gates_of(keys: &[String]) -> Vec<Arc<Gate>> {
    let mut trees = TREES.held();
    let whole = || Arc::new(Gate::new(HANDS as usize));
    keys.iter().map(|key| Arc::clone(trees.entry(key.clone()).or_insert_with(whole))).collect()
}
#[cfg(test)]
mod tests {
    use super::{trees_in, Trees, BUSY};
    use crate::lane::off_the_runtime;
    use std::path::{Path, PathBuf};
    use std::pin::pin;
    use std::sync::mpsc::{channel, Sender};
    use std::time::Duration;
    use tauri::async_runtime::{block_on, spawn, JoinHandle};
    use tokio::time::timeout;

    const NOW: Duration = Duration::ZERO;
    const SOON: Duration = Duration::from_secs(5);

    fn spaces(test: &str) -> PathBuf {
        std::env::temp_dir().join("orden-trees").join(test)
    }
    fn at(spaces: &Path, inside: &[&str]) -> Trees {
        let paths: Vec<_> = inside.iter().map(|path| spaces.join(path)).collect();
        trees_in(Some(spaces), &paths)
    }
    fn free(trees: &Trees) -> bool {
        block_on(trees.taken_within(NOW)).is_ok()
    }
    fn hung(trees: Trees, wrote: &Sender<&'static str>) -> (JoinHandle<()>, Sender<()>) {
        let (go, wait) = channel::<()>();
        let (inside, entered) = channel();
        let wrote = wrote.clone();
        let hung = spawn(async move {
            let done = trees.held_off(move || {
                inside.send(()).unwrap();
                let _ = wait.recv();
                wrote.send("hung").unwrap();
                Ok(())
            });
            assert_eq!(done.await, Ok(()));
        });
        entered.recv().unwrap();
        (hung, go)
    }
    #[test]
    fn a_hung_write_holds_one_thread_however_often_the_page_asks_again() {
        let spaces = spaces("hung");
        let note = at(&spaces, &["Alpha/note.md"]);
        let (wrote, landed) = channel();
        let (hung, go) = hung(note.clone(), &wrote);
        block_on(async {
            let mut asked: Vec<_> = (0..1_000)
                .map(|_| {
                    let wrote = wrote.clone();
                    Box::pin(note.clone().held_off(move || {
                        wrote.send("late").unwrap();
                        Ok(())
                    }))
                })
                .collect();
            for one in &mut asked {
                assert!(timeout(NOW, one).await.is_err(), "went in beside the hung write");
            }
            let read = timeout(SOON, off_the_runtime(|| "words")).await;
            assert_eq!(read, Ok("words"), "a read found no thread");
            let other = at(&spaces, &["Beta/note.md"]).held_off(|| Ok("written"));
            assert_eq!(timeout(SOON, other).await, Ok(Ok("written")), "another space waited");
        });
        go.send(()).unwrap();
        block_on(hung).unwrap();
        drop(wrote);
        assert_eq!(landed.iter().collect::<Vec<_>>(), ["hung"]);
    }
    #[test]
    fn a_write_told_busy_is_never_made() {
        let note = at(&spaces("busy"), &["Alpha/note.md"]);
        let (wrote, landed) = channel();
        let (hung, go) = hung(note.clone(), &wrote);
        let late = wrote.clone();
        let asked = note.clone().held_off(move || {
            late.send("late").unwrap();
            Ok(())
        });
        assert_eq!(block_on(asked), Err(BUSY.to_owned()));
        go.send(()).unwrap();
        block_on(hung).unwrap();
        let next = note.held_off(move || {
            wrote.send("next").unwrap();
            Ok(())
        });
        assert_eq!(block_on(next), Ok(()));
        assert_eq!(landed.iter().collect::<Vec<_>>(), ["hung", "next"]);
    }
    #[test]
    fn a_write_whose_caller_went_keeps_its_space_until_it_comes_back() {
        let note = at(&spaces("went"), &["Alpha/note.md"]);
        let (go, wait) = channel::<()>();
        let (inside, entered) = channel();
        let asked = note.clone().held_off(move || {
            inside.send(()).unwrap();
            let _ = wait.recv();
            Ok(())
        });
        block_on(async {
            let mut asked = pin!(asked);
            assert!(timeout(NOW, &mut asked).await.is_err());
        });
        entered.recv().unwrap();
        assert!(!free(&note));
        go.send(()).unwrap();
        assert!(block_on(note.taken_within(SOON)).is_ok());
    }
    #[test]
    fn a_write_that_panics_lets_its_space_go() {
        let note = at(&spaces("panic"), &["Alpha/note.md"]);
        let broke = note.clone().held_off(|| -> Result<(), String> { panic!("the write broke") });
        assert!(block_on(spawn(broke)).is_err());
        assert!(block_on(note.taken_within(SOON)).is_ok());
    }
    #[test]
    fn a_folder_move_waits_for_a_write_inside_its_space() {
        let spaces = spaces("move");
        let writer = block_on(at(&spaces, &["Alpha/Folder/note.md"]).taken_within(NOW));
        let mover = at(&spaces, &["Alpha/Folder", "Alpha/Moved"]);
        assert!(!free(&mover));
        drop(writer);
        assert!(free(&mover));
    }
    #[test]
    fn files_of_their_own_are_written_side_by_side_and_never_beside_a_change_to_the_space() {
        let note = at(&spaces("beside"), &["Alpha/note.md"]);
        let (inside, entered) = channel();
        let (go, wait) = channel::<()>();
        let first = spawn(note.clone().held_beside(move || {
            inside.send(()).unwrap();
            wait.recv().map_err(|error| error.to_string())
        }));
        entered.recv().unwrap();
        assert!(!free(&note));
        let second =
            note.clone().held_beside(move || go.send(()).map_err(|error| error.to_string()));
        assert_eq!(block_on(async { timeout(SOON, second).await }), Ok(Ok(())));
        assert_eq!(block_on(first).unwrap(), Ok(()));
        let _whole = block_on(note.taken_within(SOON)).unwrap();
        assert!(block_on(note.taken_by(1, NOW)).is_err());
    }
    #[test]
    fn a_held_space_holds_up_no_other_space() {
        let spaces = spaces("other");
        let _writer = block_on(at(&spaces, &["Alpha/note.md"]).taken_within(NOW)).unwrap();
        assert!(free(&at(&spaces, &["Beta/note.md"])));
    }
    #[test]
    fn a_move_between_two_spaces_takes_them_in_one_order() {
        let spaces = spaces("order");
        let mover = at(&spaces, &["Beta/a.md", "Alpha/a.md"]);
        assert_eq!(mover, at(&spaces, &["Alpha/a.md", "Beta/a.md"]));
        let writer = block_on(at(&spaces, &["Alpha/note.md"]).taken_within(NOW));
        block_on(async {
            let mut moving = pin!(mover.taken_within(SOON));
            assert!(timeout(NOW, &mut moving).await.is_err());
            assert!(at(&spaces, &["Beta/b.md"]).taken_within(NOW).await.is_ok());
            drop(writer);
            assert!(moving.await.is_ok());
        });
    }
    #[test]
    fn paths_outside_every_space_share_one_lock() {
        let spaces = spaces("outside");
        let outside = |name: &str| trees_in(Some(&spaces), &[std::env::temp_dir().join(name)]);
        assert_eq!(outside("one.md"), outside("two.md"));
        assert_eq!(outside("one.md"), trees_in(None, &[spaces.join("Alpha")]));
        assert_ne!(outside("one.md"), at(&spaces, &["Alpha"]));
    }
    #[test]
    fn inside_spaces_never_waits_for_paths_outside_every_space() {
        let spaces = spaces("inside");
        let outside = std::env::temp_dir().join("one.md");
        let both = trees_in(Some(&spaces), &[outside, spaces.join("Alpha").join("a.md")]);
        assert_eq!(both.inside_spaces(), at(&spaces, &["Alpha/a.md"]));
    }
}
