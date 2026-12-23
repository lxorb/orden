use std::fs::{self, File, OpenOptions, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const FILE: &str = "app.lock";
const STARTS: &str = "starts";
const HOLDER: &str = "holder";
const GIVEN: [&str; 3] = ["new", "once", "twice"];
const HALF_WRITTEN: &str = ".orden.tmp";
const LOOKS_EVERY: Duration = Duration::from_millis(250);
const TAKES_WITHIN: Duration = Duration::from_secs(5);
const STARTS_WITHIN: Duration = Duration::from_secs(30);
const WRITTEN_WITHIN: Duration = Duration::from_secs(3600);

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Start {
    pub argv: Vec<String>,
    pub cwd: String,
}
#[derive(Clone, Debug)]
pub struct Ticket {
    folder: PathBuf,
    id: String,
}
impl Ticket {
    fn written(folder: &Path, start: &Start, nth: usize) -> Result<Self, String> {
        let mut made = fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut made, 0o700);
        made.recursive(true).create(folder).map_err(|error| error.to_string())?;
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let id = format!("{now:020}-{}-{nth}", std::process::id());
        let ticket = Self { folder: folder.to_path_buf(), id };
        let words = format!("{}\0{}", start.cwd, start.argv.join("\0"));
        crate::paths::write_privately(&ticket.at(0), words.as_bytes())?;
        Ok(ticket)
    }
    fn at(&self, given: usize) -> PathBuf {
        self.folder.join(format!("{}.{}", self.id, GIVEN[given]))
    }
    fn stands(&self) -> bool {
        (0..GIVEN.len()).any(|given| self.at(given).try_exists().unwrap_or(true))
    }
    fn untaken(&self) -> bool {
        self.at(0).exists()
    }
    fn given(&self) -> Option<Start> {
        let before = (0..GIVEN.len()).find(|given| self.at(*given).exists())?;
        if before + 1 == GIVEN.len() {
            crate::logs::note(
                "error",
                "lifecycle: what a start brought was given twice and not shown, so it is given up",
            );
            self.done();
            return None;
        }
        crate::carry::replace(&self.at(before), &self.at(before + 1)).ok()?;
        let words = fs::read_to_string(self.at(before + 1)).ok()?;
        let mut words = words.split('\0').map(str::to_owned);
        Some(Start { cwd: words.next()?, argv: words.collect() })
    }
    pub fn done(&self) {
        for given in 0..GIVEN.len() {
            let _ = fs::remove_file(self.at(given));
        }
    }
}
#[derive(Clone)]
pub struct Heard {
    pub start: Start,
    pub ticket: Option<Ticket>,
}
pub enum Come {
    Ours(DataFolder),
    Shown,
    Untold(String),
}
pub struct Starting {
    data: Option<PathBuf>,
    own: Vec<(Start, Result<Ticket, String>)>,
}
impl Starting {
    pub fn new(data: Option<PathBuf>, own: Vec<Start>) -> Self {
        let folder = data.as_ref().map(|data| data.join(STARTS));
        let written = |(nth, start): (usize, Start)| {
            let ticket = match &folder {
                Some(folder) => Ticket::written(folder, &start, nth),
                None => Err(NO_FOLDER.to_owned()),
            };
            (start, ticket)
        };
        Self { own: own.into_iter().enumerate().map(written).collect(), data }
    }
    pub fn take(&self) -> Option<Come> {
        let Some(data) = &self.data else {
            return Some(self.ours(None, Some(NO_FOLDER.to_owned())));
        };
        match locked(&data.join(FILE)) {
            Ok(None) if self.shown() => Some(Come::Shown),
            Ok(None) => {
                let untold = self.own.iter().find_map(|(_, ticket)| ticket.as_ref().err());
                untold.cloned().map(Come::Untold)
            }
            Ok(lock) => Some(self.ours(lock, None)),
            Err(error) => {
                Some(self.ours(None, Some(format!("the data folder could not be locked: {error}"))))
            }
        }
    }
    pub fn wait<T>(&self, mut stop: impl FnMut() -> Option<T>) -> Result<Come, T> {
        loop {
            if let Some(come) = self.take() {
                return Ok(come);
            }
            if let Some(why) = stop() {
                return Err(why);
            }
            until_the_next_look();
        }
    }
    pub fn unanswered(&self) -> impl FnMut() -> Option<()> + '_ {
        let (mut since, mut last) = (Instant::now(), None);
        move || {
            let holder = self.holder();
            if holder != last {
                (since, last) = (Instant::now(), holder);
            }
            let within = match last.as_ref().map(|(_, stage)| stage.as_str()) {
                Some(ENDING) => return None,
                Some(UP) => TAKES_WITHIN,
                _ => STARTS_WITHIN,
            };
            (since.elapsed() > within && self.untaken()).then_some(())
        }
    }
    pub fn done(&self) {
        self.own.iter().flat_map(|(_, ticket)| ticket).for_each(Ticket::done);
    }
    pub fn may_end(&self) -> Option<u32> {
        self.holder()?.0
    }
    pub fn end(&self, pid: u32) -> bool {
        ended(pid, || self.held() && self.may_end() == Some(pid) && self.untaken())
    }
    fn held(&self) -> bool {
        self.data.as_ref().is_some_and(|data| matches!(locked(&data.join(FILE)), Ok(None)))
    }
    fn shown(&self) -> bool {
        self.own.iter().all(|(_, ticket)| ticket.as_ref().is_ok_and(|ticket| !ticket.stands()))
    }
    fn untaken(&self) -> bool {
        self.own.iter().flat_map(|(_, ticket)| ticket).any(Ticket::untaken)
    }
    fn holder(&self) -> Option<(Option<u32>, String)> {
        let said = fs::read_to_string(self.data.as_ref()?.join(STARTS).join(HOLDER)).ok()?;
        let mut said = said.split(' ');
        let (pid, seen_from, stage) = (said.next()?, said.next()?, said.next()?);
        let pid = pid.parse().ok().filter(|pid| *pid > 1 && *pid != std::process::id());
        Some((pid.filter(|_| seen_from == pids_seen_from()), stage.to_owned()))
    }
    fn ours(&self, lock: Option<File>, unheld: Option<String>) -> Come {
        let still = |(start, ticket): &(Start, Result<Ticket, String>)| {
            let ticket = ticket.as_ref().ok().cloned();
            ticket
                .as_ref()
                .is_none_or(|ticket| ticket.given().is_some() || ticket.stands())
                .then(|| Heard { start: start.clone(), ticket })
        };
        let own: Vec<_> = self.own.iter().filter_map(still).collect();
        if own.is_empty() {
            return Come::Shown;
        }
        let starts = self.data.as_ref().filter(|_| lock.is_some()).map(|data| data.join(STARTS));
        let folder = DataFolder { _lock: lock, starts, unheld, own };
        folder.says(STARTING);
        Come::Ours(folder)
    }
}
pub fn until_the_next_look() {
    std::thread::sleep(LOOKS_EVERY);
}
const NO_FOLDER: &str = "the system names no folder for the app's data";
const STARTING: &str = "starting";
pub const UP: &str = "up";
pub const ENDING: &str = "ending";
fn pids_seen_from() -> String {
    let space = fs::read_link("/proc/self/ns/pid").unwrap_or_default();
    space.to_string_lossy().into_owned()
}
pub struct DataFolder {
    _lock: Option<File>,
    starts: Option<PathBuf>,
    unheld: Option<String>,
    pub own: Vec<Heard>,
}
impl DataFolder {
    pub fn unheld(&self) -> Option<&str> {
        self.unheld.as_deref()
    }
    pub fn says(&self, stage: &str) {
        if let Some(starts) = &self.starts {
            let holder = starts.join(HOLDER);
            let _ = fs::remove_file(&holder);
            let said = format!("{} {} {stage}", std::process::id(), pids_seen_from());
            let _ = crate::paths::write_privately(&holder, said.as_bytes());
        }
    }
    pub fn left(&self) -> Vec<Heard> {
        for one in self.starts.iter().flat_map(fs::read_dir).flatten().flatten() {
            let half = one.file_name().to_string_lossy().ends_with(HALF_WRITTEN);
            let at = one.metadata().and_then(|meta| meta.modified()).ok();
            if half && at.and_then(|at| at.elapsed().ok()).is_some_and(|age| age > WRITTEN_WITHIN) {
                let _ = fs::remove_file(one.path());
            }
        }
        self.given(&GIVEN)
    }
    pub fn heard(&self) -> Vec<Heard> {
        self.given(&GIVEN[..1])
    }
    pub fn waited_for(&self) -> bool {
        !self.others(&GIVEN[..1]).is_empty()
    }
    fn others(&self, given: &[&str]) -> Vec<Ticket> {
        let Some(folder) = &self.starts else { return Vec::new() };
        let own = |id: &str| self.own.iter().flat_map(|one| &one.ticket).any(|one| one.id == id);
        let names = fs::read_dir(folder).into_iter().flatten().flatten();
        let mut others: Vec<_> = names
            .filter_map(|one| {
                let name = one.file_name().into_string().ok()?;
                let (id, last) = name.split_once('.')?;
                let other = given.contains(&last) && !own(id);
                other.then(|| Ticket { folder: folder.clone(), id: id.to_owned() })
            })
            .collect();
        others.sort_by(|one, two| one.id.cmp(&two.id));
        others
    }
    fn given(&self, given: &[&str]) -> Vec<Heard> {
        let others = self.others(given).into_iter();
        others
            .filter_map(|one| one.given().map(|start| Heard { start, ticket: Some(one) }))
            .collect()
    }
}
fn locked(path: &Path) -> io::Result<Option<File>> {
    if let Some(data) = path.parent() {
        fs::create_dir_all(data)?;
    }
    let file = OpenOptions::new().read(true).write(true).create(true).truncate(false).open(path)?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(error)) if error.kind() == io::ErrorKind::Interrupted => Ok(None),
        Err(TryLockError::Error(error)) => Err(error),
    }
}
#[cfg(windows)]
#[allow(unsafe_code, reason = "a process is ended through TerminateProcess")]
fn ended(pid: u32, sure: impl FnOnce() -> bool) -> bool {
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE,
    };

    const GOING: u32 = 10_000;
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) else {
            return false;
        };
        let gone = sure()
            && TerminateProcess(process, 1).is_ok()
            && WaitForSingleObject(process, GOING) == WAIT_OBJECT_0;
        let _ = CloseHandle(process);
        gone
    }
}
#[cfg(all(desktop, unix))]
#[allow(unsafe_code, reason = "a process is ended through kill, which only the C library offers")]
fn ended(pid: u32, sure: impl FnOnce() -> bool) -> bool {
    i32::try_from(pid).is_ok_and(|pid| sure() && unsafe { libc::kill(pid, libc::SIGKILL) } == 0)
}
#[cfg(mobile)]
fn ended(_: u32, _: impl FnOnce() -> bool) -> bool {
    false
}
