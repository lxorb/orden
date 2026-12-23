use notify::event::{AccessKind, AccessMode};
use notify::{ErrorKind, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use orden_base::paths::below;
use orden_base::Held as _;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use super::identity::folder_identity;
use super::known::{Seen, Space};
use super::walk::says_gone;

const QUIET: Duration = Duration::from_millis(250);
const LONGEST: Duration = Duration::from_secs(1);
pub const MOST_CHANGES: usize = 500;
const OVERFLOWING: usize = 256;
const ROOT_CHECK: Duration = Duration::from_secs(2);
const FAILED_GAP: Duration = Duration::from_secs(60);
#[derive(Clone, Debug)]
pub struct Root {
    pub given: PathBuf,
    pub real: PathBuf,
}
impl Root {
    pub fn waiting(given: PathBuf) -> Self {
        let real = given
            .ancestors()
            .find_map(|above| {
                let real = fs::canonicalize(above).ok()?;
                let rest = below(above, &given)?;
                Some(if rest.as_os_str().is_empty() { real } else { real.join(rest) })
            })
            .unwrap_or_else(|| given.clone());
        Self { given, real }
    }
    fn inside(&self, watched: &Path, path: &Path) -> Option<PathBuf> {
        below(watched, path).or_else(|| below(&self.given, path)).map(Path::to_path_buf)
    }
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Heard {
    pub root: usize,
    pub seen: Vec<Seen>,
    pub said: Said,
    pub unwatched: Option<Unwatched>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Said {
    Changes,
    Scan,
    Gone,
}
#[derive(Clone, Debug, PartialEq, Eq)]
enum Rooted {
    Watched(String),
    Away,
}
enum Looked {
    Folder { id: String, at: PathBuf },
    Gone,
    Unknown,
}
enum Turn {
    Gone,
    Back(Option<Unwatched>),
    Again(Option<Unwatched>),
}
fn look(root: &Root) -> Looked {
    let at = match fs::canonicalize(&root.given) {
        Ok(at) => at,
        Err(error) if says_gone(&error) => return Looked::Gone,
        Err(_) => return Looked::Unknown,
    };
    match fs::metadata(&at) {
        Ok(meta) if !meta.is_dir() => Looked::Gone,
        Ok(_) => folder_identity(&at).map_or(Looked::Unknown, |id| Looked::Folder { id, at }),
        Err(error) if says_gone(&error) => Looked::Gone,
        Err(_) => Looked::Unknown,
    }
}
fn turned(
    watcher: &mut RecommendedWatcher,
    shared: &Shared,
    index: usize,
    root: &Root,
    rooted: &mut Rooted,
    now: Looked,
    again: bool,
) -> Option<Turn> {
    let was = shared.path(index);
    let (id, at, came) = match (rooted.clone(), now) {
        (Rooted::Watched(_), Looked::Gone) => {
            let _ = watcher.unwatch(&was);
            *rooted = Rooted::Away;
            return Some(Turn::Gone);
        }
        (Rooted::Watched(id), Looked::Folder { id: now, at: there })
            if id == now && was == there && !again =>
        {
            return None;
        }
        (Rooted::Watched(id), Looked::Folder { id: now, at: there }) => {
            let _ = watcher.unwatch(&was);
            let came = id != now || was != there;
            (now, there, came)
        }
        (Rooted::Away, Looked::Folder { id, at }) => (id, at, true),
        (Rooted::Watched(_), Looked::Unknown) | (Rooted::Away, Looked::Gone | Looked::Unknown) => {
            return None;
        }
    };
    shared.watching(index, &at);
    let unwatched = arm(watcher, root, &at);
    *rooted = Rooted::Watched(id);
    Some(if came { Turn::Back(unwatched) } else { Turn::Again(unwatched) })
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Unwatched {
    Folders,
    Limit,
}
pub type Sink = Box<dyn FnMut(Heard) -> bool + Send>;
pub struct Watch {
    shared: Arc<Shared>,
    watcher: Arc<Mutex<RecommendedWatcher>>,
}
impl Drop for Watch {
    fn drop(&mut self) {
        self.shared.stop();
    }
}
impl Watch {
    fn let_go(self) {
        self.shared.stop();
        let mut watcher = lock_watcher(&self.watcher);
        for at in self.shared.watched() {
            let _ = watcher.unwatch(&at);
        }
    }
}
pub struct Armed {
    shared: Arc<Shared>,
    roots: Arc<Vec<Root>>,
    watcher: RecommendedWatcher,
    unwatched: Vec<Option<Unwatched>>,
    rooted: Vec<Rooted>,
}
#[cfg(test)]
pub fn watch(roots: Vec<Root>, sink: Sink) -> Result<Watch, String> {
    Ok(armed(roots)?.start(sink))
}
pub fn armed(roots: Vec<Root>) -> Result<Armed, String> {
    let roots = Arc::new(roots);
    let shared = Arc::new(Shared::new(&roots));
    let heard = Arc::clone(&shared);
    let resolving = Arc::clone(&roots);
    let mut watcher = notify::recommended_watcher(move |event| heard.heard(&resolving, event))
        .map_err(|error| format!("could not watch the spaces: {error}"))?;
    let mut rooted = vec![Rooted::Away; roots.len()];
    let mut unwatched = vec![None; roots.len()];
    for (index, root) in roots.iter().enumerate() {
        let turn =
            turned(&mut watcher, &shared, index, root, &mut rooted[index], look(root), false);
        if let Some(Turn::Back(armed)) = turn {
            unwatched[index] = armed;
        }
    }
    Ok(Armed { shared, roots, watcher, unwatched, rooted })
}
impl Armed {
    pub fn start(self, sink: Sink) -> Watch {
        let Self { shared, roots, watcher, unwatched, rooted } = self;
        let watcher = Arc::new(Mutex::new(watcher));
        let (working, settling, using) =
            (Arc::clone(&shared), Arc::clone(&roots), Arc::clone(&watcher));
        orden_base::lane::aside(move || {
            work(&settling, &working, &using, sink, &unwatched, rooted);
        });
        Watch { shared, watcher }
    }
    pub fn replacing(mut self, old: &mut Option<Watch>) -> Self {
        if !self.unwatched.contains(&Some(Unwatched::Limit)) {
            return self;
        }
        let Some(old) = old.take() else {
            return self;
        };
        old.let_go();
        for (at, root) in self.roots.iter().enumerate() {
            let now = look(root);
            if let Some(Turn::Again(unwatched)) =
                turned(&mut self.watcher, &self.shared, at, root, &mut self.rooted[at], now, true)
            {
                self.unwatched[at] = unwatched;
            }
        }
        self
    }
    pub fn start_in(self, running: &mut HashMap<PathBuf, Watch>, key: PathBuf, sink: Sink) {
        let mut old = running.remove(&key);
        running.insert(key, self.replacing(&mut old).start(sink));
    }
}
fn arm(watcher: &mut RecommendedWatcher, root: &Root, at: &Path) -> Option<Unwatched> {
    let error = watch_tree(watcher, at).err()?;
    eprintln!("orden: could not watch all of {}: {error}", root.given.display());
    Some(if matches!(error.kind, ErrorKind::MaxFilesWatch) {
        Unwatched::Limit
    } else {
        Unwatched::Folders
    })
}
fn watch_tree(watcher: &mut RecommendedWatcher, dir: &Path) -> notify::Result<()> {
    let Err(error) = watcher.watch(dir, RecursiveMode::Recursive) else {
        return Ok(());
    };
    let deeper = error.paths.iter().any(|path| path != dir && below(dir, path).is_some());
    if !deeper || matches!(error.kind, ErrorKind::MaxFilesWatch) {
        return Err(error);
    }
    let mut outcome = Ok(());
    for entry in fs::read_dir(dir).map_err(notify::Error::io)?.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let one = watch_tree(watcher, &path);
            if one.as_ref().is_err_and(|error| matches!(error.kind, ErrorKind::MaxFilesWatch)) {
                return one;
            }
            outcome = outcome.and(one);
        }
    }
    outcome
}
fn work(
    roots: &[Root],
    shared: &Shared,
    watcher: &Mutex<RecommendedWatcher>,
    mut sink: Sink,
    unwatched: &[Option<Unwatched>],
    mut rooted: Vec<Rooted>,
) {
    let mut spaces: Vec<Space> = Vec::with_capacity(roots.len());
    for (at, root) in rooted.iter().enumerate() {
        if *root == Rooted::Away {
            spaces.push(Space::default());
            continue;
        }
        spaces.push(Space::read(&shared.path(at)).unwrap_or_default());
        let said = Heard {
            unwatched: unwatched.get(at).copied().flatten(),
            ..Heard::said(at, Said::Scan)
        };
        if shared.stopped() || !sink(said) {
            shared.stop();
            return;
        }
    }
    let mut released: Vec<BTreeSet<PathBuf>> = vec![BTreeSet::new(); roots.len()];
    let mut failed_at: Vec<Option<Instant>> = vec![None; roots.len()];
    while let Some(batch) = shared.next() {
        let mut heard = Vec::new();
        for (at, root) in roots.iter().enumerate() {
            let touched = &batch.touched[at];
            let failing =
                batch.failed[at] && failed_at[at].is_none_or(|when| when.elapsed() >= FAILED_GAP);
            if failing {
                failed_at[at] = Some(Instant::now());
            }
            let again = batch.rescan[at] || failing || batch.raw[at] >= OVERFLOWING;
            let now = look(root);
            let turn = {
                let mut watcher = lock_watcher(watcher);
                if shared.stopped() {
                    return;
                }
                turned(&mut watcher, shared, at, root, &mut rooted[at], now, again)
            };
            if rooted[at] == Rooted::Away {
                if matches!(turn, Some(Turn::Gone)) {
                    spaces[at] = Space::default();
                    released[at].clear();
                    heard.push(Heard::said(at, Said::Gone));
                }
                continue;
            }
            let path = &shared.path(at);
            let space = &mut spaces[at];
            match turn {
                Some(Turn::Gone) => {}
                Some(Turn::Back(unwatched)) => {
                    *space = Space::read(path).unwrap_or_default();
                    released[at].clear();
                    heard.push(Heard { unwatched, ..Heard::said(at, Said::Scan) });
                }
                Some(Turn::Again(unwatched)) => {
                    let was = std::mem::replace(space, Space::read(path).unwrap_or_default());
                    released[at].clear();
                    let moves = was.moves_into(space, path);
                    heard.extend(moves.chunks(MOST_CHANGES).map(|some| Heard::seen(at, some)));
                    heard.push(Heard { unwatched, ..Heard::said(at, Said::Scan) });
                }
                None if touched.is_empty() => {}
                None => {
                    let (seen, held) = space.settle(path, touched, batch.cut, &released[at]);
                    shared.touch_again(at, &held);
                    released[at] = held.into_iter().collect();
                    heard.extend(seen.chunks(MOST_CHANGES).map(|some| Heard::seen(at, some)));
                }
            }
        }
        moved_across(roots, &mut heard);
        for one in heard {
            if one.seen.is_empty() && one.said == Said::Changes {
                continue;
            }
            if shared.stopped() || !sink(one) {
                shared.stop();
                return;
            }
        }
    }
}
fn moved_across(roots: &[Root], heard: &mut [Heard]) {
    let mut left: Vec<(usize, PathBuf, String)> = Vec::new();
    for one in heard.iter() {
        for seen in &one.seen {
            if let Seen::Removed { rel, id: Some(id), .. } = seen {
                left.push((one.root, rel.clone(), id.clone()));
            }
        }
    }
    if left.is_empty() {
        return;
    }
    let mut carried: Vec<(usize, PathBuf)> = Vec::new();
    for one in heard.iter_mut() {
        for seen in &mut one.seen {
            let Seen::Created(to) = seen else {
                continue;
            };
            let Some((from_root, rel, _)) = left.iter().find(|(from_root, rel, id)| {
                *from_root != one.root
                    && to.id.as_ref() == Some(id)
                    && !carried.iter().any(|(at, done)| at == from_root && done == rel)
            }) else {
                continue;
            };
            carried.push((*from_root, rel.clone()));
            *seen = Seen::Renamed { from: roots[*from_root].given.join(rel), to: to.clone() };
        }
    }
    for one in heard.iter_mut() {
        let root = one.root;
        one.seen.retain(|seen| {
            !matches!(seen, Seen::Removed { rel, .. }
                if carried.iter().any(|(at, done)| *at == root && done == rel))
        });
    }
}
impl Heard {
    fn seen(root: usize, seen: &[Seen]) -> Self {
        Self { root, seen: seen.to_vec(), said: Said::Changes, unwatched: None }
    }
    fn said(root: usize, said: Said) -> Self {
        Self { root, seen: Vec::new(), said, unwatched: None }
    }
}
fn named(roots: &[Root], watched: &[PathBuf], paths: &[PathBuf]) -> Vec<usize> {
    let named: Vec<usize> = (0..roots.len())
        .filter(|at| paths.iter().any(|path| roots[*at].inside(&watched[*at], path).is_some()))
        .collect();
    if named.is_empty() {
        (0..roots.len()).collect()
    } else {
        named
    }
}
fn lock_watcher(watcher: &Mutex<RecommendedWatcher>) -> MutexGuard<'_, RecommendedWatcher> {
    watcher.held()
}
struct Shared {
    queue: Mutex<Queue>,
    wake: Condvar,
}
struct Queue {
    watched: Vec<PathBuf>,
    touched: Vec<BTreeSet<PathBuf>>,
    raw: Vec<usize>,
    rescan: Vec<bool>,
    failed: Vec<bool>,
    first: Option<Instant>,
    last: Option<Instant>,
    stopped: bool,
}
struct Batch {
    touched: Vec<BTreeSet<PathBuf>>,
    raw: Vec<usize>,
    rescan: Vec<bool>,
    failed: Vec<bool>,
    cut: bool,
}
impl Batch {
    fn quiet(roots: usize) -> Self {
        Self {
            touched: vec![BTreeSet::new(); roots],
            raw: vec![0; roots],
            rescan: vec![false; roots],
            failed: vec![false; roots],
            cut: false,
        }
    }
}
impl Shared {
    fn new(spaces: &[Root]) -> Self {
        let roots = spaces.len();
        Self {
            queue: Mutex::new(Queue {
                watched: spaces.iter().map(|root| root.real.clone()).collect(),
                touched: vec![BTreeSet::new(); roots],
                raw: vec![0; roots],
                rescan: vec![false; roots],
                failed: vec![false; roots],
                first: None,
                last: None,
                stopped: false,
            }),
            wake: Condvar::new(),
        }
    }
    fn lock(&self) -> MutexGuard<'_, Queue> {
        self.queue.held()
    }
    fn watching(&self, root: usize, at: &Path) {
        at.clone_into(&mut self.lock().watched[root]);
    }
    fn watched(&self) -> Vec<PathBuf> {
        self.lock().watched.clone()
    }
    fn path(&self, root: usize) -> PathBuf {
        self.lock().watched[root].clone()
    }
    fn stop(&self) {
        let mut queue = self.lock();
        queue.stopped = true;
        queue.touched.iter_mut().for_each(BTreeSet::clear);
        self.wake.notify_all();
    }
    fn stopped(&self) -> bool {
        self.lock().stopped
    }
    fn heard(&self, roots: &[Root], event: notify::Result<notify::Event>) {
        let mut queue = self.lock();
        if queue.stopped {
            return;
        }
        match event {
            Err(error) => {
                for at in named(roots, &queue.watched, &error.paths) {
                    queue.failed[at] = true;
                }
            }
            Ok(event) => {
                if matches!(
                    event.kind,
                    EventKind::Access(kind) if kind != AccessKind::Close(AccessMode::Write)
                ) {
                    return;
                }
                if event.need_rescan() {
                    for at in named(roots, &queue.watched, &event.paths) {
                        queue.rescan[at] = true;
                    }
                }
                for path in &event.paths {
                    if let Some((at, rel)) = roots.iter().enumerate().find_map(|(at, root)| {
                        root.inside(&queue.watched[at], path).map(|rel| (at, rel))
                    }) {
                        queue.touched[at].insert(rel);
                        queue.raw[at] += 1;
                    }
                }
            }
        }
        let now = Instant::now();
        queue.first.get_or_insert(now);
        queue.last = Some(now);
        self.wake.notify_one();
    }
    fn touch_again(&self, root: usize, paths: &[PathBuf]) {
        if paths.is_empty() {
            return;
        }
        let mut queue = self.lock();
        queue.touched[root].extend(paths.iter().cloned());
        let now = Instant::now();
        queue.first.get_or_insert(now);
        queue.last.get_or_insert(now);
    }
    fn next(&self) -> Option<Batch> {
        let mut queue = self.lock();
        loop {
            if queue.stopped {
                return None;
            }
            let (Some(first), Some(last)) = (queue.first, queue.last) else {
                let (waited, timed) = self
                    .wake
                    .wait_timeout(queue, ROOT_CHECK)
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                queue = waited;
                if timed.timed_out() && queue.first.is_none() && !queue.stopped {
                    return Some(Batch::quiet(queue.touched.len()));
                }
                continue;
            };
            let now = Instant::now();
            let quiet = last + QUIET;
            let longest = first + LONGEST;
            if now >= quiet || now >= longest {
                let roots = queue.touched.len();
                let batch = Batch {
                    touched: std::mem::replace(&mut queue.touched, vec![BTreeSet::new(); roots]),
                    raw: std::mem::replace(&mut queue.raw, vec![0; roots]),
                    rescan: std::mem::replace(&mut queue.rescan, vec![false; roots]),
                    failed: std::mem::replace(&mut queue.failed, vec![false; roots]),
                    cut: now < quiet,
                };
                queue.first = None;
                queue.last = None;
                return Some(batch);
            }
            queue = self
                .wake
                .wait_timeout(queue, quiet.min(longest) - now)
                .map_or_else(|poisoned| poisoned.into_inner().0, |(queue, _)| queue);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{watch, Heard, Root, Said, MOST_CHANGES, QUIET};
    fn scan(one: &Heard) -> bool {
        one.said == Said::Scan
    }
    use crate::space_watch::known::Seen;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc::{channel, Receiver};
    use std::time::{Duration, Instant};

    fn heard_until(heard: &Receiver<Heard>, all: &mut Vec<Heard>, done: impl Fn(&[Heard]) -> bool) {
        let until = Instant::now() + Duration::from_secs(10);
        while !done(all) {
            let one = heard.recv_timeout(until.saturating_duration_since(Instant::now()));
            all.push(one.unwrap_or_else(|_| panic!("not heard in time: {all:?}")));
        }
    }
    fn settled(heard: &Receiver<Heard>, roots: &[&Path]) -> Vec<Heard> {
        static MARKERS: AtomicU64 = AtomicU64::new(0);
        let (mut all, mut named) = (Vec::new(), 0);
        while named < 2 {
            let marker = format!("Marker-{}.md", MARKERS.fetch_add(1, Ordering::Relaxed));
            for root in roots {
                orden_base::paths::put(root.join(&marker), "").expect("a marker");
            }
            let (created, mut now) = (format!("created {marker}"), Vec::new());
            heard_until(heard, &mut now, |now| {
                (0..roots.len()).all(|at| {
                    now.iter()
                        .filter(|one| one.root == at)
                        .any(|one| scan(one) || said(std::slice::from_ref(one)).contains(&created))
                })
            });
            named = if now.iter().any(scan) { 0 } else { named + 1 };
            all.extend(now);
        }
        for one in &mut all {
            one.seen.retain(|one| {
                !matches!(one, Seen::Created(to) | Seen::Modified(to) if slash(&to.rel).starts_with("Marker-"))
            });
        }
        all.retain(|one| !one.seen.is_empty() || one.said != Said::Changes);
        all
    }
    fn said(heard: &[Heard]) -> Vec<String> {
        heard
            .iter()
            .flat_map(|one| one.seen.iter())
            .map(|one| match one {
                Seen::Created(to) => format!("created {}", slash(&to.rel)),
                Seen::Modified(to) => format!("modified {}", slash(&to.rel)),
                Seen::Removed { rel, .. } => format!("removed {}", slash(rel)),
                Seen::Renamed { from, to } => format!("renamed {} {}", slash(from), slash(&to.rel)),
            })
            .collect()
    }
    fn slash(path: &Path) -> String {
        path.to_string_lossy().replace('\\', "/")
    }
    fn watching(dir: &Path) -> (super::Watch, Receiver<Heard>) {
        let (tell, heard) = channel();
        let root =
            Root { given: dir.to_path_buf(), real: fs::canonicalize(dir).expect("a real path") };
        let watch =
            watch(vec![root], Box::new(move |one| tell.send(one).is_ok())).expect("watching");
        (watch, heard)
    }
    #[cfg(target_os = "linux")]
    fn holders(dir: &Path) -> usize {
        use std::os::unix::fs::MetadataExt;
        let ino = format!("ino:{:x} ", fs::metadata(dir).expect("a folder").ino());
        fs::read_dir("/proc/self/fdinfo")
            .expect("fdinfo")
            .flatten()
            .filter(|one| {
                fs::read_to_string(one.path()).is_ok_and(|info| {
                    info.lines().any(|line| line.starts_with("inotify") && line.contains(&ino))
                })
            })
            .count()
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_watch_refused_past_the_limit_is_armed_again_once_the_old_lets_go() {
        use super::{armed, Unwatched};

        let dir = tempfile::tempdir().expect("a folder");
        let root = fs::canonicalize(dir.path()).expect("a real path");
        fs::create_dir(root.join("Deep")).expect("a folder");
        let spelled = || vec![Root { given: root.clone(), real: root.clone() }];
        let mut old = Some(armed(spelled()).expect("armed").start(Box::new(|_| true)));
        let mut made = armed(spelled()).expect("armed");
        assert_eq!(holders(&root.join("Deep")), 2);
        made.unwatched[0] = Some(Unwatched::Limit);
        let (tell, heard) = channel();
        let _watch = made.replacing(&mut old).start(Box::new(move |one| tell.send(one).is_ok()));
        assert!(old.is_none());
        assert_eq!(holders(&root.join("Deep")), 1, "the old one's are free");
        let first = settled(&heard, &[&root]);
        assert!(scan(&first[0]));
        assert_eq!(first[0].unwatched, None);
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_watch_armed_again_for_the_same_folder_takes_the_old_ones_place_past_the_limit() {
        use super::{armed, Unwatched};
        use std::collections::HashMap;

        let dir = tempfile::tempdir().expect("a folder");
        let root = fs::canonicalize(dir.path()).expect("a real path");
        fs::create_dir(root.join("Deep")).expect("a folder");
        let spelled = || vec![Root { given: root.clone(), real: root.clone() }];
        let mut running = HashMap::new();
        armed(spelled()).expect("armed").start_in(&mut running, root.clone(), Box::new(|_| true));
        let mut made = armed(spelled()).expect("armed");
        made.unwatched[0] = Some(Unwatched::Limit);
        let (tell, heard) = channel();
        made.start_in(&mut running, root.clone(), Box::new(move |one| tell.send(one).is_ok()));
        assert_eq!(running.len(), 1);
        assert_eq!(holders(&root.join("Deep")), 1, "the old one's are free");
        let first = settled(&heard, &[&root]);
        assert!(scan(&first[0]));
        assert_eq!(first[0].unwatched, None);
        orden_base::paths::put(root.join("Deep").join("Later.md"), "words").expect("a note");
        assert_eq!(said(&settled(&heard, &[&root])), ["created Deep/Later.md"]);
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_watch_not_refused_has_nothing_armed_twice() {
        use super::armed;

        let dir = tempfile::tempdir().expect("a folder");
        let root = fs::canonicalize(dir.path()).expect("a real path");
        let spelled = || vec![Root { given: root.clone(), real: root.clone() }];
        let mut old = Some(armed(spelled()).expect("armed").start(Box::new(|_| true)));
        let made = armed(spelled()).expect("armed").replacing(&mut old);
        assert!(old.is_some());
        assert_eq!(made.unwatched, vec![None]);
        assert_eq!(holders(&root), 2);
    }
    #[test]
    fn a_note_is_heard_through_its_whole_life() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        orden_base::paths::put(root.join("Plan.md"), "words").expect("a note");
        let (_watch, heard) = watching(root);
        let first = settled(&heard, &[root]);
        assert_eq!(first.len(), 1);
        assert!(scan(&first[0]), "the watch says it is ready to be caught up");
        orden_base::paths::put(root.join("Idea.md"), "new").expect("made");
        assert_eq!(said(&settled(&heard, &[root])), ["created Idea.md"]);
        orden_base::paths::put(root.join("Idea.md"), "new, and longer").expect("written");
        assert_eq!(said(&settled(&heard, &[root])), ["modified Idea.md"]);
        orden_base::carry::replace(&root.join("Idea.md"), &root.join("Thought.md"))
            .expect("renamed");
        assert_eq!(said(&settled(&heard, &[root])), ["renamed Idea.md Thought.md"]);
        fs::create_dir(root.join("Box")).expect("a folder");
        assert_eq!(said(&settled(&heard, &[root])), ["created Box"]);
        orden_base::carry::replace(&root.join("Thought.md"), &root.join("Box").join("Thought.md"))
            .expect("moved");
        let moved = settled(&heard, &[root]);
        assert_eq!(said(&moved), ["renamed Thought.md Box/Thought.md"]);
        fs::remove_file(root.join("Box").join("Thought.md")).expect("deleted");
        assert_eq!(said(&settled(&heard, &[root])), ["removed Box/Thought.md"]);
    }
    #[test]
    fn a_note_moved_to_another_space_is_renamed_into_it_and_not_removed() {
        let dir = tempfile::tempdir().expect("a folder");
        let (one, two) = (dir.path().join("One"), dir.path().join("Two"));
        for space in [&one, &two] {
            fs::create_dir_all(space).expect("a space");
        }
        orden_base::paths::put(one.join("Diary.md"), "words").expect("a note");
        let (tell, heard) = channel();
        let roots = [&one, &two]
            .iter()
            .map(|space| Root {
                given: (*space).clone(),
                real: fs::canonicalize(space).expect("a real path"),
            })
            .collect();
        let _watch = watch(roots, Box::new(move |one| tell.send(one).is_ok())).expect("watching");
        assert_eq!(settled(&heard, &[&one, &two]).len(), 2);
        orden_base::carry::replace(&one.join("Diary.md"), &two.join("Diary.md")).expect("moved");
        let after = settled(&heard, &[&one, &two]);
        let from = slash(&one.join("Diary.md"));
        assert_eq!(said(&after), [format!("renamed {from} Diary.md")]);
        assert!(after.iter().all(|heard| heard.root == 1), "{after:?}");
    }
    #[test]
    fn a_burst_is_heard_in_bounded_batches() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        let (_watch, heard) = watching(root);
        assert!(scan(&settled(&heard, &[root])[0]));
        let started = Instant::now();
        for at in 0..1000 {
            orden_base::paths::put(root.join(format!("note-{at:04}.md")), format!("note {at}"))
                .expect("a note");
        }
        let burst = settled(&heard, &[root]);
        let batches = started.elapsed().as_millis() / QUIET.as_millis() + 1;
        assert!(burst.len() as u128 <= 2 * batches, "{} messages of {batches}", burst.len());
        for one in &burst {
            assert!(one.seen.len() <= MOST_CHANGES, "{} in one message", one.seen.len());
        }
        let named: Vec<PathBuf> = burst
            .iter()
            .flat_map(|one| one.seen.iter())
            .filter_map(|one| match one {
                Seen::Created(to) => Some(to.rel.clone()),
                _ => None,
            })
            .collect();
        let listed = burst.iter().any(scan);
        assert!(listed || named.len() == 1000, "{} named, no listing", named.len());
    }
    #[test]
    fn a_root_that_goes_is_gone_and_nothing_else() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(&root).expect("a space");
        orden_base::paths::put(root.join("Plan.md"), "words").expect("a note");
        let (_watch, heard) = watching(&root);
        assert!(scan(&settled(&heard, &[&root])[0]));
        let renamed = dir.path().join("Renamed");
        orden_base::carry::replace(&root, &renamed).expect("the space renamed");
        orden_base::paths::put(renamed.join("Idea.md"), "new").expect("written in");
        let mut after = Vec::new();
        heard_until(&heard, &mut after, |all| all.iter().any(|one| one.said == Said::Gone));
        assert!(after.iter().all(|one| one.seen.is_empty()), "{after:?}");
    }
    fn waited(root: &Path) -> (super::Watch, Receiver<Heard>) {
        let (tell, heard) = channel();
        let root = Root::waiting(root.to_path_buf());
        let watch =
            watch(vec![root], Box::new(move |one| tell.send(one).is_ok())).expect("watching");
        (watch, heard)
    }
    fn heard_back_then_new(heard: &Receiver<Heard>, root: &Path) -> Vec<Heard> {
        let mut all = Vec::new();
        heard_until(heard, &mut all, |all| all.iter().any(scan));
        orden_base::paths::put(root.join("Idea.md"), "new").expect("written in");
        heard_until(heard, &mut all, |all| said(all).contains(&"created Idea.md".to_owned()));
        assert_eq!(all.iter().filter(|one| scan(one)).count(), 1, "{all:?}");
        all
    }
    #[test]
    fn a_root_that_goes_and_comes_back_is_watched_again_and_read_once() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(&root).expect("a space");
        orden_base::paths::put(root.join("Plan.md"), "words").expect("a note");
        let (_watch, heard) = waited(&root);
        let mut first = Vec::new();
        heard_until(&heard, &mut first, |all| all.iter().any(scan));
        let away = dir.path().join("Away");
        orden_base::carry::replace(&root, &away).expect("the folder taken away");
        let mut gone = Vec::new();
        heard_until(&heard, &mut gone, |all| all.iter().any(|one| one.said == Said::Gone));
        orden_base::carry::replace(&away, &root).expect("the folder put back");
        heard_back_then_new(&heard, &root);
    }
    #[test]
    fn a_root_not_there_at_the_start_is_watched_once_it_is() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        let (_watch, heard) = waited(&root);
        fs::create_dir(&root).expect("the folder comes");
        heard_back_then_new(&heard, &root);
    }
    #[test]
    fn a_root_made_again_or_swapped_at_once_is_watched_as_the_new_folder() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(&root).expect("a space");
        orden_base::paths::put(root.join("Plan.md"), "words").expect("a note");
        let (_watch, heard) = waited(&root);
        let mut first = Vec::new();
        heard_until(&heard, &mut first, |all| all.iter().any(scan));
        orden_base::carry::delete(&root).expect("removed");
        fs::create_dir(&root).expect("and made again");
        heard_back_then_new(&heard, &root);
        let new = dir.path().join("New");
        fs::create_dir(&new).expect("another folder");
        orden_base::carry::replace(&root, &dir.path().join("Old")).expect("moved away");
        orden_base::carry::replace(&new, &root).expect("the other moved in");
        heard_back_then_new(&heard, &root);
    }
    #[cfg(unix)]
    #[test]
    fn a_root_that_is_a_link_is_watched_again_once_its_folder_is_back() {
        let dir = tempfile::tempdir().expect("a folder");
        let stick = dir.path().join("Stick");
        let root = dir.path().join("Space");
        fs::create_dir_all(&stick).expect("the folder on a stick");
        std::os::unix::fs::symlink(&stick, &root).expect("a linked space");
        let (_watch, heard) = waited(&root);
        let mut first = Vec::new();
        heard_until(&heard, &mut first, |all| all.iter().any(scan));
        let pulled = dir.path().join("Pulled");
        orden_base::carry::replace(&stick, &pulled).expect("the stick pulled out");
        let mut gone = Vec::new();
        heard_until(&heard, &mut gone, |all| all.iter().any(|one| one.said == Said::Gone));
        orden_base::carry::replace(&pulled, &stick).expect("the stick put back");
        heard_back_then_new(&heard, &stick);
    }
    #[cfg(unix)]
    #[test]
    fn a_root_that_is_a_link_to_a_folder_not_there_yet_is_watched_where_it_points_once_it_is() {
        let dir = tempfile::tempdir().expect("a folder");
        let stick = dir.path().join("Stick");
        let root = dir.path().join("Space");
        std::os::unix::fs::symlink(&stick, &root).expect("a link to a stick not in");
        let (_watch, heard) = waited(&root);
        fs::create_dir(&stick).expect("the stick comes in");
        heard_back_then_new(&heard, &stick);
    }
    #[cfg(unix)]
    #[test]
    fn a_root_that_is_a_link_turned_to_another_folder_is_read_as_that_folder() {
        let dir = tempfile::tempdir().expect("a folder");
        let (one, other) = (dir.path().join("One"), dir.path().join("Other"));
        fs::create_dir_all(&one).expect("a folder");
        fs::create_dir_all(&other).expect("another folder");
        let root = dir.path().join("Space");
        std::os::unix::fs::symlink(&one, &root).expect("a linked space");
        let (_watch, heard) = waited(&root);
        let mut first = Vec::new();
        heard_until(&heard, &mut first, |all| all.iter().any(scan));
        fs::remove_file(&root).expect("the link let go");
        std::os::unix::fs::symlink(&other, &root).expect("the link turned");
        heard_back_then_new(&heard, &other);
    }
    #[test]
    fn the_root_check_moves_a_root_only_on_what_it_saw() {
        use super::{turned, Looked, Rooted, Shared, Turn};
        let dir = tempfile::tempdir().expect("a folder");
        let root = Root::waiting(dir.path().join("Space"));
        fs::create_dir_all(&root.real).expect("a space");
        let shared = Shared::new(std::slice::from_ref(&root));
        let mut watcher =
            notify::recommended_watcher(|_: notify::Result<notify::Event>| {}).expect("a watcher");
        let at = root.real.clone();
        let folder = |id: &str| Looked::Folder { id: id.into(), at: at.clone() };
        let mut rooted = Rooted::Away;
        let mut turn = |rooted: &mut Rooted, now: Looked, again: bool| {
            turned(&mut watcher, &shared, 0, &root, rooted, now, again)
        };
        assert!(matches!(turn(&mut rooted, folder("one"), false), Some(Turn::Back(_))));
        let held = |id: &str| Rooted::Watched(id.into());
        assert_eq!(rooted, held("one"));
        assert!(turn(&mut rooted, Looked::Unknown, false).is_none());
        assert!(turn(&mut rooted, Looked::Unknown, true).is_none());
        assert_eq!(rooted, held("one"), "not known is not gone");
        assert!(turn(&mut rooted, folder("one"), false).is_none());
        assert!(matches!(turn(&mut rooted, folder("one"), true), Some(Turn::Again(_))));
        assert_eq!(rooted, held("one"), "the same folder read again whole");
        assert!(matches!(turn(&mut rooted, folder("two"), true), Some(Turn::Back(_))));
        assert_eq!(rooted, held("two"));
        assert!(matches!(turn(&mut rooted, folder("two"), true), Some(Turn::Again(_))));
        assert!(matches!(turn(&mut rooted, Looked::Gone, false), Some(Turn::Gone)));
        assert_eq!(rooted, Rooted::Away);
        for again in [false, true] {
            assert!(turn(&mut rooted, Looked::Unknown, again).is_none());
            assert!(turn(&mut rooted, Looked::Gone, again).is_none());
        }
        assert!(matches!(turn(&mut rooted, folder("three"), false), Some(Turn::Back(_))));
        let elsewhere = dir.path().join("Elsewhere");
        fs::create_dir_all(&elsewhere).expect("another folder");
        let moved = fs::canonicalize(&elsewhere).expect("its path");
        assert!(matches!(
            turn(&mut rooted, Looked::Folder { id: "three".into(), at: moved.clone() }, false),
            Some(Turn::Back(_))
        ));
        assert_eq!(rooted, Rooted::Watched("three".into()));
        assert_eq!(
            shared.watched(),
            std::slice::from_ref(&moved),
            "what is checked is what is watched"
        );
        assert!(matches!(turn(&mut rooted, Looked::Gone, false), Some(Turn::Gone)));
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_root_that_comes_and_goes_holds_one_watch() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(&root).expect("a space");
        let scans = |all: &[Heard]| all.iter().filter(|one| scan(one)).count();
        let (_watch, heard) = waited(&root);
        let mut all = Vec::new();
        heard_until(&heard, &mut all, |all| all.iter().any(scan));
        let away = dir.path().join("Away");
        for round in 1..=3 {
            orden_base::carry::replace(&root, &away).expect("taken away");
            heard_until(&heard, &mut all, |all| {
                all.iter().filter(|one| one.said == Said::Gone).count() >= round
            });
            orden_base::carry::replace(&away, &root).expect("put back");
            heard_until(&heard, &mut all, |all| scans(all) > round);
        }
        assert_eq!(scans(&all), 4, "{all:?}");
        assert_eq!(holders(&root), 1);
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_that_cannot_be_watched_is_left_out_and_nothing_else() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().expect("a folder");
        let (space, other) = (dir.path().join("Space"), dir.path().join("Other"));
        let locked = space.join("lost+found");
        for folder in [&locked, &space.join("Box"), &other] {
            fs::create_dir_all(folder).expect("a folder");
        }
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).expect("locked");
        let (tell, heard) = channel();
        let roots = [&space, &other].map(|dir| Root {
            given: dir.clone(),
            real: fs::canonicalize(dir).expect("a real path"),
        });
        let watched = watch(roots.to_vec(), Box::new(move |one| tell.send(one).is_ok()));
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("unlocked");
        let _watch = watched.expect("watching");
        assert_eq!(settled(&heard, &[&space, &other]).iter().filter(|one| scan(one)).count(), 2);
        orden_base::paths::put(space.join("Box").join("Plan.md"), "new").expect("written");
        orden_base::paths::put(other.join("Idea.md"), "new").expect("written");
        assert_eq!(
            said(&settled(&heard, &[&space, &other])),
            ["created Box/Plan.md", "created Idea.md"]
        );
    }
}
