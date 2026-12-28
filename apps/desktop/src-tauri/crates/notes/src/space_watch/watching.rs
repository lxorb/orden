use notify::event::{AccessKind, AccessMode, ModifyKind};
use notify::{ErrorKind, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use orden_base::gone::leads_nowhere;
use orden_base::paths::below;
use orden_base::Held as _;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use super::identity::folder_identity;
use super::known::{Seen, Space, Touched};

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
#[derive(Clone, Debug, Default, PartialEq, Eq)]
enum Rooted {
    Watched(String),
    #[default]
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
        Err(error) if leads_nowhere(&error) => return Looked::Gone,
        Err(_) => return Looked::Unknown,
    };
    match fs::metadata(&at) {
        Ok(meta) if !meta.is_dir() => Looked::Gone,
        Ok(_) => folder_identity(&at).map_or(Looked::Unknown, |id| Looked::Folder { id, at }),
        Err(error) if leads_nowhere(&error) => Looked::Gone,
        Err(_) => Looked::Unknown,
    }
}
fn turned(
    watcher: &mut RecommendedWatcher,
    shared: &Shared,
    index: usize,
    rooted: &mut Rooted,
    now: Looked,
    again: bool,
) -> Option<Turn> {
    let was = shared.path(index);
    let (id, at, came) = match (&*rooted, now) {
        (Rooted::Watched(_), Looked::Gone) => {
            let _ = watcher.unwatch(&was);
            *rooted = Rooted::Away;
            return Some(Turn::Gone);
        }
        (Rooted::Watched(id), Looked::Folder { id: now, at }) => {
            let came = *id != now || was != at;
            if !came && !again {
                return None;
            }
            let _ = watcher.unwatch(&was);
            (now, at, came)
        }
        (Rooted::Away, Looked::Folder { id, at }) => (id, at, true),
        (Rooted::Watched(_), Looked::Unknown) | (Rooted::Away, Looked::Gone | Looked::Unknown) => {
            return None;
        }
    };
    at.clone_into(&mut shared.lock().places[index].watched);
    let unwatched = arm(watcher, shared, index, &at);
    *rooted = Rooted::Watched(id);
    Some(if came { Turn::Back(unwatched) } else { Turn::Again(unwatched) })
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Unwatched {
    Folders,
    Limit,
}
pub type Sink = Box<dyn FnMut(&Root, Heard) -> bool + Send>;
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
        let mut watcher = self.watcher.held();
        for at in 0..self.shared.roots.len() {
            let _ = watcher.unwatch(&self.shared.path(at));
        }
    }
}
#[derive(Default)]
struct Kept {
    rooted: Rooted,
    unwatched: Option<Unwatched>,
    space: Space,
    released: BTreeSet<PathBuf>,
    failed_at: Option<Instant>,
}
impl Kept {
    fn becomes(&mut self, space: Space) {
        self.released.clear();
        self.space = space;
    }
}
pub struct Armed {
    shared: Arc<Shared>,
    watcher: RecommendedWatcher,
    kept: Vec<Kept>,
}
pub fn armed(roots: Vec<Root>) -> Result<Armed, String> {
    let kept = roots.iter().map(|_| Kept::default()).collect();
    let shared = Arc::new(Shared::new(roots));
    let hearing = Arc::clone(&shared);
    let watcher = notify::recommended_watcher(move |event| hearing.heard(event))
        .map_err(|error| format!("could not watch the spaces: {error}"))?;
    Ok(Armed { shared, watcher, kept }.arm(false))
}
impl Armed {
    fn arm(mut self, again: bool) -> Self {
        for (at, kept) in self.kept.iter_mut().enumerate() {
            let now = look(&self.shared.roots[at]);
            let turn = turned(&mut self.watcher, &self.shared, at, &mut kept.rooted, now, again);
            if let Some(Turn::Back(unwatched) | Turn::Again(unwatched)) = turn {
                kept.unwatched = unwatched;
            }
        }
        self
    }
    pub fn start(self, sink: Sink) -> Watch {
        let Self { shared, watcher, kept } = self;
        let watcher = Arc::new(Mutex::new(watcher));
        let (working, using) = (Arc::clone(&shared), Arc::clone(&watcher));
        orden_base::lane::aside(move || work(&working, &using, sink, kept));
        Watch { shared, watcher }
    }
    pub fn replacing(self, old: &mut Option<Watch>) -> Self {
        if self.kept.iter().all(|one| one.unwatched != Some(Unwatched::Limit)) {
            return self;
        }
        let Some(old) = old.take() else {
            return self;
        };
        old.let_go();
        self.arm(true)
    }
    pub fn start_in(self, running: &mut HashMap<PathBuf, Watch>, key: PathBuf, sink: Sink) {
        let mut old = running.remove(&key);
        running.insert(key, self.replacing(&mut old).start(sink));
    }
}
fn arm(
    watcher: &mut RecommendedWatcher,
    shared: &Shared,
    index: usize,
    at: &Path,
) -> Option<Unwatched> {
    let done = watcher.watch(at, RecursiveMode::Recursive);
    let left_out = std::mem::take(&mut shared.lock().places[index].told.failed);
    let unwatched = match &done {
        Ok(()) if !left_out => return None,
        Err(error) if matches!(error.kind, ErrorKind::MaxFilesWatch) => Unwatched::Limit,
        _ => Unwatched::Folders,
    };
    let given = shared.roots[index].given.display();
    eprintln!("orden: could not watch all of {given}: {done:?}");
    Some(unwatched)
}
fn work(shared: &Shared, watcher: &Mutex<RecommendedWatcher>, mut sink: Sink, mut kept: Vec<Kept>) {
    let mut tell = |one: Heard| {
        let on = !shared.stopped() && sink(&shared.roots[one.root], one);
        if !on {
            shared.stop();
        }
        on
    };
    for (at, one) in kept.iter_mut().enumerate() {
        if one.rooted == Rooted::Away {
            continue;
        }
        one.space = Space::read(&shared.path(at));
        if !tell(Heard { unwatched: one.unwatched, ..Heard::said(at, Said::Scan) }) {
            return;
        }
    }
    while let Some(batch) = shared.next() {
        let mut heard = Vec::new();
        for (at, (one, told)) in kept.iter_mut().zip(&batch.told).enumerate() {
            let failing =
                told.failed && one.failed_at.is_none_or(|when| when.elapsed() >= FAILED_GAP);
            if failing {
                one.failed_at = Some(Instant::now());
            }
            let again = told.rescan || failing || told.raw >= OVERFLOWING;
            let now = look(&shared.roots[at]);
            let turn = {
                let mut watcher = watcher.held();
                if shared.stopped() {
                    return;
                }
                turned(&mut watcher, shared, at, &mut one.rooted, now, again)
            };
            let path = &shared.path(at);
            let changes =
                |seen: &[Seen]| Heard { seen: seen.to_vec(), ..Heard::said(at, Said::Changes) };
            match turn {
                Some(Turn::Gone) => {
                    one.becomes(Space::default());
                    heard.push(Heard::said(at, Said::Gone));
                }
                Some(Turn::Back(unwatched)) => {
                    one.becomes(Space::read(path));
                    heard.push(Heard { unwatched, ..Heard::said(at, Said::Scan) });
                }
                Some(Turn::Again(unwatched)) => {
                    one.released.clear();
                    let mut moves = one.space.read_again(path, &told.touched);
                    moves.retain(|one| matches!(one, Seen::Renamed { .. }));
                    heard.extend(moves.chunks(MOST_CHANGES).map(changes));
                    heard.push(Heard { unwatched, ..Heard::said(at, Said::Scan) });
                }
                None if one.rooted == Rooted::Away || told.touched.is_empty() => {}
                None => {
                    let settled = one.space.settle(path, &told.touched, batch.cut, &one.released);
                    shared.touch_again(at, &settled.waiting);
                    one.released = settled.waiting.into_iter().collect();
                    heard.extend(settled.seen.chunks(MOST_CHANGES).map(changes));
                    if settled.unsure {
                        heard.push(Heard::said(at, Said::Scan));
                    }
                }
            }
        }
        moved_across(&shared.roots, &mut heard);
        heard.retain(|one| !one.seen.is_empty() || one.said != Said::Changes);
        if !heard.into_iter().all(&mut tell) {
            return;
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
    let mut carried: Vec<(usize, PathBuf)> = Vec::new();
    for one in heard.iter_mut() {
        for seen in &mut one.seen {
            let Seen::Created(to) = seen else {
                continue;
            };
            let theirs =
                |(root, _, id): &(_, _, String)| *root != one.root && to.id.as_ref() == Some(id);
            if let Some(at) = left.iter().position(theirs) {
                let (root, rel, _) = left.remove(at);
                *seen = Seen::Renamed { from: roots[root].given.join(&rel), to: to.clone() };
                carried.push((root, rel));
            }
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
    fn said(root: usize, said: Said) -> Self {
        Self { root, seen: Vec::new(), said, unwatched: None }
    }
}
struct Shared {
    roots: Vec<Root>,
    queue: Mutex<Queue>,
    wake: Condvar,
}
#[derive(Default)]
struct Queue {
    places: Vec<Place>,
    since: Option<(Instant, Instant)>,
    stopped: bool,
}
struct Place {
    watched: PathBuf,
    told: Told,
}
#[derive(Default)]
struct Told {
    touched: Touched,
    raw: usize,
    rescan: bool,
    failed: bool,
}
struct Batch {
    told: Vec<Told>,
    cut: bool,
}
impl Queue {
    fn batch(&mut self, cut: bool) -> Batch {
        self.since = None;
        let told = self.places.iter_mut().map(|one| std::mem::take(&mut one.told)).collect();
        Batch { told, cut }
    }
}
impl Shared {
    fn new(roots: Vec<Root>) -> Self {
        let place = |root: &Root| Place { watched: root.real.clone(), told: Told::default() };
        let places = roots.iter().map(place).collect();
        let queue = Mutex::new(Queue { places, ..Queue::default() });
        Self { roots, queue, wake: Condvar::new() }
    }
    fn lock(&self) -> MutexGuard<'_, Queue> {
        self.queue.held()
    }
    fn path(&self, root: usize) -> PathBuf {
        self.lock().places[root].watched.clone()
    }
    fn stop(&self) {
        let mut queue = self.lock();
        queue.stopped = true;
        drop(queue.batch(false));
        self.wake.notify_all();
    }
    fn stopped(&self) -> bool {
        self.lock().stopped
    }
    fn heard(&self, event: notify::Result<notify::Event>) {
        let mut queue = self.lock();
        if queue.stopped {
            return;
        }
        match event {
            Err(error) => self.named(&mut queue, &error.paths, |told| told.failed = true),
            Ok(event) => {
                if matches!(
                    event.kind,
                    EventKind::Access(kind) if kind != AccessKind::Close(AccessMode::Write)
                ) {
                    return;
                }
                if event.need_rescan() {
                    self.named(&mut queue, &event.paths, |told| told.rescan = true);
                }
                let left = matches!(
                    event.kind,
                    EventKind::Modify(ModifyKind::Name(_)) | EventKind::Remove(_)
                );
                for path in &event.paths {
                    let mut places = self.roots.iter().zip(&mut queue.places);
                    let found = places.find_map(|(root, place)| {
                        root.inside(&place.watched, path).map(|rel| (&mut place.told, rel))
                    });
                    if let Some((told, rel)) = found {
                        *told.touched.entry(rel).or_default() |= left;
                        told.raw += 1;
                    }
                }
            }
        }
        let now = Instant::now();
        queue.since = Some((queue.since.map_or(now, |(first, _)| first), now));
        self.wake.notify_one();
    }
    fn named(&self, queue: &mut Queue, paths: &[PathBuf], tell: impl Fn(&mut Told)) {
        let names = |(root, place): &(&Root, &mut Place)| {
            paths.iter().any(|path| root.inside(&place.watched, path).is_some())
        };
        let none = !self.roots.iter().zip(&mut queue.places).any(|one| names(&one));
        for one in self.roots.iter().zip(&mut queue.places) {
            if none || names(&one) {
                tell(&mut one.1.told);
            }
        }
    }
    fn touch_again(&self, root: usize, paths: &[PathBuf]) {
        if paths.is_empty() {
            return;
        }
        let mut queue = self.lock();
        queue.places[root].told.touched.extend(paths.iter().map(|path| (path.clone(), true)));
        let now = Instant::now();
        queue.since.get_or_insert((now, now));
    }
    fn next(&self) -> Option<Batch> {
        let mut queue = self.lock();
        while !queue.stopped {
            let now = Instant::now();
            let due = queue.since.map(|(first, last)| (last + QUIET).min(first + LONGEST));
            if due.is_some_and(|due| now >= due) {
                let cut = queue.since.is_some_and(|(_, last)| now < last + QUIET);
                return Some(queue.batch(cut));
            }
            let (woken, timed) = self
                .wake
                .wait_timeout(queue, due.map_or(ROOT_CHECK, |due| due - now))
                .unwrap_or_else(PoisonError::into_inner);
            queue = woken;
            if timed.timed_out() && queue.since.is_none() && !queue.stopped {
                return Some(queue.batch(false));
            }
        }
        None
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use orden_base::carry::replace;
    use orden_base::paths::put;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc::{channel, Receiver};

    fn scan(one: &Heard) -> bool {
        one.said == Said::Scan
    }
    fn heard_until(heard: &Receiver<Heard>, all: &mut Vec<Heard>, done: impl Fn(&[Heard]) -> bool) {
        let until = Instant::now() + Duration::from_secs(10);
        while !done(all) {
            let one = heard.recv_timeout(until.saturating_duration_since(Instant::now()));
            all.push(one.unwrap_or_else(|_| panic!("not heard in time: {all:?}")));
        }
    }
    fn heard_said(heard: &Receiver<Heard>, said: Said) -> Vec<Heard> {
        let mut all = Vec::new();
        heard_until(heard, &mut all, |all| all.iter().any(|one| one.said == said));
        all
    }
    fn marker() -> String {
        static MARKERS: AtomicU64 = AtomicU64::new(0);
        format!("Marker-{}.md", MARKERS.fetch_add(1, Ordering::Relaxed))
    }
    fn settled(heard: &Receiver<Heard>, roots: &[&Path]) -> Vec<Heard> {
        let (mut all, mut named) = (Vec::new(), 0);
        while named < 2 {
            let marker = marker();
            for root in roots {
                put(root.join(&marker), "").expect("a marker");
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
    fn ready(dirs: &[&Path]) -> Armed {
        armed(dirs.iter().map(|dir| Root::waiting(dir.to_path_buf())).collect()).expect("armed")
    }
    fn telling() -> (Sink, Receiver<Heard>) {
        let (tell, heard) = channel();
        (Box::new(move |_, one| tell.send(one).is_ok()), heard)
    }
    fn watching(dirs: &[&Path]) -> (Watch, Receiver<Heard>) {
        let (sink, heard) = telling();
        (ready(dirs).start(sink), heard)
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
    fn a_watch_takes_the_old_ones_place_only_past_the_limit() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = fs::canonicalize(dir.path()).expect("a real path");
        fs::create_dir(root.join("Deep")).expect("a folder");
        let mut old = Some(ready(&[&root]).start(Box::new(|_, _| true)));
        let mut made = ready(&[&root]).replacing(&mut old);
        assert_eq!(made.kept[0].unwatched, None);
        assert_eq!(holders(&root.join("Deep")), 2, "nothing refused, nothing let go");
        made.kept[0].unwatched = Some(Unwatched::Limit);
        let mut running = HashMap::from([(root.clone(), old.expect("the old one"))]);
        let (sink, heard) = telling();
        made.start_in(&mut running, root.clone(), sink);
        assert_eq!(running.len(), 1);
        assert_eq!(holders(&root.join("Deep")), 1, "the old one's are free");
        let first = settled(&heard, &[&root]);
        assert!(scan(&first[0]));
        assert_eq!(first[0].unwatched, None);
        put(root.join("Deep").join("Later.md"), "words").expect("a note");
        assert_eq!(said(&settled(&heard, &[&root])), ["created Deep/Later.md"]);
    }
    #[test]
    fn a_note_is_heard_through_its_whole_life() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        put(root.join("Plan.md"), "words").expect("a note");
        let (_watch, heard) = watching(&[root]);
        let first = settled(&heard, &[root]);
        assert_eq!(first.len(), 1);
        assert!(scan(&first[0]), "the watch says it is ready to be caught up");
        put(root.join("Idea.md"), "new").expect("made");
        assert_eq!(said(&settled(&heard, &[root])), ["created Idea.md"]);
        put(root.join("Idea.md"), "new, and longer").expect("written");
        assert_eq!(said(&settled(&heard, &[root])), ["modified Idea.md"]);
        replace(&root.join("Idea.md"), &root.join("Thought.md")).expect("renamed");
        assert_eq!(said(&settled(&heard, &[root])), ["renamed Idea.md Thought.md"]);
        fs::create_dir(root.join("Box")).expect("a folder");
        assert_eq!(said(&settled(&heard, &[root])), ["created Box"]);
        replace(&root.join("Thought.md"), &root.join("Box").join("Thought.md")).expect("moved");
        assert_eq!(said(&settled(&heard, &[root])), ["renamed Thought.md Box/Thought.md"]);
        orden_base::kept::delete_own_file(root.join("Box").join("Thought.md")).expect("deleted");
        assert_eq!(said(&settled(&heard, &[root])), ["removed Box/Thought.md"]);
        replace(&root.join("Box"), &root.join("Tmp")).expect("renamed");
        fs::create_dir(root.join("Tmp").join("Night")).expect("made");
        replace(&root.join("Tmp"), &root.join("Box")).expect("renamed back");
        let back = said(&settled(&heard, &[root]));
        assert!(back.iter().any(|one| one.ends_with("/Night")), "{back:?}");
    }
    #[test]
    fn a_note_moved_to_another_space_is_renamed_into_it_and_not_removed() {
        let dir = tempfile::tempdir().expect("a folder");
        let (one, two) = (dir.path().join("One"), dir.path().join("Two"));
        for space in [&one, &two] {
            fs::create_dir_all(space).expect("a space");
        }
        put(one.join("Diary.md"), "words").expect("a note");
        let (_watch, heard) = watching(&[&one, &two]);
        assert_eq!(settled(&heard, &[&one, &two]).len(), 2);
        replace(&one.join("Diary.md"), &two.join("Diary.md")).expect("moved");
        let after = settled(&heard, &[&one, &two]);
        let from = slash(&one.join("Diary.md"));
        assert_eq!(said(&after), [format!("renamed {from} Diary.md")]);
        assert!(after.iter().all(|heard| heard.root == 1), "{after:?}");
    }
    #[test]
    fn a_burst_is_heard_in_bounded_batches() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        let (_watch, heard) = watching(&[root]);
        assert!(scan(&settled(&heard, &[root])[0]));
        let started = Instant::now();
        for at in 0..1000 {
            put(root.join(format!("note-{at:04}.md")), format!("note {at}")).expect("a note");
        }
        let burst = settled(&heard, &[root]);
        let batches = started.elapsed().as_millis() / QUIET.as_millis() + 1;
        assert!(burst.len() as u128 <= 2 * batches, "{} messages of {batches}", burst.len());
        for one in &burst {
            assert!(one.seen.len() <= MOST_CHANGES, "{} in one message", one.seen.len());
        }
        let named = said(&burst).iter().filter(|one| one.starts_with("created")).count();
        assert!(burst.iter().any(scan) || named == 1000, "{named} named, no listing");
    }
    #[test]
    fn a_root_that_goes_is_gone_and_nothing_else() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(&root).expect("a space");
        put(root.join("Plan.md"), "words").expect("a note");
        let (_watch, heard) = watching(&[&root]);
        assert!(scan(&settled(&heard, &[&root])[0]));
        let renamed = dir.path().join("Renamed");
        replace(&root, &renamed).expect("the space renamed");
        put(renamed.join("Idea.md"), "new").expect("written in");
        let after = heard_said(&heard, Said::Gone);
        assert!(after.iter().all(|one| one.seen.is_empty()), "{after:?}");
    }
    fn heard_back_then_new(heard: &Receiver<Heard>, root: &Path) {
        let (marker, mut all) = (marker(), heard_said(heard, Said::Scan));
        put(root.join(&marker), "new").expect("written in");
        let created = format!("created {marker}");
        heard_until(heard, &mut all, |all| said(all).contains(&created));
        assert_eq!(all.iter().filter(|one| scan(one)).count(), 1, "{all:?}");
    }
    #[test]
    fn a_root_that_comes_goes_or_is_another_folder_is_watched_again_and_read_once() {
        let dir = tempfile::tempdir().expect("a folder");
        let [root, away, new] = ["Space", "Away", "New"].map(|name| dir.path().join(name));
        let (_watch, heard) = watching(&[&root]);
        fs::create_dir(&root).expect("the folder comes");
        heard_back_then_new(&heard, &root);
        replace(&root, &away).expect("the folder taken away");
        heard_said(&heard, Said::Gone);
        replace(&away, &root).expect("the folder put back");
        heard_back_then_new(&heard, &root);
        orden_base::carry::delete(&root).expect("removed");
        fs::create_dir(&root).expect("and made again");
        heard_back_then_new(&heard, &root);
        fs::create_dir(&new).expect("another folder");
        replace(&root, &away).expect("moved away");
        replace(&new, &root).expect("the other moved in");
        heard_back_then_new(&heard, &root);
    }
    #[cfg(unix)]
    #[test]
    fn a_root_that_is_a_link_is_watched_where_it_points_whenever_that_is_there() {
        let dir = tempfile::tempdir().expect("a folder");
        let [root, stick, pulled, other] =
            ["Space", "Stick", "Pulled", "Other"].map(|name| dir.path().join(name));
        std::os::unix::fs::symlink(&stick, &root).expect("a link to a stick not in");
        let (_watch, heard) = watching(&[&root]);
        fs::create_dir(&stick).expect("the stick comes in");
        heard_back_then_new(&heard, &stick);
        replace(&stick, &pulled).expect("the stick pulled out");
        heard_said(&heard, Said::Gone);
        replace(&pulled, &stick).expect("the stick put back");
        heard_back_then_new(&heard, &stick);
        fs::create_dir(&other).expect("another folder");
        orden_base::kept::delete_own_file(&root).expect("the link let go");
        std::os::unix::fs::symlink(&other, &root).expect("the link turned");
        heard_back_then_new(&heard, &other);
    }
    #[test]
    fn the_root_check_moves_a_root_only_on_what_it_saw() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = Root::waiting(dir.path().join("Space"));
        fs::create_dir_all(&root.real).expect("a space");
        let shared = Shared::new(vec![root.clone()]);
        let mut watcher =
            notify::recommended_watcher(|_: notify::Result<notify::Event>| {}).expect("a watcher");
        let folder = |id: &str| Looked::Folder { id: id.into(), at: root.real.clone() };
        let mut rooted = Rooted::Away;
        let mut turn = |rooted: &mut Rooted, now: Looked, again: bool| {
            turned(&mut watcher, &shared, 0, rooted, now, again)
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
        let there = Looked::Folder { id: "three".into(), at: moved.clone() };
        assert!(matches!(turn(&mut rooted, there, false), Some(Turn::Back(_))));
        assert_eq!(rooted, held("three"));
        assert_eq!(shared.path(0), moved, "what is checked is what is watched");
        assert!(matches!(turn(&mut rooted, Looked::Gone, false), Some(Turn::Gone)));
    }
    #[cfg(target_os = "linux")]
    #[test]
    fn a_root_that_comes_and_goes_holds_one_watch() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, away) = (dir.path().join("Space"), dir.path().join("Away"));
        fs::create_dir_all(&root).expect("a space");
        let (_watch, heard) = watching(&[&root]);
        let mut scans = heard_said(&heard, Said::Scan).len();
        for _ in 0..3 {
            replace(&root, &away).expect("taken away");
            heard_said(&heard, Said::Gone);
            replace(&away, &root).expect("put back");
            scans += heard_said(&heard, Said::Scan).len();
        }
        assert_eq!(scans, 4);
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
        let (_watch, heard) = watching(&[&space, &other]);
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).expect("unlocked");
        assert_eq!(settled(&heard, &[&space, &other]).iter().filter(|one| scan(one)).count(), 2);
        put(space.join("Box").join("Plan.md"), "new").expect("written");
        put(other.join("Idea.md"), "new").expect("written");
        assert_eq!(
            said(&settled(&heard, &[&space, &other])),
            ["created Box/Plan.md", "created Idea.md"]
        );
    }
}
