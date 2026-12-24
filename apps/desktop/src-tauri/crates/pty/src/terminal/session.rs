use orden_base::Held as _;
use std::io::Write;
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use super::hold::{self, Starter};
use super::process;
use super::shells::Launch;
use super::wire;

const FRAME: Duration = Duration::from_millis(16);
const MOST_UNSEEN: usize = 1 << 20;
const INPUT_PART: usize = 1 << 20;
const REACHED_WITHIN: Duration = Duration::from_secs(2);
const GREETED_WITHIN: Duration = Duration::from_secs(if cfg!(test) { 3 } else { 10 });
const ENDS_WITHIN: Duration = Duration::from_secs(15);
#[derive(Debug, PartialEq, Eq)]
pub enum Out {
    Screen(Vec<u8>, u16, u16),
    Bytes(Vec<u8>),
    Writer(bool),
    Exit(i64),
}
pub type Sink = Box<dyn Fn(Out) + Send + Sync>;
pub struct Place {
    pub folder: PathBuf,
    pub starter: Starter,
}
impl Place {
    fn file(&self, key: &str) -> PathBuf {
        self.folder.join(format!("{key}.json"))
    }
}
pub struct Session {
    key: String,
    input: Sender<Option<Vec<u8>>>,
    shell: Option<u32>,
    holder: u32,
    file: PathBuf,
    fresh: bool,
    stream: Arc<Stream>,
}
pub struct Started {
    reader: TcpStream,
    writer: TcpStream,
    queue: Receiver<Option<Vec<u8>>>,
    stream: Arc<Stream>,
}
#[derive(Default)]
struct Stream {
    flow: Mutex<Flow>,
    changed: Condvar,
}
#[derive(Default)]
struct Flow {
    size: (u16, u16),
    screen: Option<(Vec<u8>, u16, u16)>,
    waiting: Vec<u8>,
    writer: Option<bool>,
    unseen: usize,
    exit: Option<i64>,
    ended: bool,
}
impl Flow {
    fn over(&self) -> bool {
        self.ended || self.exit.is_some()
    }
}
impl Stream {
    fn lock(&self) -> MutexGuard<'_, Flow> {
        self.flow.held()
    }
    fn wait<'a>(&self, flow: MutexGuard<'a, Flow>) -> MutexGuard<'a, Flow> {
        self.changed.wait(flow).unwrap_or_else(std::sync::PoisonError::into_inner)
    }
    fn change(&self, change: impl FnOnce(&mut Flow)) {
        change(&mut self.lock());
        self.changed.notify_all();
    }
}
struct Greeted {
    socket: TcpStream,
    hi: wire::Hi,
    screen: Vec<u8>,
}
fn reached(port: u16) -> Result<TcpStream, String> {
    TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), REACHED_WITHIN)
        .map_err(|error| error.to_string())
}
fn answered(socket: &mut TcpStream, wanted: u8) -> Result<Vec<u8>, String> {
    match wire::heard(socket) {
        Ok((kind, body)) if kind == wanted => Ok(body),
        _ => Err("the session did not answer".to_owned()),
    }
}
fn hello(port: u16, token: &str, flags: u8) -> Result<(TcpStream, wire::Hi), String> {
    let mut socket = reached(port)?;
    let _ = socket.set_nodelay(true);
    socket.set_read_timeout(Some(GREETED_WITHIN)).map_err(|error| error.to_string())?;
    let mut hello = vec![flags];
    hello.extend_from_slice(token.as_bytes());
    wire::send(&mut socket, wire::HELLO, &hello).map_err(|error| error.to_string())?;
    let body = answered(&mut socket, wire::HI)?;
    let hi = serde_json::from_slice::<wire::Hi>(&body).map_err(|error| error.to_string())?;
    Ok((socket, hi))
}
fn greet(port: u16, token: &str) -> Result<Greeted, String> {
    let (mut socket, hi) = hello(port, token, wire::TAKING)?;
    let screen = answered(&mut socket, wire::SCREEN)?;
    socket.set_read_timeout(None).map_err(|error| error.to_string())?;
    Ok(Greeted { socket, hi, screen })
}
fn found(file: &Path) -> Result<Option<Greeted>, String> {
    let Some(record) = hold::record_of(file) else {
        return Ok(None);
    };
    match greet(record.port, &record.token) {
        Err(why) if hold::lives_silent(file, record.holder) => Err(why),
        greeted => Ok(greeted.ok()),
    }
}
pub fn held(place: &Place, key: &str) -> bool {
    let file = place.file(key);
    hold::record_of(&file).is_some_and(|record| {
        reached(record.port).is_ok() || hold::lives_silent(&file, record.holder)
    })
}
pub fn end(place: &Place, key: &str) -> Result<(), String> {
    let file = place.file(key);
    let Some(record) = hold::record_of(&file) else { return Ok(()) };
    let said = told(place, key, wire::END, &[]);
    if said.is_ok() {
        ends_aside(file, record.holder);
        return Ok(());
    }
    let gone = if reached(record.port).is_ok() {
        hold::gone_within(&file, record.holder, Duration::ZERO)
    } else {
        !hold::lives_silent(&file, record.holder)
    };
    if gone {
        Ok(())
    } else {
        said
    }
}
fn ends_aside(file: PathBuf, holder: u32) {
    orden_base::lane::aside(move || {
        hold::gone_within(&file, holder, ENDS_WITHIN);
    });
}
#[derive(Clone, Debug, serde::Serialize, PartialEq, Eq)]
pub struct Listed {
    pub key: String,
    pub label: hold::Label,
    pub shell: Option<u32>,
    pub started: u64,
    pub last: u64,
    pub clients: u32,
    pub exit: Option<i64>,
    pub cols: u16,
    pub rows: u16,
}
fn asking(place: &Place, key: &str) -> Option<(TcpStream, wire::Hi, hold::Record)> {
    let record = hold::record_of(&place.file(key))?;
    let (socket, hi) = hello(record.port, &record.token, wire::ASKING).ok()?;
    Some((socket, hi, record))
}
pub fn listed(place: &Place) -> Vec<Listed> {
    let Ok(found) = std::fs::read_dir(&place.folder) else {
        return Vec::new();
    };
    let mut keys: Vec<String> = found
        .flatten()
        .filter_map(|one| {
            let name = one.file_name().into_string().ok()?;
            let key = name.strip_suffix(".json")?;
            (!key.contains('.')).then(|| key.to_owned())
        })
        .collect();
    keys.sort();
    keys.into_iter()
        .filter_map(|key| {
            let (_, hi, record) = asking(place, &key)?;
            Some(Listed {
                key,
                label: record.label,
                shell: hi.shell,
                started: record.started,
                last: hi.last.max(record.started),
                clients: hi.clients,
                exit: hi.exit,
                cols: hi.cols,
                rows: hi.rows,
            })
        })
        .collect()
}
pub fn told(place: &Place, key: &str, kind: u8, body: &[u8]) -> Result<(), String> {
    let (mut socket, _, _) = asking(place, key).ok_or_else(|| format!("no session {key}"))?;
    wire::send(&mut socket, kind, body).map_err(|error| error.to_string())
}
pub struct Fresh {
    pub launch: Launch,
    pub farewell: Vec<u8>,
    pub label: hold::Label,
}
impl Session {
    pub fn open(
        place: &Place,
        key: &str,
        cols: u16,
        rows: u16,
        fresh: impl FnOnce() -> Result<Fresh, String>,
    ) -> Result<(Self, Started), String> {
        let file = place.file(key);
        let (greeted, fresh) = if let Some(greeted) = found(&file)? {
            (greeted, false)
        } else {
            let Fresh { launch, farewell, label } = fresh()?;
            let token = hold::token()?;
            let spec = hold::Spec {
                program: launch.program,
                args: launch.args,
                folder: launch.folder,
                env: launch.env,
                cols,
                rows,
                file: file.clone(),
                token: token.clone(),
                farewell,
                label,
            };
            match hold::start(&place.starter, &spec) {
                Ok(port) => (greet(port, &token)?, true),
                Err(why) => (found(&file)?.ok_or(why)?, false),
            }
        };
        let Greeted { socket, hi, screen } = greeted;
        let reader = socket.try_clone().map_err(|error| error.to_string())?;
        let (input, queue) = mpsc::channel();
        let stream = Arc::new(Stream::default());
        if !screen.is_empty() {
            stream.lock().screen = Some((screen, hi.cols, hi.rows));
        }
        let session = Self {
            key: key.to_owned(),
            input,
            shell: hi.shell,
            holder: hi.holder,
            file,
            fresh,
            stream: Arc::clone(&stream),
        };
        session.resize(cols, rows);
        let started = Started { reader, writer: socket, queue, stream };
        Ok((session, started))
    }
    pub fn fresh(&self) -> bool {
        self.fresh
    }
    pub fn key(&self) -> &str {
        &self.key
    }
    fn tell(&self, kind: u8, body: &[u8]) -> bool {
        self.input.send(Some(wire::frame(kind, body))).is_ok()
    }
    pub fn write(&self, bytes: &[u8]) -> Result<(), String> {
        let told = || bytes.chunks(INPUT_PART).all(|part| self.tell(wire::INPUT, part));
        if self.stream.lock().over() || !told() {
            return Err(format!("the program in terminal {} is gone", self.key));
        }
        Ok(())
    }
    pub fn resize(&self, cols: u16, rows: u16) {
        self.stream.lock().size = (cols, rows);
        self.tell(wire::SIZE, &wire::size(cols, rows));
    }
    pub fn take(&self) {
        self.tell(wire::TAKE, &[]);
    }
    pub fn seen(&self, bytes: usize) {
        self.stream.change(|flow| flow.unseen = flow.unseen.saturating_sub(bytes));
        self.tell(wire::SEEN, &u64::try_from(bytes).unwrap_or(u64::MAX).to_le_bytes());
    }
    pub fn busy(&self) -> bool {
        process::busy(self.shell)
    }
    pub fn program(&self) -> Option<String> {
        process::program(self.shell)
    }
    pub fn ssh(&self) -> Option<super::remote::Destination> {
        let (program, args) = process::command(self.shell)?;
        super::remote::ssh_destination(&program, &args)
    }
    pub fn folder(&self) -> Option<String> {
        process::folder(self.shell)
    }
    pub fn shell(&self) -> Option<u32> {
        self.shell
    }
    fn quiet(&self) {
        self.stream.change(|flow| flow.ended = true);
    }
    pub fn end(&self) {
        self.quiet();
        self.tell(wire::END, &[]);
        let _ = self.input.send(None);
        ends_aside(self.file.clone(), self.holder);
    }
    pub fn detach(&self) {
        self.quiet();
        let _ = self.input.send(None);
    }
    pub fn over(&self) -> bool {
        self.stream.lock().exit.is_some()
    }
    pub fn over_by(&self, until: Instant) {
        let left = || until.saturating_duration_since(Instant::now());
        let mut flow = self.stream.lock();
        while flow.exit.is_none() && !left().is_zero() {
            flow = self
                .stream
                .changed
                .wait_timeout(flow, left())
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .0;
        }
    }
}
impl Started {
    pub fn run(self, sink: Sink, ended: impl FnOnce(&dyn Fn(&Session) -> bool) + Send + 'static) {
        let Self { reader, writer, queue, stream } = self;
        let sending = Arc::clone(&stream);
        orden_base::lane::aside(move || send(&sending, &sink));
        orden_base::lane::aside(move || write(writer, &queue));
        orden_base::lane::aside(move || {
            read(reader, &stream);
            ended(&|session: &Session| Arc::ptr_eq(&session.stream, &stream));
        });
    }
}
fn read(mut reader: TcpStream, stream: &Stream) {
    loop {
        let mut flow = stream.lock();
        while !flow.over() && flow.unseen + flow.waiting.len() > MOST_UNSEEN {
            flow = stream.wait(flow);
        }
        if flow.exit.is_some() {
            return;
        }
        drop(flow);
        let heard = wire::heard(&mut reader);
        stream.change(|flow| match heard {
            Ok(_) if flow.ended => {}
            Ok((wire::OUT, bytes)) => flow.waiting.extend_from_slice(&bytes),
            Ok((wire::SCREEN, screen)) => {
                flow.waiting.clear();
                flow.screen = Some((screen, flow.size.0, flow.size.1));
            }
            Ok((wire::WRITER, body)) => flow.writer = Some(body.first() == Some(&1)),
            Ok((wire::EXIT, body)) => {
                flow.exit =
                    Some(<[u8; 8]>::try_from(body.as_slice()).map_or(-1, i64::from_le_bytes));
            }
            Ok(_) => {}
            Err(_) => flow.exit = Some(-1),
        });
    }
}
fn next(stream: &Stream, last: Option<Instant>) -> Option<Out> {
    let mut flow = stream.lock();
    loop {
        if flow.ended {
            return None;
        }
        if let Some((screen, cols, rows)) = flow.screen.take() {
            return Some(Out::Screen(screen, cols, rows));
        }
        if let Some(writer) = flow.writer.take() {
            return Some(Out::Writer(writer));
        }
        let early = last.map_or(Duration::ZERO, |sent| FRAME.saturating_sub(sent.elapsed()));
        if flow.waiting.is_empty() {
            if let Some(code) = flow.exit {
                return Some(Out::Exit(code));
            }
            flow = stream.wait(flow);
        } else if early.is_zero() {
            let bytes = std::mem::take(&mut flow.waiting);
            flow.unseen += bytes.len();
            return Some(Out::Bytes(bytes));
        } else {
            drop(flow);
            thread::sleep(early);
            flow = stream.lock();
        }
    }
}
fn send(stream: &Stream, sink: &Sink) {
    let mut last = None;
    while let Some(out) = next(stream, last) {
        let (drawn, over) =
            (matches!(out, Out::Screen(..) | Out::Bytes(_)), matches!(out, Out::Exit(_)));
        sink(out);
        if over {
            return;
        }
        if drawn {
            last = Some(Instant::now());
        }
    }
}
fn write(mut writer: TcpStream, queue: &Receiver<Option<Vec<u8>>>) {
    for frame in queue {
        let Some(frame) = frame else {
            let _ = writer.shutdown(Shutdown::Write);
            return;
        };
        if writer.write_all(&frame).and_then(|()| writer.flush()).is_err() {
            return;
        }
    }
}
#[cfg(test)]
pub mod tests {
    use super::*;

    type Held = Arc<Mutex<Option<Session>>>;
    fn shell() -> Launch {
        let (program, args): (PathBuf, Vec<String>) = if cfg!(windows) {
            let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_owned());
            (PathBuf::from(root).join(r"System32\cmd.exe"), vec!["/q".to_owned()])
        } else {
            (PathBuf::from("/bin/sh"), Vec::new())
        };
        Launch {
            program,
            args,
            folder: Some(std::env::temp_dir()),
            env: vec![("TERM".to_owned(), "xterm-256color".to_owned())],
        }
    }
    const SAYS_OK: &str =
        if cfg!(windows) { "echo orden-%COMSPEC:~0,0%ok" } else { r#"echo orden-""ok"# };
    fn says(word: &str) -> String {
        if cfg!(windows) {
            format!("echo orden-%COMSPEC:~0,0%{word}")
        } else {
            format!("echo orden-\"\"{word}")
        }
    }
    const ENTER: &str = if cfg!(windows) { "\r" } else { "\n" };
    fn place() -> (tempfile::TempDir, Place) {
        let folder = tempfile::tempdir().expect("a folder");
        let place = Place { folder: folder.path().join("held"), starter: hold::tests::starter() };
        (folder, place)
    }
    fn asked_for(place: &Place, key: &str) -> Result<(Session, Started), String> {
        asked_at(place, key, 80, 24)
    }
    fn asked_at(
        place: &Place,
        key: &str,
        cols: u16,
        rows: u16,
    ) -> Result<(Session, Started), String> {
        Session::open(place, key, cols, rows, || {
            Ok(Fresh { launch: shell(), farewell: Vec::new(), label: hold::Label::default() })
        })
    }
    fn opened(place: &Place, key: &str, cols: u16, rows: u16) -> (Held, Receiver<Out>) {
        let (session, parts) = asked_at(place, key, cols, rows).expect("a shell");
        let held = Arc::new(Mutex::new(Some(session)));
        let (tell, heard) = mpsc::channel();
        let tell = Mutex::new(tell);
        let keeping = Arc::clone(&held);
        parts.run(
            Box::new(move |out| {
                let _ = tell.held().send(out);
            }),
            move |mine| {
                let mut slot = keeping.held();
                if slot.as_ref().is_some_and(mine) {
                    slot.take();
                }
            },
        );
        (held, heard)
    }
    fn started(cols: u16, rows: u16) -> (Held, Receiver<Out>, tempfile::TempDir) {
        let (folder, place) = place();
        let (held, heard) = opened(&place, "t1", cols, rows);
        (held, heard, folder)
    }
    #[test]
    fn a_copy_that_ends_at_once_or_does_not_run_leaves_the_start_to_the_app() {
        let named = if cfg!(windows) { r"System32\hostname.exe" } else { "bin/true" };
        let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "/usr".into());
        let ends = std::fs::read(PathBuf::from(root).join(named)).expect("a program");
        for (key, bytes) in [("ends", ends), ("no-program", b"not a program".to_vec())] {
            let (folder, mut place) = place();
            let apart = hold::Apart {
                folder: folder.path().join("holder"),
                bundled: folder.path().join("orden-hold.exe"),
            };
            orden_base::paths::put(&apart.bundled, bytes).expect("a bundle");
            place.starter.apart = Some(apart);
            let (held, heard) = opened(&place, key, 80, 24);
            line(&held, SAYS_OK);
            let (said, _) = printed_until(&held, &heard, "orden-ok");
            assert!(said.contains("orden-ok"), "{key}: {said:?}");
            assert!(folder.path().join("holder").is_dir(), "{key}: no copy was tried");
            taken(&held).end();
        }
    }
    fn typed(held: &Held, bytes: &str) {
        if let Some(session) = held.held().as_ref() {
            let _ = session.write(bytes.as_bytes());
        }
    }
    fn line(held: &Held, words: &str) {
        typed(held, &format!("{words}{ENTER}"));
    }
    fn followed(
        held: &Held,
        heard: &Receiver<Out>,
        within: u64,
        done: impl Fn(&str, &str) -> bool,
    ) -> (String, String, Option<i64>) {
        let until = Instant::now() + Duration::from_secs(within);
        let text = |bytes: &[u8]| String::from_utf8_lossy(bytes).into_owned();
        let (mut retold, mut live) = (Vec::new(), Vec::new());
        let mut code = None;
        while let Ok(out) = heard.recv_timeout(until.saturating_duration_since(Instant::now())) {
            match out {
                Out::Screen(more, _, _) => retold.extend(more),
                Out::Bytes(more) => {
                    if text(&more).contains("\u{1b}[6n") {
                        typed(held, "\u{1b}[1;1R");
                    }
                    if let Some(session) = held.held().as_ref() {
                        session.seen(more.len());
                    }
                    live.extend(more);
                }
                Out::Writer(_) => {}
                Out::Exit(said) => code = Some(said),
            }
            if code.is_some() || done(&text(&retold), &text(&live)) {
                break;
            }
        }
        (text(&retold), text(&live), code)
    }
    fn printed_until(held: &Held, heard: &Receiver<Out>, wanted: &str) -> (String, Option<i64>) {
        let (retold, live, code) =
            followed(held, heard, 20, |retold, live| [retold, live].concat().contains(wanted));
        (retold + &live, code)
    }
    fn printed_live(
        held: &Held,
        heard: &Receiver<Out>,
        wanted: &str,
        within: u64,
    ) -> (String, String) {
        let (retold, live, _) = followed(held, heard, within, |_, live| live.contains(wanted));
        (retold.escape_debug().to_string(), live.escape_debug().to_string())
    }
    #[test]
    fn what_no_page_took_in_comes_live_to_the_next_so_its_questions_are_answered() {
        let (_folder, place) = place();
        let (first, parts) = asked_for(&place, "unread").expect("a shell");
        thread::sleep(Duration::from_millis(2500));
        first.detach();
        drop((first, parts));
        assert!(let_go(&place), "the first page is still there");
        let (again, heard) = opened(&place, "unread", 80, 24);
        let (retold, live) = printed_live(&again, &heard, "\u{0}never", 5);
        let quiet = live.is_empty();
        line(&again, SAYS_OK);
        let (_, after) = printed_live(&again, &heard, "orden-ok", 20);
        taken(&again).end();
        assert!(
            !quiet && after.contains("orden-ok"),
            "the shell never answered: retold {retold:?}, live {live:?}, then {after:?}"
        );
        assert!(!retold.contains("[6n"), "a question no page answered was retold: {retold:?}");
    }
    fn taken(held: &Held) -> Session {
        held.held().take().expect("running")
    }
    fn soon(done: impl FnMut() -> bool) -> bool {
        soon_in(20, done)
    }
    pub fn soon_in(within: u64, mut done: impl FnMut() -> bool) -> bool {
        let until = Instant::now() + Duration::from_secs(within);
        while !done() {
            if Instant::now() > until {
                return false;
            }
            thread::sleep(Duration::from_millis(20));
        }
        true
    }
    fn let_go(place: &Place) -> bool {
        soon(|| listed(place).iter().any(|one| one.clients == 0))
    }
    fn took_in(held: &Held, place: &Place, cols: u16, rows: u16) {
        held.held().as_ref().expect("running").resize(cols, rows);
        let resized = soon(|| listed(place).iter().any(|one| (one.cols, one.rows) == (cols, rows)));
        assert!(resized, "the holder never heard what came after the words the page took in");
    }
    fn shown_again(held: &Held, heard: &Receiver<Out>, wanted: &str) -> (String, (u16, u16)) {
        let (screen, size) = match heard.recv_timeout(Duration::from_secs(20)) {
            Ok(Out::Screen(screen, cols, rows)) => (screen, (cols, rows)),
            other => panic!("no screen came back: {other:?}"),
        };
        let mut shown = String::from_utf8_lossy(&screen).into_owned();
        if !shown.contains(wanted) {
            shown += &printed_until(held, heard, wanted).0;
        }
        assert!(shown.contains(wanted), "it came back without {wanted}: {shown:?}");
        (shown, size)
    }
    #[test]
    fn a_shell_answers_resizes_and_exits() {
        let (held, heard, _folder) = started(80, 24);
        line(&held, SAYS_OK);
        let (said, _) = printed_until(&held, &heard, "orden-ok");
        assert!(said.contains("orden-ok"), "the shell printed: {said:?}");
        held.held().as_ref().expect("still running").resize(120, 40);
        line(&held, "exit 3");
        let (_, code) = printed_until(&held, &heard, "\u{0}never");
        assert_eq!(code, Some(3));
        let gone = soon(|| held.held().is_none());
        assert!(gone, "the session outlived its shell");
    }
    #[test]
    fn words_for_a_program_that_is_gone_are_refused() {
        let (_folder, place) = place();
        let (session, parts) = asked_for(&place, "gone").expect("a shell");
        session.write(b"").expect("a running shell takes words");
        let held = Arc::new(Mutex::new(Some(session)));
        let (tell, heard) = mpsc::channel();
        parts.run(Box::new(move |out| drop(tell.send(out))), |_| {});
        line(&held, "exit 3");
        assert_eq!(printed_until(&held, &heard, "\u{0}never").1, Some(3));
        assert!(taken(&held).write(b"x").is_err(), "a shell that has ended still takes words");
    }
    #[test]
    fn a_session_let_go_of_is_found_again_as_it_was() {
        let (_folder, place) = place();
        let (held, heard) = opened(&place, "kept", 80, 24);
        line(&held, SAYS_OK);
        let _ = printed_until(&held, &heard, "orden-ok");
        took_in(&held, &place, 90, 26);
        let first = taken(&held);
        let pid = first.shell().expect("a pid");
        assert!(first.fresh());
        first.detach();
        drop(first);
        assert!(let_go(&place), "the first tab is still there");
        assert!(orden_base::stat::running(pid), "letting go ended the shell");
        assert!(super::held(&place, "kept"));
        let (again, heard) = opened(&place, "kept", 100, 30);
        let session = taken(&again);
        assert!(!session.fresh(), "a second shell was started");
        assert_eq!(session.shell(), Some(pid));
        *again.held() = Some(session);
        assert_eq!(shown_again(&again, &heard, "orden-ok").1, (90, 26));
        line(&again, &says("again"));
        let (said, _) = printed_until(&again, &heard, "orden-again");
        assert!(said.contains("orden-again"), "the shell printed: {said:?}");
        let session = taken(&again);
        session.end();
        assert!(soon(|| !orden_base::stat::running(pid)), "the shell {pid} outlived its end");
        assert!(soon(|| !super::held(&place, "kept")), "the ended session is still listed");
    }
    fn holds_nothing_soon(place: &Place, key: &str) -> bool {
        soon(|| !super::held(place, key))
    }
    #[test]
    fn two_windows_that_ask_for_one_terminal_at_once_share_one_shell() {
        let (_folder, place) = place();
        let both = thread::scope(|scope| {
            let one = scope.spawn(|| asked_for(&place, "both").expect("a shell"));
            let other = scope.spawn(|| asked_for(&place, "both").expect("the same shell"));
            [one.join().expect("one"), other.join().expect("the other")]
        });
        assert_eq!(both[0].0.shell(), both[1].0.shell(), "each window has a shell of its own");
        assert!(both[0].0.fresh() != both[1].0.fresh(), "the shell was started once");
        super::end(&place, "both").expect("told to end");
        assert!(holds_nothing_soon(&place, "both"));
    }
    #[test]
    fn only_a_holder_that_is_gone_is_replaced() {
        let (_folder, place) = place();
        let (first, _parts) = asked_for(&place, "gone").expect("a shell");
        hold::gone_within(&first.file, first.holder, Duration::ZERO);
        assert!(holds_nothing_soon(&place, "gone"), "a killed holder is said to hold its shell");
        let (second, _parts) = asked_for(&place, "gone").expect("a new shell");
        assert!(second.fresh());
        super::end(&place, "gone").expect("told to end");
        assert!(holds_nothing_soon(&place, "gone"));
    }
    #[cfg(unix)]
    #[allow(unsafe_code)]
    #[test]
    fn a_holder_that_does_not_answer_is_neither_replaced_nor_left_when_its_tab_closes() {
        let (_folder, place) = place();
        let (first, _parts) = asked_for(&place, "silent").expect("a shell");
        let holder = libc::pid_t::try_from(first.holder).expect("a pid");
        first.detach();
        unsafe { libc::kill(holder, libc::SIGSTOP) };
        assert!(super::held(&place, "silent"));
        let again = Session::open(&place, "silent", 80, 24, || panic!("a second shell"));
        assert!(again.is_err(), "a stopped holder answered");
        unsafe { libc::kill(holder, libc::SIGCONT) };
        let (again, _parts) = asked_for(&place, "silent").expect("the same shell");
        assert_eq!((again.fresh(), again.shell()), (false, first.shell()));
        again.detach();
        unsafe { libc::kill(holder, libc::SIGSTOP) };
        super::end(&place, "silent").expect("a stopped holder is ended by force");
        assert!(holds_nothing_soon(&place, "silent"), "the stopped holder was left");
        let shell = first.shell().expect("a pid");
        assert!(soon(|| !orden_base::stat::running(shell)), "its shell was left");
    }
    fn writer_said(heard: &Receiver<Out>) -> Option<bool> {
        let until = Instant::now() + Duration::from_secs(10);
        while let Ok(out) = heard.recv_timeout(until.saturating_duration_since(Instant::now())) {
            if let Out::Writer(writer) = out {
                return Some(writer);
            }
        }
        None
    }
    #[test]
    fn a_session_let_go_of_is_listed_named_and_ended_from_the_list() {
        let (_folder, place) = place();
        let (held, heard) = opened(&place, "listed", 93, 27);
        line(&held, SAYS_OK);
        let _ = printed_until(&held, &heard, "orden-ok");
        let session = taken(&held);
        let pid = session.shell().expect("a pid");
        session.detach();
        assert!(let_go(&place), "the tab is still there");
        let found = listed(&place);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].key, "listed");
        assert_eq!(found[0].shell, Some(pid));
        assert_eq!(found[0].clients, 0);
        assert_eq!((found[0].cols, found[0].rows), (93, 27));
        assert!(found[0].last >= found[0].started && found[0].started > 0);
        told(&place, "listed", wire::NAME, b"Build").expect("named");
        let build = |one: &Listed| one.label.name.as_deref() == Some("Build");
        assert!(soon(|| listed(&place).iter().any(build)), "the list never said the new name");
        told(&place, "listed", wire::END, &[]).expect("ended");
        assert!(soon(|| !orden_base::stat::running(pid)), "the shell outlived its end");
        assert!(soon(|| listed(&place).is_empty()), "the ended session is still listed");
    }
    #[test]
    fn two_tabs_on_one_session_have_one_writer_and_take_over_switches_it() {
        let (_folder, place) = place();
        let (first, first_heard) = opened(&place, "shared", 80, 24);
        line(&first, SAYS_OK);
        let _ = printed_until(&first, &first_heard, "orden-ok");
        let (second, second_heard) = opened(&place, "shared", 100, 30);
        let sized = |cols| soon(|| listed(&place).first().is_some_and(|one| one.cols == cols));
        assert_eq!(writer_said(&first_heard), Some(false), "the first still typed");
        assert_eq!(listed(&place)[0].clients, 2);
        assert!(sized(100), "the shell is not as wide as the tab that types");
        line(&first, &says("lost"));
        line(&second, &says("second"));
        let (said, _) = printed_until(&first, &first_heard, "orden-second");
        assert!(said.contains("orden-second"), "the writer's line did not reach both");
        assert!(!said.contains("orden-lost"), "one that only watches typed");
        first.held().as_ref().expect("running").take();
        assert_eq!(writer_said(&first_heard), Some(true));
        assert_eq!(writer_said(&second_heard), Some(false));
        assert!(sized(80), "the shell kept the width of the other tab");
        second.held().as_ref().expect("running").take();
        assert_eq!(writer_said(&first_heard), Some(false));
        taken(&second).detach();
        assert_eq!(writer_said(&first_heard), Some(true), "nobody types once the writer left");
        assert!(sized(80), "the shell kept the width of a tab that left");
        let (third, third_heard) = opened(&place, "shared", 80, 24);
        line(&third, "exit 3");
        for (tab, heard) in [(&first, &first_heard), (&third, &third_heard)] {
            assert_eq!(printed_until(tab, heard, "\u{0}never").1, Some(3), "an end was not told");
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_fullscreen_program_comes_back_on_its_own_screen() {
        let (_folder, place) = place();
        let (held, heard) = opened(&place, "full", 80, 24);
        line(&held, r"printf '\033[?1049h\033[?1000hfull-''screen'");
        let _ = printed_until(&held, &heard, "full-screen");
        took_in(&held, &place, 90, 26);
        let first = taken(&held);
        first.detach();
        drop(first);
        let (again, heard) = opened(&place, "full", 80, 24);
        let (screen, _) = shown_again(&again, &heard, "full-screen");
        let (_, second) = screen.rsplit_once("\u{1b}[?1049h").expect("the second screen");
        assert!(second.contains("full-screen"));
        taken(&again).end();
    }
    #[cfg(unix)]
    #[test]
    fn an_ended_session_leaves_no_process_behind() {
        let (held, heard, _folder) = started(80, 24);
        line(&held, "sleep 300 & (sleep 301 &) ; echo orden-\"\"started");
        let _ = printed_until(&held, &heard, "orden-started");
        let session = taken(&held);
        let pid = i32::try_from(session.shell().expect("a pid")).expect("a pid");
        assert!(
            soon(|| hold::members(pid).len() >= 3),
            "the shell and its two sleeps: {:?}",
            hold::members(pid)
        );
        session.end();
        assert!(soon(|| hold::members(pid).is_empty()), "left running: {:?}", hold::members(pid));
    }
    #[test]
    fn a_session_ended_by_the_window_kills_its_shell() {
        let (held, heard, _folder) = started(80, 24);
        line(&held, SAYS_OK);
        let _ = printed_until(&held, &heard, "orden-ok");
        let session = taken(&held);
        let pid = session.shell().expect("a pid");
        session.end();
        let quiet_until = Instant::now() + Duration::from_secs(2);
        while let Ok(out) =
            heard.recv_timeout(quiet_until.saturating_duration_since(Instant::now()))
        {
            assert!(!matches!(out, Out::Exit(_)), "an ended session said its shell exited");
        }
        assert!(soon(|| !orden_base::stat::running(pid)), "the shell {pid} outlived its tab");
    }
    fn busy(held: &Held) -> bool {
        held.held().as_ref().is_some_and(Session::busy)
    }
    #[test]
    fn ctrl_c_interrupts_what_is_running() {
        let (held, heard, _folder) = started(80, 24);
        line(&held, SAYS_OK);
        let _ = printed_until(&held, &heard, "orden-ok");
        let (long, running) = if cfg!(windows) {
            ("ping -n 30 127.0.0.1", "127.0.0.1:")
        } else {
            ("sh -c 'echo orden-''running; exec sleep 30'", "orden-running")
        };
        line(&held, long);
        let _ = printed_until(&held, &heard, running);
        assert!(busy(&held), "{long} was not running");
        typed(&held, "\u{3}");
        line(&held, &says("back"));
        let (said, _) = printed_until(&held, &heard, "orden-back");
        assert!(said.contains("orden-back"), "Ctrl+C did not stop {long}: {said:?}");
        assert!(!busy(&held), "the shell is back but still busy");
        taken(&held).end();
    }
    #[test]
    fn a_program_that_ends_leaves_the_shell_idle() {
        let (held, heard, _folder) = started(80, 24);
        line(&held, SAYS_OK);
        let _ = printed_until(&held, &heard, "orden-ok");
        let (asks, asking, then, answer) = if cfg!(windows) {
            ("choice /c ab", "[A,B]", "&", "a")
        } else {
            ("sh -c 'echo orden-''asking; read answer'", "orden-asking", ";", ENTER)
        };
        line(&held, &format!("{asks} {then} {}", says("done")));
        let _ = printed_until(&held, &heard, asking);
        assert!(busy(&held), "{asks} was not running");
        typed(&held, answer);
        let (said, _) = printed_until(&held, &heard, "orden-done");
        assert!(said.contains("orden-done"), "{asks} never ended: {said:?}");
        assert!(!busy(&held), "the shell stayed busy after {asks} ended");
        taken(&held).end();
    }
}
