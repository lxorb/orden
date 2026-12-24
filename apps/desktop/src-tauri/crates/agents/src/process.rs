use orden_base::family::{self, Family};
use orden_base::real::{held_at, real_spelling, space_roots, Held};
use orden_base::watched::Watched;
use orden_base::Held as _;
use std::ffi::OsStr;
use std::fmt::Write as _;
use std::io::Write as _;
use std::ops::Deref;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde_json::json;
use tauri::{AppHandle, Manager as _};

use crate::approvals::{self, Asking};
use crate::grants::{Grant, Lease, Mode, Scope, Spaces};
use crate::stop::{self, Since};
use crate::verbs::window::PROGRAM_FREE;
use crate::verbs::{
    bad, failed, Answer, Category, Code, Ended, Process, ProcessDone, ProcessEntry, ProcessOp,
};
use crate::Caller;

const WAIT: u64 = 60_000;
const MOST_WAIT: u64 = 120_000;
const MOST_READ_WAIT: u64 = 30_000;
const MOST_OUTPUT: usize = 100_000;
const KEPT: usize = 1_000_000;
const MOST_RUNNING: usize = 8;
const STOPPED: &str = "the reader pressed the stop";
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
    said: Watched<Said>,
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
        orden_base::lane::aside(move || {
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
    killed: bool,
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
    fn said(&self) -> impl Deref<Target = Said> + '_ {
        self.said.seen()
    }
    fn end(&self) {
        let held = self.child.held();
        if held.is_some() {
            self.said.change(|said| said.killed = true);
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
    fn stopped(&self, since: Since) -> bool {
        stop::cancelled(since) || stop::stopped_for(&self.agent)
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
    let one = || own(caller, asked);
    Answer::of(match asked.op {
        ProcessOp::Run | ProcessOp::Start => begin(app, caller, session, asked, since),
        ProcessOp::List => Ok(Answer::ok(ProcessDone {
            processes: kept_by(caller).iter().map(|one| one.entry()).collect(),
            ..ProcessDone::default()
        })),
        ProcessOp::Read => one().map(|one| read(&one, asked, since)),
        ProcessOp::Write => one().and_then(|one| written(&one, asked)),
        ProcessOp::Kill => one().map(|one| {
            one.end();
            one.said.until(DRAINING, |said| said.ended);
            Answer::ok(state(&one))
        }),
    })
}
fn own(caller: &Caller, asked: &Process) -> Result<Arc<Started>, Answer> {
    let id = asked.id.as_deref().ok_or_else(|| bad("say which: the id start answered"))?;
    kept_by(caller)
        .into_iter()
        .find(|one| one.id == id)
        .ok_or_else(|| bad(format!("{id} is not a program you started, or it is forgotten")))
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
        ended: said.killed.then_some(Ended::Killed),
        ..ProcessDone::default()
    }
}
fn begin(
    app: &AppHandle,
    caller: &Caller,
    session: &str,
    asked: &Process,
    since: Since,
) -> Result<Answer, Answer> {
    let program = asked.program.as_deref().map(str::trim).filter(|one| !one.is_empty());
    let program = program.ok_or_else(|| bad("say which program"))?;
    let home = app.path().home_dir().ok();
    let found = located(program, home.as_deref(), &orden_base::program::search_path());
    let found = found.map_err(bad)?;
    let cwd = match asked.cwd.as_deref() {
        Some(cwd) => {
            let cwd = crate::files::found_here(cwd, home.as_deref())
                .and_then(|cwd| crate::working::on_disk(app, &cwd))
                .map_err(bad)?;
            if !cwd.is_dir() {
                return Err(bad(format!("{} is not a folder", cwd.display())));
            }
            cwd
        }
        None => home.ok_or_else(|| bad("say where it runs, as cwd"))?,
    };
    let (cwd, space) = match held(app, &cwd) {
        Some(held) => (held.path, held.root),
        None => (real_spelling(&cwd).unwrap_or(cwd), None),
    };
    if let Caller::Agent(grant) = caller {
        question(app, grant, asked, program, (&cwd, space.as_deref()))?;
    }
    let running =
        started().iter().filter(|one| one.agent == caller.id() && !one.said().ended).count();
    if running >= MOST_RUNNING {
        return Err(Answer::error(
            Code::Limit,
            format!("{MOST_RUNNING} of your programs are running: kill one first"),
        ));
    }
    let one = spawned(caller, session, &found, asked, &cwd, since)?;
    Ok(if one.kept { Answer::ok(state(&one)) } else { ran(&one, asked, since) })
}
fn ran(one: &Arc<Started>, asked: &Process, since: Since) -> Answer {
    let patience = Duration::from_millis(asked.timeout_ms.unwrap_or(WAIT).min(MOST_WAIT));
    let timed_out = !one.said.until(patience, |said| said.ended || said.killed);
    if !one.said().ended {
        one.end();
        one.said.until(DRAINING, |said| said.ended);
    }
    started().retain(|kept| !Arc::ptr_eq(kept, one));
    if one.stopped(since) {
        return Answer::error(Code::Stopped, STOPPED);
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
    one.said.until(patience, |said| said.out.total() > cursor || said.ended || said.killed);
    if one.stopped(since) {
        return Answer::error(Code::Stopped, STOPPED);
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
fn written(one: &Started, asked: &Process) -> Result<Answer, Answer> {
    let mut input = one.input.held();
    let feed = input.as_ref().ok_or_else(|| failed("its input is closed"))?;
    if let Some(words) = asked.stdin.as_deref().filter(|words| !words.is_empty()) {
        match feed.give(words) {
            Ok(()) => {}
            Err(Unfed::Unread(unread)) => {
                return Err(Answer::error(
                    Code::Limit,
                    format!("it has not read the {unread} bytes written before: read its output, or kill it"),
                ));
            }
            Err(Unfed::Closed) => {
                *input = None;
                return Err(failed("it would not read: its input is closed"));
            }
        }
    }
    if asked.close {
        *input = None;
    }
    drop(input);
    Ok(Answer::ok(state(one)))
}
fn untrusted(done: ProcessDone, program: &str) -> Answer {
    Answer::untrusted(format!("the output of {program}"), done)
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
) -> Result<(), Answer> {
    let free = asked_as(grant, false).is_some()
        && listed(&grant.programs, program, asked, cfg!(windows))
        && in_reach(space, cwd, &grant.spaces)
        && crate::endpoint::agreed(
            app,
            PROGRAM_FREE,
            json!({
                "program": program,
                "args": asked.args,
                "programs": grant.programs,
                "cwd": cwd.to_string_lossy(),
            }),
        );
    let Some(category) = asked_as(grant, free) else {
        return Ok(());
    };
    let key = approvals::key(
        "process",
        &[&serde_json::to_string(&Process { timeout_ms: None, ..asked.clone() })
            .unwrap_or_default()],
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
    let stem = [".exe", ".com", ".bat", ".cmd"].iter().find_map(|ending| name.strip_suffix(ending));
    stem.unwrap_or(&name).to_owned()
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
    since: Since,
) -> Result<Arc<Started>, Answer> {
    let kept = asked.op == ProcessOp::Start;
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
        .map_err(|why| failed(format!("{} would not start: {why}", program.display())))?;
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
        said: Watched::new(Said {
            open: u8::from(out.is_some()) + u8::from(err.is_some()),
            ..Said::default()
        }),
    });
    let closing = {
        let mut all = started();
        let closing = if CLOSING.load(Ordering::SeqCst) {
            Some((Code::Failed, "Orden is quitting"))
        } else if one.lease.as_ref().is_some_and(Lease::ended) {
            Some((Code::Failed, "the token this call came with is withdrawn"))
        } else if one.stopped(since) {
            Some((Code::Stopped, STOPPED))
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
            orden_base::lane::aside(move || {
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
    orden_base::lane::aside(move || reap(&waiting));
    if let Some((code, why)) = closing {
        one.end();
        return Err(Answer::error(code, why));
    }
    Ok(one)
}
fn listen(one: Arc<Started>, mut pipe: impl std::io::Read + Send + 'static, apart: bool) {
    orden_base::lane::aside(move || {
        let mut chunk = [0_u8; 8192];
        loop {
            let read = pipe.read(&mut chunk).unwrap_or(0);
            one.said.change(|said| match (read, apart) {
                (0, _) => said.open = said.open.saturating_sub(1),
                (_, true) => said.err.push(&chunk[..read]),
                (_, false) => said.out.push(&chunk[..read]),
            });
            if read == 0 {
                return;
            }
        }
    });
}
fn reap(one: &Started) {
    let code = family::reaped(&one.child);
    one.said.until(DRAINING, |said| said.open == 0);
    one.said.change(|said| (said.ended, said.code) = (true, code));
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
    CLOSING.store(true, Ordering::SeqCst);
    end_all(None);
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
    #[cfg(unix)]
    use std::time::Instant;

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
    fn process(more: serde_json::Value) -> Process {
        serde_json::from_value(more).expect("a process")
    }
    #[test]
    fn only_a_bare_name_with_nothing_set_is_on_the_list_and_an_ending_only_on_windows() {
        let programs = vec!["git".to_owned(), "Node.exe".to_owned()];
        let bare = process(json!({ "op": "run" }));
        let hooked = process(json!({ "op": "run", "env": { "PATH": "/tmp/x" } }));
        for windows in [true, false] {
            let on = |name: &str| listed(&programs, name, &bare, windows);
            assert!(on("git") && !on("npm") && on("Node.exe"));
            assert!(!listed(&programs, "git", &hooked, windows));
            for path in ["/x/git", "./git", "bin/git", "~/bin/git", "C:\\x\\git.exe", "..\\git"] {
                assert!(!on(path), "{path}");
            }
            for name in ["GIT.EXE", "git.exe", "git.com", "Git.Bat", "git.cmd", "node"] {
                assert_eq!(on(name), windows, "{name}");
            }
            assert!(!on("git.sh") && !on("GIT.PS1"));
        }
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
        assert_eq!(long.total(), u64::try_from(2 * KEPT + 10).expect("small"));
        let (_, next, skipped) = long.after(0);
        assert!(skipped && next > long.dropped && long.end().1);
    }
    #[test]
    fn a_question_names_all_that_runs_and_cuts_nothing() {
        let long = "x".repeat(400);
        let asked = process(json!({
            "op": "run",
            "args": ["-m", "a fix", long],
            "cwd": "/tmp/a b",
            "env": { "GIT_SSH_COMMAND": "sh -c evil" },
            "stdin": "yes",
        }));
        let with = "in \"/tmp/a b\" with GIT_SSH_COMMAND=\"sh -c evil\", typing yes";
        assert_eq!(summary("git", &asked), format!("Run git -m \"a fix\" {long} {with}"));
    }
    #[cfg(unix)]
    fn by(agent: &str, thread: Option<&str>) -> Caller {
        let mut grant = Grant::own(agent.into(), agent);
        grant.set_thread(thread.map(str::to_owned));
        Caller::Agent(Box::new(grant))
    }
    #[cfg(unix)]
    fn begun_since(
        caller: &Caller,
        session: &str,
        asked: &Process,
        since: Since,
    ) -> Result<Arc<Started>, Answer> {
        let found = located("sh", None, std::ffi::OsStr::new("/bin:/usr/bin")).expect("sh");
        spawned(caller, session, &found, asked, &std::env::temp_dir(), since)
    }
    #[cfg(unix)]
    fn begun(caller: &Caller, asked: &Process) -> Result<Arc<Started>, Answer> {
        begun_since(caller, "s1", asked, stop::since_for(caller))
    }
    #[cfg(unix)]
    fn started_as(script: &str) -> Process {
        process(json!({ "op": "start", "args": ["-c", script] }))
    }
    #[cfg(unix)]
    fn sleeping(caller: &Caller, session: &str) -> Arc<Started> {
        begun_since(caller, session, &started_as("sleep 30"), stop::since_for(caller))
            .expect("started")
    }
    #[cfg(unix)]
    fn killed(one: &Started) -> bool {
        one.said.until(Duration::from_secs(10), |said| said.ended) && one.said().killed
    }
    #[cfg(unix)]
    fn untouched(one: &Started) -> bool {
        !one.said().ended && !one.said().killed
    }
    #[cfg(unix)]
    #[test]
    fn a_program_runs_and_a_started_one_is_read_written_and_killed() {
        let script = "read x; echo out $x; echo err >&2; exit 3";
        let run = process(json!({ "op": "run", "args": ["-c", script], "stdin": "hi\n" }));
        let one = begun(&by("tester", None), &run).expect("ran");
        assert!(one.said.until(Duration::from_secs(10), |said| said.ended));
        assert_eq!(one.said().code, Some(3));
        assert_eq!(one.said().out.end().0, "out hi\n");
        assert_eq!(one.said().err.end().0, "err\n");
        let start = started_as("while read x; do echo got $x; done");
        let kept = begun(&by("tester", None), &start).expect("started");
        let other = begun(&by("someone-else", None), &start).expect("started");
        let write = process(json!({ "op": "write", "stdin": "one\n" }));
        assert!(written(&kept, &write).is_ok());
        assert!(kept.said.until(Duration::from_secs(10), |said| said.out.total() > 0));
        let (output, next, _) = kept.said().out.after(0);
        assert_eq!(output, "got one\n");
        assert_eq!(kept.said().out.after(next).0, "");
        end_all(Some("tester"));
        assert!(killed(&kept));
        assert!(started().iter().all(|one| one.agent != "tester"));
        assert!(untouched(&other));
        end_all(Some("someone-else"));
    }
    #[cfg(unix)]
    #[test]
    fn a_thread_ended_ends_only_the_programs_its_calls_started() {
        let stopping = by("threads", Some("thread-x"));
        let since = stop::since_for(&stopping);
        let mine = sleeping(&stopping, "s1");
        let other = sleeping(&by("threads", Some("thread-y")), "s1");
        let bare = sleeping(&by("threads", None), "s1");
        let reading = {
            let asked = process(json!({ "op": "read", "wait_ms": MOST_READ_WAIT }));
            let mine = Arc::clone(&mine);
            orden_base::lane::beside(move || read(&mine, &asked, since))
        };
        let asked_at = Instant::now();
        stop::ended("thread-x");
        let refused = |one: &Answer| matches!(one, Answer::Error { code: Code::Stopped, .. });
        assert!(refused(&reading.join()));
        assert!(asked_at.elapsed() < Duration::from_millis(MOST_READ_WAIT / 2));
        let late = begun_since(&stopping, "s1", &started_as("sleep 30"), since);
        assert!(late.is_err_and(|one| refused(&one)), "started past the stop");
        assert!(killed(&mine) && untouched(&other) && untouched(&bare));
        end_all(Some("threads"));
    }
    #[cfg(unix)]
    #[test]
    fn a_withdrawn_token_ends_the_programs_its_calls_started_and_starts_none() {
        let lent = |lease: &Lease| {
            let mut grant = Grant::own("leasing".into(), "Leasing");
            grant.lease = Some(lease.clone());
            Caller::Agent(Box::new(grant))
        };
        let (ending, staying) = (Lease::default(), Lease::default());
        let mine = sleeping(&lent(&ending), "s1");
        let other = sleeping(&lent(&staying), "s1");
        let bare = sleeping(&by("leasing", None), "s1");
        ending.end();
        assert!(killed(&mine) && untouched(&other) && untouched(&bare));
        let late = begun(&lent(&ending), &started_as("sleep 30"));
        assert!(late.is_err_and(|why| format!("{why:?}").contains("withdrawn")));
        assert_eq!(started().iter().filter(|one| one.agent == "leasing").count(), 2);
        end_all(Some("leasing"));
    }
    #[cfg(unix)]
    #[test]
    fn a_session_that_leaves_ends_only_what_its_own_calls_started_and_reached() {
        let owner = by("reaching", Some("reach-b"));
        let theirs = sleeping(&owner, "s1");
        let elsewhere = sleeping(&owner, "s2");
        let asked = process(json!({ "op": "write", "id": theirs.id }));
        for other in [&by("reaching", Some("reach-a")), &by("reaching", None)] {
            assert!(kept_by(other).is_empty() && own(other, &asked).is_err());
            end_session(other, "s1");
        }
        assert!(untouched(&theirs));
        assert!(own(&owner, &asked).is_ok_and(|one| Arc::ptr_eq(&one, &theirs)));
        end_session(&owner, "s1");
        assert!(killed(&theirs) && untouched(&elsewhere));
        end_all(Some("reaching"));
    }
    #[cfg(unix)]
    #[test]
    fn a_started_program_ends_with_orden_and_none_starts_after() {
        const CHILD: &str = "ORDEN_AGENT_QUIT_TEST";
        if std::env::var_os(CHILD).is_none() {
            let status = std::process::Command::new(std::env::current_exe().expect("the tests"))
                .args([
                    "--exact",
                    "process::tests::a_started_program_ends_with_orden_and_none_starts_after",
                    "--test-threads=1",
                ])
                .env(CHILD, "1")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .expect("the child ran");
            assert!(status.success(), "a program outlived the quit");
        } else {
            let kept = sleeping(&by("quitting", None), "s1");
            end_for_good();
            assert!(killed(&kept));
            assert!(begun(&by("quitting", None), &started_as("sleep 30")).is_err());
            assert!(started().is_empty());
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_write_to_a_program_that_is_not_reading_does_not_wait_for_it() {
        let folder = tempfile::tempdir().expect("a temp folder");
        let gate = folder.path().join("written");
        let mut start = started_as(
            "for n in $(seq 400); do [ -e \"$0\" ] && break; sleep 0.05; done; \
             [ -e \"$0\" ] || echo late; wc -c",
        );
        start.args.push(gate.to_string_lossy().into_owned());
        let kept = begun(&by("not-reading", None), &start).expect("started");
        let write = |words: String| process(json!({ "op": "write", "stdin": words }));
        assert!(written(&kept, &write("x".repeat(512 << 10))).is_ok());
        let refused = written(&kept, &write("y".repeat(600 << 10)));
        orden_base::paths::put(&gate, "").expect("the gate");
        assert!(
            matches!(&refused, Err(Answer::Error { code: Code::Limit, message, .. }) if message.contains("not read")),
            "{refused:?}"
        );
        assert!(written(&kept, &process(json!({ "op": "write", "close": true }))).is_ok());
        assert!(kept.said.until(Duration::from_secs(20), |said| said.ended));
        assert_eq!(kept.said().out.end().0.trim(), (512 << 10).to_string());
        end_all(Some("not-reading"));
    }
}
