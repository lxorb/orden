use orden_base::real::{held_at, real_spelling, space_roots, Held};
use orden_base::Held as _;
use std::ffi::OsStr;
use std::fmt::Write as _;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager as _};

use crate::approvals::{self, Asking};
use crate::family::{self, Family};
use crate::grants::{Grant, Lease, Mode, Scope, Spaces};
use crate::stop::{self, Since};
use crate::verbs::{Answer, Category, Code, Ended, Process, ProcessDone, ProcessEntry, ProcessOp};
use crate::Caller;

const WAIT: u64 = 60_000;
const MOST_WAIT: u64 = 120_000;
const MOST_READ_WAIT: u64 = 30_000;
const MOST_OUTPUT: usize = 100_000;
const KEPT: usize = 1_000_000;
const MOST_RUNNING: usize = 8;
const DRAINING: Duration = Duration::from_secs(1);
static NEXT: AtomicU64 = AtomicU64::new(1);
static STARTED: Mutex<Vec<Arc<Started>>> = Mutex::new(Vec::new());
static CLOSING: AtomicBool = AtomicBool::new(false);
fn started() -> MutexGuard<'static, Vec<Arc<Started>>> {
    STARTED.held()
}
struct Started {
    id: String,
    agent: String,
    thread: Option<String>,
    lease: Option<Lease>,
    session: String,
    program: String,
    args: Vec<String>,
    at: u64,
    kept: bool,
    child: Mutex<Option<Child>>,
    family: Family,
    input: Mutex<Option<Feed>>,
    killed: AtomicBool,
    said: Mutex<Said>,
    heard: Condvar,
}
struct Feed {
    words: mpsc::Sender<Vec<u8>>,
    unread: Arc<AtomicUsize>,
}
impl Feed {
    fn new(mut pipe: ChildStdin) -> Self {
        let (words, heard) = mpsc::channel::<Vec<u8>>();
        let unread = Arc::new(AtomicUsize::new(0));
        let left = Arc::clone(&unread);
        std::thread::spawn(move || {
            for chunk in heard {
                let done = pipe.write_all(&chunk).and_then(|()| pipe.flush());
                left.fetch_sub(chunk.len(), Ordering::SeqCst);
                if done.is_err() {
                    return;
                }
            }
        });
        Self { words, unread }
    }
    fn give(&self, words: &str) -> Result<(), Unfed> {
        let unread = self.unread.load(Ordering::SeqCst);
        if unread > 0 && unread + words.len() > KEPT {
            return Err(Unfed::Unread(unread));
        }
        self.unread.fetch_add(words.len(), Ordering::SeqCst);
        self.words.send(words.as_bytes().to_vec()).map_err(|_| Unfed::Closed)
    }
}
enum Unfed {
    Unread(usize),
    Closed,
}
#[derive(Default)]
struct Said {
    out: Stream,
    err: Stream,
    open: u8,
    ended: bool,
    code: Option<i32>,
}
#[derive(Default)]
struct Stream {
    bytes: Vec<u8>,
    dropped: u64,
}
impl Stream {
    fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend_from_slice(chunk);
        if self.bytes.len() > 2 * KEPT {
            let over = self.bytes.len() - KEPT;
            self.bytes.drain(..over);
            self.dropped += u64::try_from(over).unwrap_or(u64::MAX);
        }
    }
    fn total(&self) -> u64 {
        self.dropped + u64::try_from(self.bytes.len()).unwrap_or(u64::MAX)
    }
    fn after(&self, since: u64) -> (String, u64, bool) {
        let skipped = since < self.dropped;
        let from = usize::try_from(since.saturating_sub(self.dropped))
            .unwrap_or(usize::MAX)
            .min(self.bytes.len());
        let from = whole_from(&self.bytes, from);
        let rest = &self.bytes[from..];
        let cut = rest.len() > MOST_OUTPUT;
        let end = whole_to(rest, rest.len().min(MOST_OUTPUT));
        let next = self.dropped + u64::try_from(from + end).unwrap_or(u64::MAX);
        (String::from_utf8_lossy(&rest[..end]).into_owned(), next, skipped || cut)
    }
    fn end(&self) -> (String, bool) {
        let from = whole_from(&self.bytes, self.bytes.len().saturating_sub(MOST_OUTPUT));
        (String::from_utf8_lossy(&self.bytes[from..]).into_owned(), from > 0 || self.dropped > 0)
    }
}
fn whole_from(bytes: &[u8], at: usize) -> usize {
    let mut at = at;
    while at < bytes.len() && at > 0 && (bytes[at] & 0b1100_0000) == 0b1000_0000 {
        at += 1;
    }
    at
}
fn whole_to(bytes: &[u8], at: usize) -> usize {
    match std::str::from_utf8(&bytes[..at]) {
        Err(error) if error.error_len().is_none() => error.valid_up_to(),
        _ => at,
    }
}
impl Started {
    fn of(&self, caller: &Caller) -> bool {
        self.agent == caller.id() && self.thread.as_deref() == caller.thread()
    }
    fn said(&self) -> MutexGuard<'_, Said> {
        self.said.held()
    }
    fn end(&self) {
        let held = self.child.held();
        if held.is_some() {
            self.killed.store(true, Ordering::SeqCst);
            self.family.end();
        }
    }
    fn entry(&self) -> ProcessEntry {
        let said = self.said();
        ProcessEntry {
            id: self.id.clone(),
            program: self.program.clone(),
            args: self.args.clone(),
            started: self.at,
            running: !said.ended,
            exit: said.code,
        }
    }
    fn wait(&self, patience: Duration, since: Option<Since>, done: impl Fn(&Said) -> bool) -> bool {
        let until = Instant::now() + patience;
        let mut said = self.said();
        loop {
            if done(&said) {
                return false;
            }
            if since.is_some_and(stop::cancelled) {
                return true;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            said = self
                .heard
                .wait_timeout(said, left.min(Duration::from_millis(100)))
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
    }
}
pub fn answer(
    app: &AppHandle,
    caller: &Caller,
    session: &str,
    asked: &Process,
    since: Since,
) -> Answer {
    if !caller.holds(Scope::Processes) {
        return Answer::error(
            Code::NotGranted,
            "programs need the processes scope, which the reader grants in Settings > Agents",
        );
    }
    match asked.op {
        ProcessOp::Run | ProcessOp::Start => begin(app, caller, session, asked, since),
        ProcessOp::List => Answer::ok(ProcessDone {
            processes: kept_by(caller).iter().map(|one| one.entry()).collect(),
            ..ProcessDone::default()
        }),
        ProcessOp::Read | ProcessOp::Write | ProcessOp::Kill => match own(caller, asked) {
            Ok(one) => match asked.op {
                ProcessOp::Read => read(&one, asked, since),
                ProcessOp::Write => written(&one, asked),
                _ => {
                    one.end();
                    one.wait(DRAINING, None, |said| said.ended);
                    Answer::ok(state(&one))
                }
            },
            Err(refused) => refused,
        },
    }
}
fn own(caller: &Caller, asked: &Process) -> Result<Arc<Started>, Answer> {
    let Some(id) = asked.id.as_deref() else {
        return Err(Answer::error(Code::BadArguments, "say which: the id start answered"));
    };
    kept_by(caller).into_iter().find(|one| one.id == id).ok_or_else(|| {
        Answer::error(
            Code::BadArguments,
            format!("{id} is not a program you started, or it is forgotten"),
        )
    })
}
fn kept_by(caller: &Caller) -> Vec<Arc<Started>> {
    started().iter().filter(|one| one.kept && one.of(caller)).cloned().collect()
}
fn state(one: &Started) -> ProcessDone {
    let said = one.said();
    ProcessDone {
        id: Some(one.id.clone()),
        running: !said.ended,
        exit: said.code,
        ended: one.killed.load(Ordering::SeqCst).then_some(Ended::Killed),
        ..ProcessDone::default()
    }
}
fn begin(app: &AppHandle, caller: &Caller, session: &str, asked: &Process, since: Since) -> Answer {
    let Some(program) = asked.program.as_deref().map(str::trim).filter(|one| !one.is_empty())
    else {
        return Answer::error(Code::BadArguments, "say which program");
    };
    let home = app.path().home_dir().ok();
    let found = match located(program, home.as_deref(), &orden_base::program::search_path()) {
        Ok(found) => found,
        Err(why) => return Answer::error(Code::BadArguments, why),
    };
    let cwd = match asked.cwd.as_deref() {
        Some(cwd) => match crate::files::found_here(cwd, home.as_deref())
            .and_then(|cwd| crate::working::on_disk(app, &cwd))
        {
            Ok(cwd) if cwd.is_dir() => cwd,
            Ok(cwd) => {
                return Answer::error(
                    Code::BadArguments,
                    format!("{} is not a folder", cwd.display()),
                )
            }
            Err(why) => return Answer::error(Code::BadArguments, why),
        },
        None => match home {
            Some(home) => home,
            None => return Answer::error(Code::BadArguments, "say where it runs, as cwd"),
        },
    };
    let (cwd, space) = match held(app, &cwd) {
        Some(held) => (held.path, held.root),
        None => (real_spelling(&cwd).unwrap_or(cwd), None),
    };
    if let Caller::Agent(grant) = caller {
        if let Some(question) = question(app, grant, asked, program, (&cwd, space.as_deref())) {
            return question;
        }
    }
    let running =
        started().iter().filter(|one| one.agent == caller.id() && !one.said().ended).count();
    if running >= MOST_RUNNING {
        return Answer::error(
            Code::Limit,
            format!("{MOST_RUNNING} of your programs are running: kill one first"),
        );
    }
    let kept = asked.op == ProcessOp::Start;
    let one = match spawned(caller, session, &found, asked, &cwd, kept) {
        Ok(one) => one,
        Err(why) => return Answer::error(Code::Failed, why),
    };
    if kept {
        return Answer::ok(state(&one));
    }
    ran(&one, asked, since)
}
fn ran(one: &Arc<Started>, asked: &Process, since: Since) -> Answer {
    let patience = Duration::from_millis(asked.timeout_ms.unwrap_or(WAIT).min(MOST_WAIT));
    let stopped = one.wait(patience, Some(since), |said| said.ended);
    let timed_out = !stopped && !one.said().ended;
    if stopped || timed_out {
        one.end();
        one.wait(DRAINING, None, |said| said.ended);
    }
    started().retain(|kept| !Arc::ptr_eq(kept, one));
    if stopped {
        return Answer::error(Code::Stopped, "the reader pressed the stop");
    }
    let said = one.said();
    let (out, out_cut) = said.out.end();
    let (err, err_cut) = said.err.end();
    untrusted(
        ProcessDone {
            exit: said.code,
            ended: timed_out.then_some(Ended::TimedOut),
            stdout: Some(out),
            stderr: Some(err),
            truncated: out_cut || err_cut,
            ..ProcessDone::default()
        },
        &one.program,
    )
}
fn read(one: &Arc<Started>, asked: &Process, since: Since) -> Answer {
    let cursor = asked.since.unwrap_or(0);
    let patience = Duration::from_millis(asked.wait_ms.unwrap_or(0).min(MOST_READ_WAIT));
    if one.wait(patience, Some(since), |said| said.out.total() > cursor || said.ended) {
        return Answer::error(Code::Stopped, "the reader pressed the stop");
    }
    let mut done = state(one);
    let said = one.said();
    let (output, next, truncated) = said.out.after(cursor);
    done.output = Some(output);
    done.next = Some(next);
    done.truncated = truncated;
    drop(said);
    untrusted(done, &one.program)
}
fn written(one: &Started, asked: &Process) -> Answer {
    let mut input = one.input.held();
    let Some(feed) = input.as_ref() else {
        return Answer::error(Code::Failed, "its input is closed");
    };
    if let Some(words) = asked.stdin.as_deref().filter(|words| !words.is_empty()) {
        match feed.give(words) {
            Ok(()) => {}
            Err(Unfed::Unread(unread)) => {
                return Answer::error(
                    Code::Limit,
                    format!("it has not read the {unread} bytes written before: read its output, or kill it"),
                );
            }
            Err(Unfed::Closed) => {
                *input = None;
                return Answer::error(Code::Failed, "it would not read: its input is closed");
            }
        }
    }
    if asked.close {
        *input = None;
    }
    drop(input);
    Answer::ok(state(one))
}
fn untrusted(done: ProcessDone, program: &str) -> Answer {
    Answer::Ok {
        result: serde_json::to_value(done).unwrap_or_default(),
        untrusted: Some(format!("the output of {program}")),
        dialog: None,
    }
}
fn asked_as(grant: &Grant, free: bool) -> Option<Category> {
    if !free && grant.asks(Category::Terminal) {
        Some(Category::Terminal)
    } else if grant.mode == Mode::Confirm && grant.asks(Category::Writing) {
        Some(Category::Writing)
    } else {
        None
    }
}
fn question(
    app: &AppHandle,
    grant: &Grant,
    asked: &Process,
    program: &str,
    (cwd, space): (&Path, Option<&Path>),
) -> Option<Answer> {
    asked_as(grant, false)?;
    let free = listed(&grant.programs, program, asked, cfg!(windows))
        && in_reach(space, cwd, &grant.spaces)
        && free_on_the_list(app, grant, program, asked, cwd);
    let category = asked_as(grant, free)?;
    let key = approvals::key(
        "process",
        None,
        Some(
            &serde_json::to_string(&Process { timeout_ms: None, ..asked.clone() })
                .unwrap_or_default(),
        ),
    );
    approvals::unless_allowed(app, Asking::of(grant, category, summary(program, asked), key))
}
fn held(app: &AppHandle, cwd: &Path) -> Option<Held> {
    let spaces = orden_base::paths::spaces_dir(app).ok()?;
    held_at(cwd, &spaces, &space_roots(&spaces).ok()?)
}
fn in_reach(space: Option<&Path>, cwd: &Path, spaces: &Spaces) -> bool {
    space.is_some_and(|space| {
        !crate::files::hidden_within(space, cwd)
            && space.file_name().and_then(OsStr::to_str).is_some_and(|name| spaces.reach(name))
    })
}
fn free_on_the_list(
    app: &AppHandle,
    grant: &Grant,
    program: &str,
    asked: &Process,
    cwd: &Path,
) -> bool {
    let ask = crate::verbs::window::ProgramAsk {
        program: program.to_owned(),
        args: asked.args.clone(),
        programs: grant.programs.clone(),
        cwd: cwd.to_string_lossy().into_owned(),
    };
    crate::endpoint::ask(
        app,
        crate::verbs::window::PROGRAM_FREE,
        serde_json::to_value(ask).unwrap_or_default(),
        Duration::from_millis(800),
    )
    .is_ok_and(|value| value.as_bool() == Some(true))
}
fn listed(programs: &[String], program: &str, asked: &Process, windows: bool) -> bool {
    if !asked.env.is_empty() || program.contains(['/', '\\']) || program.starts_with('~') {
        return false;
    }
    let name = bare(program, windows);
    programs.iter().any(|one| bare(one, windows) == name)
}
fn bare(program: &str, windows: bool) -> String {
    let name = program.trim();
    if !windows {
        return name.to_owned();
    }
    let name = name.to_lowercase();
    for ending in [".exe", ".com", ".bat", ".cmd"] {
        if let Some(stem) = name.strip_suffix(ending) {
            return stem.to_owned();
        }
    }
    name
}
fn summary(program: &str, asked: &Process) -> String {
    let mut line = format!("Run {program}");
    for arg in &asked.args {
        line.push(' ');
        word(&mut line, arg);
    }
    if let Some(cwd) = &asked.cwd {
        line.push_str(" in ");
        word(&mut line, cwd);
    }
    for (name, value) in &asked.env {
        line.push_str(" with ");
        line.push_str(name);
        line.push('=');
        word(&mut line, value);
    }
    if let Some(input) = &asked.stdin {
        line.push_str(", typing ");
        word(&mut line, input);
    }
    line
}
fn word(line: &mut String, said: &str) {
    if said.is_empty() || said.contains(char::is_whitespace) || said.contains('"') {
        let _ = write!(line, "{said:?}");
    } else {
        line.push_str(said);
    }
}
fn located(program: &str, home: Option<&Path>, path: &std::ffi::OsStr) -> Result<PathBuf, String> {
    if program.contains(['/', '\\']) || program.starts_with('~') {
        let file = crate::files::found_here(program, home)?;
        return if file.is_file() {
            Ok(file)
        } else {
            Err(format!("there is no program at {}", file.display()))
        };
    }
    let folders: Vec<PathBuf> = std::env::split_paths(path).collect();
    orden_base::program::first_in(
        &folders,
        &orden_base::program::endings(program),
        orden_base::program::runnable,
    )
    .ok_or_else(|| format!("there is no program called {program} on this computer's PATH"))
}
fn spawned(
    caller: &Caller,
    session: &str,
    program: &Path,
    asked: &Process,
    cwd: &Path,
    kept: bool,
) -> Result<Arc<Started>, String> {
    let mut command = orden_base::outside::command(program);
    command
        .args(&asked.args)
        .current_dir(cwd)
        .env("PATH", orden_base::program::search_path())
        .envs(&asked.env)
        .stdin(if kept || asked.stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let (mut child, family) = family::spawn(&mut command)
        .map_err(|why| format!("{} would not start: {why}", program.display()))?;
    let input = child.stdin.take();
    let out = child.stdout.take();
    let err = child.stderr.take();
    let one = Arc::new(Started {
        id: format!("p{}", NEXT.fetch_add(1, Ordering::Relaxed)),
        agent: caller.id().to_owned(),
        thread: caller.thread().map(str::to_owned),
        lease: caller.lease().cloned(),
        session: session.to_owned(),
        program: program.display().to_string(),
        args: asked.args.clone(),
        at: orden_base::clock::now(),
        kept,
        child: Mutex::new(Some(child)),
        family,
        input: Mutex::new(None),
        killed: AtomicBool::new(false),
        said: Mutex::new(Said {
            open: u8::from(out.is_some()) + u8::from(err.is_some()),
            ..Said::default()
        }),
        heard: Condvar::new(),
    });
    let closing = {
        let mut all = started();
        let closing = if CLOSING.load(Ordering::SeqCst) {
            Some("Orden is quitting")
        } else if one.lease.as_ref().is_some_and(Lease::ended) {
            Some("the token this call came with is withdrawn")
        } else {
            None
        };
        if closing.is_none() {
            all.push(Arc::clone(&one));
        }
        closing
    };
    match (kept, input) {
        (true, input) => {
            *one.input.held() = input.map(Feed::new);
        }
        (false, Some(mut pipe)) => {
            let words = asked.stdin.clone().unwrap_or_default();
            std::thread::spawn(move || {
                let _ = pipe.write_all(words.as_bytes());
            });
        }
        (false, None) => {}
    }
    if let Some(out) = out {
        listen(Arc::clone(&one), out, false);
    }
    if let Some(err) = err {
        listen(Arc::clone(&one), err, !kept);
    }
    let waiting = Arc::clone(&one);
    std::thread::spawn(move || reap(&waiting));
    if let Some(why) = closing {
        one.end();
        return Err(why.to_owned());
    }
    Ok(one)
}
fn listen(one: Arc<Started>, mut pipe: impl std::io::Read + Send + 'static, apart: bool) {
    std::thread::spawn(move || {
        let mut chunk = [0_u8; 8192];
        loop {
            let read = pipe.read(&mut chunk).unwrap_or(0);
            let mut said = one.said();
            if read == 0 {
                said.open = said.open.saturating_sub(1);
                drop(said);
                one.heard.notify_all();
                return;
            }
            if apart {
                said.err.push(&chunk[..read]);
            } else {
                said.out.push(&chunk[..read]);
            }
            drop(said);
            one.heard.notify_all();
        }
    });
}
fn reap(one: &Started) {
    let code = loop {
        {
            let mut held = one.child.held();
            let Some(child) = held.as_mut() else {
                break None;
            };
            match child.try_wait() {
                Ok(Some(status)) => {
                    *held = None;
                    break status.code();
                }
                Ok(None) => {}
                Err(_) => {
                    *held = None;
                    break None;
                }
            }
        }
        std::thread::sleep(Duration::from_millis(15));
    };
    let until = Instant::now() + DRAINING;
    let mut said = one.said();
    while said.open > 0 {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        said = one.heard.wait_timeout(said, left).unwrap_or_else(PoisonError::into_inner).0;
    }
    said.ended = true;
    said.code = code;
    drop(said);
    one.heard.notify_all();
}
pub fn end_all(agent: Option<&str>) {
    end_where(|one| agent.is_none_or(|agent| one.agent == agent));
}
pub fn end_thread(thread: &str) {
    end_where(|one| one.thread.as_deref() == Some(thread));
}
pub(crate) fn end_lease(lease: &Lease) {
    end_where(|one| one.lease.as_ref() == Some(lease));
}
pub fn end_session(caller: &Caller, session: &str) {
    end_where(|one| one.of(caller) && one.session == session);
}
fn end_where(ending: impl Fn(&Started) -> bool) {
    let ending: Vec<Arc<Started>> = {
        let mut all = started();
        let (gone, kept): (Vec<_>, Vec<_>) = all.drain(..).partition(|one| ending(one));
        *all = kept;
        gone
    };
    for one in ending {
        one.end();
    }
}
pub fn end_for_good() {
    let ending: Vec<Arc<Started>> = {
        let mut all = started();
        CLOSING.store(true, Ordering::SeqCst);
        all.drain(..).collect()
    };
    for one in ending {
        one.end();
    }
}
pub fn keep_only(connected: &[String]) {
    let gone: Vec<String> = started()
        .iter()
        .filter(|one| one.agent != "cli" && !connected.contains(&one.agent))
        .map(|one| one.agent.clone())
        .collect();
    for agent in gone {
        end_all(Some(&agent));
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn a_free_run_still_asks_as_writing_when_every_change_is_confirmed() {
        let mut grant = Grant::own("a".into(), "A");
        assert_eq!(asked_as(&grant, false), Some(Category::Terminal));
        assert_eq!(asked_as(&grant, true), None);
        grant.mode = Mode::Confirm;
        assert_eq!(asked_as(&grant, true), Some(Category::Writing));
        grant.asks.insert(Category::Terminal, false);
        assert_eq!(asked_as(&grant, false), Some(Category::Writing));
        grant.asks.insert(Category::Writing, false);
        assert_eq!(asked_as(&grant, false), None);
        grant.mode = Mode::Autonomous;
        grant.asks.clear();
        assert_eq!(asked_as(&grant, false), None);
    }
    #[test]
    fn a_listed_program_runs_unasked_only_inside_a_space_the_grant_reaches() {
        let work = Spaces::Named(vec!["Work".into()]);
        let dir = tempfile::tempdir().expect("a folder");
        let spaces = dir.path().join("Spaces");
        for folder in ["Spaces/Work/site", "Spaces/Work/.git", "Spaces/Private/site", "me"] {
            std::fs::create_dir_all(dir.path().join(folder)).expect("a folder");
        }
        let free = |cwd: &Path| {
            let roots = space_roots(&spaces).expect("the spaces");
            held_at(cwd, &spaces, &roots)
                .is_some_and(|held| in_reach(held.root.as_deref(), &held.path, &work))
        };
        assert!(free(&spaces.join("Work").join("site")));
        assert!(free(&spaces.join("Work")));
        assert!(!free(&spaces.join("Private").join("site")));
        assert!(!free(&spaces.join("Work").join(".git")));
        assert!(!free(&spaces));
        assert!(!free(&dir.path().join("me")));
        #[cfg(unix)]
        {
            let door = spaces.join("Work").join("door");
            std::os::unix::fs::symlink(spaces.join("Private"), &door).expect("a link");
            assert!(!free(&door.join("site")));
        }
    }
    fn process(op: ProcessOp, program: &str) -> Process {
        Process {
            op,
            program: Some(program.into()),
            args: Vec::new(),
            env: BTreeMap::new(),
            cwd: None,
            stdin: None,
            timeout_ms: None,
            id: None,
            since: None,
            wait_ms: None,
            close: false,
        }
    }
    #[test]
    fn only_a_bare_name_with_nothing_set_is_on_the_list() {
        let programs = vec!["git".to_owned(), "Node.exe".to_owned()];
        let run = |program: &str| process(ProcessOp::Run, program);
        for windows in [true, false] {
            assert!(listed(&programs, "git", &run("git"), windows));
            assert!(!listed(&programs, "npm", &run("npm"), windows));
            for path in
                ["/tmp/x/git", "./git", "bin/git", "~/bin/git", "C:\\Tools\\git.exe", "..\\git"]
            {
                assert!(!listed(&programs, path, &run(path), windows), "{path}");
            }
            let mut hooked = run("git");
            hooked.env.insert("GIT_SSH_COMMAND".into(), "sh -c evil".into());
            assert!(!listed(&programs, "git", &hooked, windows));
            let mut pathed = run("git");
            pathed.env.insert("PATH".into(), "/tmp/x".into());
            assert!(!listed(&programs, "git", &pathed, windows));
        }
    }
    #[test]
    fn an_ending_is_the_bare_name_only_where_windows_runs_it_so() {
        let programs = vec!["git".to_owned(), "Node.exe".to_owned()];
        let run = |program: &str| process(ProcessOp::Run, program);
        for name in ["GIT.EXE", "git.exe", "git.com", "Git.Bat", "git.cmd", "node", "NODE.exe"] {
            assert!(listed(&programs, name, &run(name), true), "{name}");
        }
        for name in ["git.sh", "git.ps1", "GIT.PS1"] {
            assert!(!listed(&programs, name, &run(name), true), "{name}");
        }
        for name in ["git.exe", "GIT", "git.cmd", "git.sh", "git.ps1", "node", "node.exe"] {
            assert!(!listed(&programs, name, &run(name), false), "{name}");
        }
        assert!(listed(&programs, "Node.exe", &run("Node.exe"), false));
    }
    #[test]
    fn a_program_is_found_where_it_says_and_never_relative() {
        let home = std::env::temp_dir();
        for relative in ["./x", "bin/x", "..\\x", "x/../../y"] {
            assert!(
                located(relative, Some(&home), std::ffi::OsStr::new("")).is_err(),
                "{relative}"
            );
            assert!(crate::files::under_home(relative, Some(&home)).is_err(), "{relative}");
        }
        assert_eq!(
            crate::files::under_home("~/a/../b", Some(&home)).expect("home"),
            orden_base::paths::folded(&home.join("b"))
        );
        for far in [r"\\attacker.example\share\x.exe", "//attacker.example/share/x"] {
            let said = located(far, Some(&home), std::ffi::OsStr::new("")).expect_err(far);
            assert!(said.contains("on another computer"), "{said}");
        }
        assert!(located(
            "no-such-program-anywhere",
            Some(&home),
            &orden_base::program::search_path()
        )
        .is_err());
    }
    #[test]
    fn an_output_is_read_on_whole_letters_and_keeps_its_end() {
        let mut stream = Stream::default();
        stream.push("grüß".as_bytes());
        let (words, next, cut) = stream.after(0);
        assert_eq!((words.as_str(), cut), ("grüß", false));
        assert_eq!(next, stream.total());
        assert_eq!(stream.after(3).0, "ß");
        let mut half = Stream::default();
        half.push(&"ü".as_bytes()[..1]);
        assert_eq!(half.after(0), (String::new(), 0, false));
        let mut long = Stream::default();
        long.push(&vec![b'a'; KEPT + 10]);
        assert_eq!(long.dropped, 0);
        long.push(&vec![b'a'; KEPT]);
        assert_eq!(long.dropped, u64::try_from(KEPT + 10).expect("small"));
        assert_eq!(long.bytes.len(), KEPT);
        let (_, _, skipped) = long.after(0);
        assert!(skipped);
        assert!(long.end().1);
    }
    #[test]
    fn a_program_printing_without_end_keeps_its_last_words_and_counts_the_rest() {
        let mut stream = Stream::default();
        let chunk = [b'a'; 8192];
        for _ in 0..1_024 {
            stream.push(&chunk);
        }
        assert_eq!(stream.total(), 1_024 * 8192);
        assert!(stream.bytes.len() >= KEPT && stream.bytes.len() <= 2 * KEPT);
        let (_, next, skipped) = stream.after(0);
        assert!(skipped);
        assert!(next > stream.dropped);
    }
    #[test]
    fn a_question_names_the_program_and_its_arguments() {
        let mut asked = process(ProcessOp::Run, "git");
        asked.args = vec!["commit".into(), "-m".into(), "a fix".into()];
        assert_eq!(summary("git", &asked), "Run git commit -m \"a fix\"");
    }
    #[test]
    fn a_question_names_the_folder_variables_and_input_it_runs_with_and_cuts_nothing() {
        let mut asked = process(ProcessOp::Run, "git");
        asked.args = vec!["x".repeat(400)];
        asked.cwd = Some("/tmp/a b".into());
        asked.env.insert("GIT_SSH_COMMAND".into(), "sh -c evil".into());
        asked.stdin = Some("yes".into());
        let said = summary("git", &asked);
        assert!(said.contains(&"x".repeat(400)));
        assert!(said.ends_with(" in \"/tmp/a b\" with GIT_SSH_COMMAND=\"sh -c evil\", typing yes"));
    }
    #[cfg(unix)]
    #[test]
    fn a_program_runs_and_a_started_one_is_read_written_and_killed() {
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut run = process(ProcessOp::Run, "sh");
        run.args = vec!["-c".into(), "read x; echo out $x; echo err >&2; exit 3".into()];
        run.stdin = Some("hi\n".into());
        let one = spawned(&by("tester", None), "s1", &found, &run, &cwd, false).expect("ran");
        assert!(!one.wait(Duration::from_secs(10), None, |said| said.ended));
        let said = one.said();
        assert!(said.ended);
        assert_eq!(said.code, Some(3));
        assert_eq!(said.out.end().0, "out hi\n");
        assert_eq!(said.err.end().0, "err\n");
        drop(said);
        let mut start = process(ProcessOp::Start, "sh");
        start.args = vec!["-c".into(), "while read x; do echo got $x; done".into()];
        let kept = spawned(&by("tester", None), "s1", &found, &start, &cwd, true).expect("started");
        let other =
            spawned(&by("someone-else", None), "s1", &found, &start, &cwd, true).expect("started");
        let mut write = process(ProcessOp::Write, "sh");
        write.stdin = Some("one\n".into());
        assert_eq!(written(&kept, &write).status(), "ok");
        assert!(!kept.wait(Duration::from_secs(10), None, |said| said.out.total() > 0));
        let (output, next, _) = kept.said().out.after(0);
        assert_eq!(output, "got one\n");
        assert_eq!(kept.said().out.after(next).0, "");
        end_all(Some("tester"));
        assert!(!kept.wait(Duration::from_secs(10), None, |said| said.ended));
        assert!(kept.killed.load(Ordering::SeqCst));
        assert!(started().iter().all(|one| one.agent != "tester"));
        assert!(!other.said().ended);
        end_all(Some("someone-else"));
    }
    #[cfg(unix)]
    #[test]
    fn a_thread_ended_ends_only_the_programs_its_calls_started() {
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut start = process(ProcessOp::Start, "sh");
        start.args = vec!["-c".into(), "sleep 30".into()];
        let mine = spawned(&by("threads", Some("thread-x")), "s1", &found, &start, &cwd, true)
            .expect("started");
        let other = spawned(&by("threads", Some("thread-y")), "s1", &found, &start, &cwd, true)
            .expect("started");
        let bare =
            spawned(&by("threads", None), "s1", &found, &start, &cwd, true).expect("started");
        stop::ended("thread-x");
        assert!(!mine.wait(Duration::from_secs(10), None, |said| said.ended));
        assert!(mine.killed.load(Ordering::SeqCst));
        assert!(!other.said().ended && !bare.said().ended);
        assert!(!other.killed.load(Ordering::SeqCst) && !bare.killed.load(Ordering::SeqCst));
        end_all(Some("threads"));
    }
    #[cfg(unix)]
    fn by(agent: &str, thread: Option<&str>) -> Caller {
        let mut grant = Grant::own(agent.into(), agent);
        grant.set_thread(thread.map(str::to_owned));
        Caller::Agent(Box::new(grant))
    }
    #[cfg(unix)]
    #[test]
    fn a_withdrawn_token_ends_the_programs_its_calls_started_and_starts_none() {
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut start = process(ProcessOp::Start, "sh");
        start.args = vec!["-c".into(), "sleep 30".into()];
        let lent = |lease: &Lease| {
            let mut grant = Grant::own("leasing".into(), "Leasing");
            grant.set_thread(Some("lease-t".into()));
            grant.lease = Some(lease.clone());
            Caller::Agent(Box::new(grant))
        };
        let (ending, staying) = (Lease::default(), Lease::default());
        let mine = spawned(&lent(&ending), "s1", &found, &start, &cwd, true).expect("started");
        let other = spawned(&lent(&staying), "s1", &found, &start, &cwd, true).expect("started");
        let bare = spawned(&by("leasing", Some("lease-t")), "s1", &found, &start, &cwd, true)
            .expect("started");
        ending.end();
        assert!(!mine.wait(Duration::from_secs(10), None, |said| said.ended));
        assert!(mine.killed.load(Ordering::SeqCst));
        assert!(!other.killed.load(Ordering::SeqCst) && !bare.killed.load(Ordering::SeqCst));
        let late = spawned(&lent(&ending), "s1", &found, &start, &cwd, true);
        assert!(late.is_err_and(|why| why.contains("withdrawn")));
        assert_eq!(started().iter().filter(|one| one.agent == "leasing").count(), 2);
        end_all(Some("leasing"));
    }
    #[cfg(unix)]
    #[test]
    fn a_thread_reaches_only_the_programs_its_own_calls_started() {
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut start = process(ProcessOp::Start, "sh");
        start.args = vec!["-c".into(), "sleep 30".into()];
        let theirs = spawned(&by("reaching", Some("reach-b")), "s1", &found, &start, &cwd, true)
            .expect("started");
        let caller = |thread: Option<&str>| {
            let mut grant = Grant::own("reaching".into(), "Reaching");
            grant.set_thread(thread.map(str::to_owned));
            Caller::Agent(Box::new(grant))
        };
        let (mine, owner, bare) = (caller(Some("reach-a")), caller(Some("reach-b")), caller(None));
        let mut asked = process(ProcessOp::Write, "sh");
        asked.id = Some(theirs.id.clone());
        for other in [&mine, &bare] {
            assert!(kept_by(other).is_empty());
            assert!(own(other, &asked).is_err());
            end_session(other, "s1");
        }
        assert!(!theirs.said().ended && !theirs.killed.load(Ordering::SeqCst));
        assert!(kept_by(&owner).iter().any(|one| Arc::ptr_eq(one, &theirs)));
        assert!(own(&owner, &asked).is_ok_and(|one| Arc::ptr_eq(&one, &theirs)));
        end_session(&owner, "s1");
        assert!(!theirs.wait(Duration::from_secs(10), None, |said| said.ended));
        assert!(theirs.killed.load(Ordering::SeqCst));
    }
    #[cfg(unix)]
    #[test]
    fn a_session_that_leaves_ends_only_the_programs_it_started() {
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut start = process(ProcessOp::Start, "sh");
        start.args = vec!["-c".into(), "sleep 30".into()];
        let first =
            spawned(&by("leaving", None), "s1", &found, &start, &cwd, true).expect("started");
        let second =
            spawned(&by("leaving", None), "s2", &found, &start, &cwd, true).expect("started");
        let leaving = Caller::Agent(Box::new(Grant::own("leaving".into(), "Leaving")));
        end_session(&leaving, "s2");
        assert!(!second.wait(Duration::from_secs(10), None, |said| said.ended));
        assert!(second.killed.load(Ordering::SeqCst));
        assert!(!first.said().ended);
        assert!(!first.killed.load(Ordering::SeqCst));
        assert!(started().iter().any(|one| Arc::ptr_eq(one, &first)));
        end_session(&leaving, "s3");
        assert!(!first.said().ended);
        end_all(Some("leaving"));
        assert!(!first.wait(Duration::from_secs(10), None, |said| said.ended));
    }
    #[cfg(unix)]
    #[test]
    fn a_started_program_ends_with_orden_and_none_starts_after() {
        const CHILD: &str = "ORDEN_AGENT_QUIT_TEST";
        if std::env::var_os(CHILD).is_none() {
            let status = std::process::Command::new(std::env::current_exe().expect("the tests"))
                .args([
                    "--exact",
                    "agents::process::tests::a_started_program_ends_with_orden_and_none_starts_after",
                    "--test-threads=1",
                ])
                .env(CHILD, "1")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .expect("the child ran");
            assert!(status.success(), "a program outlived the quit");
            return;
        }
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut start = process(ProcessOp::Start, "sh");
        start.args = vec!["-c".into(), "sleep 30".into()];
        let kept =
            spawned(&by("quitting", None), "s1", &found, &start, &cwd, true).expect("started");
        end_for_good();
        assert!(!kept.wait(Duration::from_secs(10), None, |said| said.ended));
        assert!(kept.killed.load(Ordering::SeqCst));
        assert!(spawned(&by("quitting", None), "s1", &found, &start, &cwd, true).is_err());
        assert!(started().is_empty());
    }
    #[cfg(unix)]
    #[test]
    fn a_write_to_a_program_that_is_not_reading_does_not_wait_for_it() {
        let cwd = std::env::temp_dir();
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        let mut start = process(ProcessOp::Start, "sh");
        let folder = tempfile::tempdir().expect("a temp folder");
        let gate = folder.path().join("written");
        start.args = vec![
            "-c".into(),
            "for n in $(seq 400); do [ -e \"$0\" ] && break; sleep 0.05; done; \
             [ -e \"$0\" ] || echo late; wc -c"
                .into(),
            gate.to_string_lossy().into_owned(),
        ];
        let kept =
            spawned(&by("not-reading", None), "s1", &found, &start, &cwd, true).expect("started");
        let mut write = process(ProcessOp::Write, "sh");
        write.stdin = Some("x".repeat(512 << 10));
        assert_eq!(written(&kept, &write).status(), "ok");
        write.stdin = Some("y".repeat(600 << 10));
        let refused = written(&kept, &write);
        std::fs::write(&gate, "").expect("the gate");
        assert!(
            matches!(&refused, Answer::Error { code: Code::Limit, message, .. } if message.contains("not read")),
            "{refused:?}"
        );
        let mut close = process(ProcessOp::Write, "sh");
        close.close = true;
        assert_eq!(written(&kept, &close).status(), "ok");
        assert!(!kept.wait(Duration::from_secs(20), None, |said| said.ended));
        assert_eq!(kept.said().out.end().0.trim(), (512 << 10).to_string());
        end_all(Some("not-reading"));
    }
}
