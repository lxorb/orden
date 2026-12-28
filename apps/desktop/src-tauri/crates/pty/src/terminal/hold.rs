use orden_base::Held as _;
use std::collections::{BTreeMap, VecDeque};
use std::ffi::OsStr;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use portable_pty::{native_pty_system, Child, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};

use super::wire;

pub const MODE: &str = "terminal-hold";
pub const SPEC: &str = "ORDEN_HOLD";
#[cfg(windows)]
const LEFT: &str = "ORDEN_HOLD_LEFT";
const COPY: &str = "orden-hold-";
const SAID: &str = "orden-hold ";
const REFUSED: &str = "orden-hold-refused ";
const KEPT: usize = 4 << 20;
const BEHIND: u64 = 1 << 20;
const PART: usize = 64 * 1024;
const GREETED_WITHIN: Duration = Duration::from_secs(5);
const STARTED_WITHIN: Duration = Duration::from_secs(20);
const PARTING: Duration = Duration::from_secs(3);
const SAID_AGAIN: Duration = Duration::from_millis(500);
const KILLED_WITHIN: Duration = Duration::from_secs(3);
const LINGER: Duration = Duration::from_millis(500);
const UNSEEN: Duration = Duration::from_secs(24 * 60 * 60);
const SCREENS: [u16; 3] = [47, 1047, 1049];
const TRACKED: [u16; 15] =
    [1, 7, 25, 47, 66, 1000, 1002, 1003, 1004, 1005, 1006, 1015, 1047, 1049, 2004];
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Spec {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub folder: Option<PathBuf>,
    pub env: Vec<(String, String)>,
    pub cols: u16,
    pub rows: u16,
    pub file: PathBuf,
    pub token: String,
    #[serde(default)]
    pub farewell: Vec<u8>,
    #[serde(default)]
    pub label: Label,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Label {
    pub shell: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Record {
    pub v: u32,
    pub port: u16,
    pub token: String,
    pub holder: u32,
    #[serde(default)]
    pub shell: Option<u32>,
    #[serde(default)]
    pub started: u64,
    #[serde(default)]
    pub label: Label,
}
#[derive(Clone, Debug)]
pub struct Apart {
    pub folder: PathBuf,
    pub bundled: PathBuf,
}
#[derive(Clone, Debug)]
pub struct Starter {
    pub apart: Option<Apart>,
    pub program: PathBuf,
    pub args: Vec<String>,
}
#[derive(Default)]
struct Modes {
    set: BTreeMap<u16, bool>,
    at: Scan,
    number: u32,
    numbers: Vec<u32>,
}
#[derive(Default, Clone, Copy, PartialEq, Eq)]
enum Scan {
    #[default]
    Ground,
    Escape,
    Csi,
    Private,
}
impl Modes {
    fn feed(&mut self, bytes: impl IntoIterator<Item = u8>) {
        for byte in bytes {
            self.one(byte);
        }
    }
    fn one(&mut self, byte: u8) {
        self.at = match (self.at, byte) {
            (_, 0x1b) => Scan::Escape,
            (Scan::Escape, b'[') => {
                self.number = 0;
                self.numbers.clear();
                Scan::Csi
            }
            (Scan::Escape, b'c') => {
                self.set.clear();
                Scan::Ground
            }
            (Scan::Private, b'0'..=b'9') => {
                self.number = (self.number * 10 + u32::from(byte - b'0')).min(100_000);
                Scan::Private
            }
            (Scan::Private, b';') => {
                if self.numbers.len() < 16 {
                    self.numbers.push(self.number);
                }
                self.number = 0;
                Scan::Private
            }
            (Scan::Private, b'h' | b'l') => {
                self.numbers.push(self.number);
                for one in self.numbers.drain(..) {
                    if let Some(mode) = u16::try_from(one).ok().filter(|one| TRACKED.contains(one))
                    {
                        self.set.insert(mode, byte == b'h');
                    }
                }
                Scan::Ground
            }
            (Scan::Csi, b'?') | (Scan::Private, 0x20..=0x3f) => Scan::Private,
            _ => Scan::Ground,
        };
    }
    fn prelude(&self) -> Vec<u8> {
        let screens = self.set.iter().filter(|(mode, _)| SCREENS.contains(mode));
        let rest = self.set.iter().filter(|(mode, _)| !SCREENS.contains(mode));
        screens
            .chain(rest)
            .flat_map(|(mode, on)| {
                format!("\x1b[?{mode}{}", if *on { 'h' } else { 'l' }).into_bytes()
            })
            .collect()
    }
}
#[derive(Default)]
struct Ring {
    bytes: VecDeque<u8>,
    start: u64,
    base: Modes,
}
impl Ring {
    fn end(&self) -> u64 {
        self.start + self.bytes.len() as u64
    }
    fn push(&mut self, more: &[u8]) {
        self.bytes.extend(more);
        if self.bytes.len() > KEPT {
            let over = self.bytes.len() - KEPT;
            self.base.feed(self.bytes.drain(..over));
            self.start += over as u64;
        }
    }
    fn after(&self, at: u64, most: usize) -> Vec<u8> {
        let skip = usize::try_from(at.saturating_sub(self.start)).unwrap_or(usize::MAX);
        let skip = skip.min(self.bytes.len());
        let end = skip.saturating_add(most).min(self.bytes.len());
        self.bytes.range(skip..end).copied().collect()
    }
    fn until(&self, at: u64) -> Vec<u8> {
        let end = usize::try_from(at.saturating_sub(self.start)).unwrap_or(usize::MAX);
        let mut out = self.base.prelude();
        out.extend(self.bytes.range(..end.min(self.bytes.len())));
        out
    }
}
struct Client {
    id: u64,
    at: u64,
    taken: u64,
    size: Option<(u16, u16)>,
    told: bool,
}
#[derive(Default)]
struct State {
    ring: Ring,
    clients: Vec<Client>,
    next: u64,
    size: (u16, u16),
    taken: u64,
    exit: Option<i64>,
    exited: Option<Instant>,
    last: u64,
    drained: bool,
    told: bool,
    ending: Option<Instant>,
    swept: bool,
}
impl State {
    fn client(&mut self, id: u64) -> Option<&mut Client> {
        self.clients.iter_mut().find(|one| one.id == id)
    }
    fn writer(&self) -> Option<&Client> {
        self.clients.last()
    }
    fn writing(&self, id: u64) -> bool {
        self.writer().is_some_and(|one| one.id == id)
    }
    fn lag(&self) -> u64 {
        self.writer().map_or(0, |one| self.ring.end().saturating_sub(one.at))
    }
    fn wanted(&self) -> (u16, u16) {
        self.writer().and_then(|one| one.size).unwrap_or(self.size)
    }
    fn take(&mut self, id: u64) {
        self.clients.sort_by_key(|one| one.id == id);
    }
    fn took(&mut self, id: u64, count: u64) {
        let Some(client) = self.client(id) else {
            return;
        };
        client.taken = client.taken.saturating_add(count).min(client.at);
        let taken = client.taken;
        self.taken = self.taken.max(taken);
    }
    fn hi(&self, shell: Option<u32>, writer: bool) -> wire::Hi {
        wire::Hi {
            v: wire::VERSION,
            holder: std::process::id(),
            shell,
            cols: self.size.0,
            rows: self.size.1,
            writer,
            last: self.last,
            clients: u32::try_from(self.clients.len()).unwrap_or(u32::MAX),
            exit: self.exit,
        }
    }
}
struct Holder {
    state: Mutex<State>,
    changed: Condvar,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    input: mpsc::Sender<Vec<u8>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    shell: Option<u32>,
    token: String,
    farewell: Vec<u8>,
    file: PathBuf,
    record: Mutex<Record>,
}
impl Holder {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.held()
    }
    fn wait<'a>(&self, state: MutexGuard<'a, State>) -> MutexGuard<'a, State> {
        self.changed.wait(state).unwrap_or_else(PoisonError::into_inner)
    }
    fn wait_for<'a>(&self, state: MutexGuard<'a, State>, most: Duration) -> MutexGuard<'a, State> {
        self.changed.wait_timeout(state, most).unwrap_or_else(PoisonError::into_inner).0
    }
    fn change(&self, change: impl FnOnce(&mut State)) {
        change(&mut self.lock());
        self.changed.notify_all();
    }
    fn part(&self, id: u64) {
        self.change(|state| state.clients.retain(|one| one.id != id));
        self.fit();
    }
    fn fit(&self) {
        let master = self.master.held();
        let Some(master) = master.as_deref() else {
            return;
        };
        let wanted = {
            let mut state = self.lock();
            let wanted = state.wanted();
            if state.size == wanted {
                return;
            }
            state.size = wanted;
            wanted
        };
        let _ = master.resize(size(wanted));
    }
    fn redraw(&self) {
        let master = self.master.held();
        let Some(master) = master.as_deref() else {
            return;
        };
        let (cols, rows) = self.lock().size;
        let _ = master.resize(size((cols, rows.saturating_sub(1))));
        thread::sleep(Duration::from_millis(50));
        let _ = master.resize(size((cols, rows)));
    }
}
fn size((cols, rows): (u16, u16)) -> PtySize {
    PtySize {
        rows: rows.clamp(1, 1000),
        cols: cols.clamp(2, 1000),
        pixel_width: 0,
        pixel_height: 0,
    }
}
#[cfg(windows)]
fn left() -> std::io::Result<()> {
    let mut command = orden_base::outside::command(std::env::current_exe()?);
    command.args(std::env::args_os().skip(1)).env(LEFT, "1");
    spawned(command.stdin(Stdio::null()).stderr(Stdio::null())).map(drop)
}
pub fn serve() -> i32 {
    #[cfg(windows)]
    if std::env::var_os(LEFT).is_none() {
        return i32::from(left().is_err());
    }
    let Some(spec) =
        std::env::var(SPEC).ok().and_then(|one| serde_json::from_str::<Spec>(&one).ok())
    else {
        return 2;
    };
    on_its_own();
    let told = hold(spec, |said| {
        let mut out = std::io::stdout();
        let _ = writeln!(out, "{said}").and_then(|()| out.flush());
    });
    i32::from(told.is_err())
}
#[cfg(unix)]
#[allow(unsafe_code)]
fn on_its_own() {
    unsafe {
        libc::setsid();
    }
}
#[cfg(windows)]
#[allow(unsafe_code)]
fn on_its_own() {
    use windows::Win32::System::Console::SetConsoleCtrlHandler;
    let _ = unsafe { SetConsoleCtrlHandler(None, false) };
}
fn hold(spec: Spec, say: impl Fn(String)) -> Result<(), String> {
    let opened = open(&spec);
    let (holder, reader, child, listener) = match opened {
        Ok(opened) => opened,
        Err(error) => {
            say(format!("{REFUSED}{error}"));
            return Err(error);
        }
    };
    let record = holder.record.held().clone();
    let _living = match claimed(&spec.file, &record) {
        Ok(lock) => lock,
        Err(error) => {
            say(format!("{REFUSED}{error}"));
            end_tree(holder.shell);
            return Err(error);
        }
    };
    let _ = spec.file.parent().map(std::env::set_current_dir);
    say(format!("{SAID}{}", record.port));
    let reading = Arc::clone(&holder);
    orden_base::lane::aside(move || read(&reading, reader));
    let waiting = Arc::clone(&holder);
    orden_base::lane::aside(move || wait(&waiting, child));
    let serving = Arc::clone(&holder);
    orden_base::lane::aside(move || {
        for stream in listener.incoming().flatten() {
            let one = Arc::clone(&serving);
            orden_base::lane::aside(move || attached(&one, stream));
        }
    });
    let mut state = holder.lock();
    loop {
        let done = match state.ending {
            Some(since) => state.swept || since.elapsed() > PARTING * 3,
            None => {
                state.told
                    || state.clients.is_empty()
                        && state.exited.is_some_and(|since| since.elapsed() > UNSEEN)
            }
        };
        if done {
            break;
        }
        state = holder.wait_for(state, Duration::from_secs(1));
    }
    drop(state);
    let one = alone(&spec.file);
    forget(&spec.file, record.holder);
    drop(one);
    let mut state = holder.lock();
    while !state.clients.is_empty() {
        state = holder.wait(state);
    }
    Ok(())
}
type Opened = (Arc<Holder>, Box<dyn Read + Send>, Box<dyn Child + Send + Sync>, TcpListener);
fn open(spec: &Spec) -> Result<Opened, String> {
    let pair = native_pty_system()
        .openpty(size((spec.cols, spec.rows)))
        .map_err(|error| format!("could not open a terminal: {error}"))?;
    let mut command = CommandBuilder::new(&spec.program);
    command.args(&spec.args);
    command.env_remove(SPEC);
    #[cfg(windows)]
    command.env_remove(LEFT);
    for (name, value) in orden_base::outside::env() {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        }
    }
    if let Some(folder) = &spec.folder {
        command.cwd(folder);
    }
    for (name, value) in &spec.env {
        command.env(name, value);
    }
    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|error| format!("could not start {}: {error}", spec.program.display()))?;
    drop(pair.slave);
    let reader = pair.master.try_clone_reader().map_err(|error| error.to_string())?;
    let mut writer = pair.master.take_writer().map_err(|error| error.to_string())?;
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0)))
        .map_err(|error| error.to_string())?;
    let port = listener.local_addr().map_err(|error| error.to_string())?.port();
    let shell = child.process_id();
    let (input, typed) = mpsc::channel::<Vec<u8>>();
    orden_base::lane::aside(move || {
        for bytes in typed {
            let _ = writer.write_all(&bytes).and_then(|()| writer.flush());
        }
    });
    let holder = Arc::new(Holder {
        state: Mutex::new(State { size: (spec.cols, spec.rows), ..State::default() }),
        changed: Condvar::new(),
        killer: Mutex::new(child.clone_killer()),
        shell,
        master: Mutex::new(Some(pair.master)),
        input,
        token: spec.token.clone(),
        farewell: spec.farewell.clone(),
        file: spec.file.clone(),
        record: Mutex::new(Record {
            v: wire::VERSION,
            port,
            token: spec.token.clone(),
            holder: std::process::id(),
            shell,
            started: orden_base::clock::now(),
            label: spec.label.clone(),
        }),
    });
    Ok((holder, reader, child, listener))
}
fn read(holder: &Holder, mut reader: Box<dyn Read + Send>) {
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        {
            let mut state = holder.lock();
            while state.ending.is_none() && state.lag() > BEHIND {
                state = holder.wait(state);
            }
        }
        match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => holder.change(|state| {
                state.ring.push(&buffer[..count]);
                state.last = orden_base::clock::now();
            }),
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => break,
        }
    }
    holder.change(|state| state.drained = true);
}
fn wait(holder: &Holder, mut child: Box<dyn Child + Send + Sync>) {
    let code = child
        .wait()
        .ok()
        .filter(|status| status.signal().is_none())
        .map_or(-1, |status| i64::from(status.exit_code()));
    let mut until = Instant::now() + LINGER;
    let mut state = holder.lock();
    state.exit = Some(code);
    state.exited = Some(Instant::now());
    holder.changed.notify_all();
    while !state.drained {
        if state.lag() > BEHIND {
            state = holder.wait(state);
            until = Instant::now() + LINGER;
            continue;
        }
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        state = holder.wait_for(state, left);
    }
    state.drained = true;
    drop(state);
    holder.changed.notify_all();
}
fn end(holder: &Arc<Holder>) {
    {
        let mut state = holder.lock();
        if state.ending.is_some() {
            return;
        }
        state.ending = Some(Instant::now());
    }
    holder.changed.notify_all();
    let holder = Arc::clone(holder);
    orden_base::lane::aside(move || {
        let until = Instant::now() + PARTING;
        while !holder.farewell.is_empty() && Instant::now() < until {
            let _ = holder.input.send(holder.farewell.clone());
            let again = Instant::now() + SAID_AGAIN;
            let mut state = holder.lock();
            while state.exit.is_none() && Instant::now() < again {
                let left = again.saturating_duration_since(Instant::now());
                state = holder.wait_for(state, left);
            }
            if state.exit.is_some() {
                break;
            }
        }
        if holder.lock().exit.is_none() {
            end_tree(holder.shell);
            let _ = holder.killer.held().kill();
        }
        let master = holder.master.held().take();
        drop(master);
        holder.change(|state| state.swept = true);
    });
}
fn attached(holder: &Arc<Holder>, mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(GREETED_WITHIN));
    let Ok((wire::HELLO, hello)) = wire::heard(&mut stream) else {
        return;
    };
    let Some((&flags, token)) = hello.split_first() else {
        return;
    };
    if !wire::same(token, holder.token.as_bytes()) {
        return;
    }
    let _ = stream.set_read_timeout(None);
    let _ = stream.set_nodelay(true);
    if flags & wire::ASKING != 0 {
        asked(holder, stream);
        return;
    }
    let Ok(out) = stream.try_clone() else {
        return;
    };
    let (id, hi, screen, nudge) = {
        let mut state = holder.lock();
        let id = state.next;
        state.next += 1;
        let at = state.taken.clamp(state.ring.start, state.ring.end());
        let place = if flags & wire::TAKING == 0 { 0 } else { state.clients.len() };
        state.clients.insert(place, Client { id, at, taken: at, size: None, told: false });
        let writer = state.writing(id);
        if let Some(client) = state.client(id) {
            client.told = writer;
        }
        let hi = state.hi(holder.shell, writer);
        let nudge = writer && state.ring.start > 0 && state.exit.is_none();
        (id, hi, state.ring.until(at), nudge)
    };
    holder.changed.notify_all();
    let sending = Arc::clone(holder);
    orden_base::lane::aside(move || send(&sending, id, out, &hi, &screen, nudge));
    loop {
        match wire::heard(&mut stream) {
            Ok((wire::INPUT, bytes)) => {
                let writes = {
                    let state = holder.lock();
                    state.writing(id) && state.exit.is_none() && state.ending.is_none()
                };
                if writes {
                    let _ = holder.input.send(bytes);
                }
            }
            Ok((wire::SIZE, body)) => {
                if let (Some(size), Some(client)) = (wire::size_of(&body), holder.lock().client(id))
                {
                    client.size = Some(size);
                }
                holder.fit();
            }
            Ok((wire::TAKE, _)) => {
                holder.change(|state| state.take(id));
                holder.fit();
            }
            Ok((wire::END, _)) => end(holder),
            Ok((wire::NAME, body)) => renamed(holder, &body),
            Ok((wire::SEEN, body)) => {
                if let Ok(count) = <[u8; 8]>::try_from(body.as_slice()) {
                    holder.lock().took(id, u64::from_le_bytes(count));
                }
            }
            Ok(_) => {}
            Err(_) => break,
        }
    }
    holder.part(id);
}
fn asked(holder: &Arc<Holder>, mut stream: TcpStream) {
    let hi = holder.lock().hi(holder.shell, false);
    let told = serde_json::to_vec(&hi)
        .map_err(std::io::Error::other)
        .and_then(|hi| wire::send(&mut stream, wire::HI, &hi));
    if told.is_err() {
        return;
    }
    while let Ok((kind, body)) = wire::heard(&mut stream) {
        match kind {
            wire::NAME => renamed(holder, &body),
            wire::END => end(holder),
            _ => {}
        }
    }
}
fn renamed(holder: &Holder, body: &[u8]) {
    let name = String::from_utf8_lossy(body).trim().to_owned();
    let mut record = holder.record.held();
    record.label.name = (!name.is_empty()).then(|| name.chars().take(200).collect());
    let _alone = alone(&holder.file);
    if read_record(&holder.file).is_some_and(|one| one.token == record.token) {
        let _ = write_record(&holder.file, &record);
    }
}
enum Next {
    Screen(Vec<u8>),
    Bytes(Vec<u8>),
    Writer(bool),
    Exit(i64),
}
fn send(holder: &Holder, id: u64, mut out: TcpStream, hi: &wire::Hi, screen: &[u8], nudge: bool) {
    let greeted = serde_json::to_vec(hi)
        .map_err(std::io::Error::other)
        .and_then(|hi| wire::send(&mut out, wire::HI, &hi))
        .and_then(|()| wire::send(&mut out, wire::SCREEN, screen));
    if greeted.is_err() {
        holder.part(id);
        return;
    }
    if nudge {
        holder.redraw();
    }
    loop {
        let next = {
            let mut state = holder.lock();
            loop {
                let start = state.ring.start;
                let end = state.ring.end();
                let exit = state.exit.filter(|_| state.drained);
                let writer = state.writing(id);
                let Some(client) = state.client(id) else {
                    return;
                };
                if client.at < start {
                    client.at = start;
                    client.taken = start;
                    break Next::Screen(state.ring.until(start));
                }
                if client.told != writer {
                    client.told = writer;
                    break Next::Writer(writer);
                }
                if client.at < end {
                    let at = client.at;
                    let part = state.ring.after(at, PART);
                    if let Some(client) = state.client(id) {
                        client.at = at + part.len() as u64;
                    }
                    break Next::Bytes(part);
                }
                if let Some(code) = exit {
                    break Next::Exit(code);
                }
                state = holder.wait(state);
            }
        };
        holder.changed.notify_all();
        let sent = match &next {
            Next::Screen(screen) => wire::send(&mut out, wire::SCREEN, screen),
            Next::Bytes(bytes) => wire::send(&mut out, wire::OUT, bytes),
            Next::Writer(writer) => wire::send(&mut out, wire::WRITER, &[u8::from(*writer)]),
            Next::Exit(code) => wire::send(&mut out, wire::EXIT, &code.to_le_bytes()),
        };
        if sent.is_err() {
            holder.part(id);
            return;
        }
        match next {
            Next::Screen(_) => holder.redraw(),
            Next::Exit(_) => {
                holder.change(|state| state.told = true);
                return;
            }
            Next::Bytes(_) | Next::Writer(_) => {}
        }
    }
}
#[derive(PartialEq, Eq)]
enum Holding {
    Lives,
    Gone,
    Untold,
}
fn lock_of(file: &Path, holder: u32) -> PathBuf {
    file.with_extension(format!("{holder}.lock"))
}
fn holding(file: &Path, holder: u32) -> Holding {
    match orden_base::paths::open_again(lock_of(file, holder)) {
        Ok(lock) if lock.try_lock().is_ok() => Holding::Gone,
        Ok(_) => Holding::Lives,
        Err(_) => Holding::Untold,
    }
}
fn lock_at(path: &Path) -> Option<File> {
    orden_base::paths::lock_file(path).ok()
}
fn alone(file: &Path) -> Option<File> {
    let lock = lock_at(&file.with_file_name("records.lock"))?;
    while let Err(error) = lock.lock() {
        if error.kind() != std::io::ErrorKind::Interrupted {
            return None;
        }
    }
    Some(lock)
}
fn claimed(file: &Path, record: &Record) -> Result<Option<File>, String> {
    let parent = file.parent().ok_or_else(|| "a session has a folder".to_owned())?;
    std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let _alone = alone(file);
    if kept(file).is_some() {
        return Err("the session is already held".to_owned());
    }
    let path = lock_of(file, record.holder);
    let lock = lock_at(&path).filter(|lock| lock.try_lock().is_ok());
    if lock.is_none() {
        let _ = orden_base::kept::delete_own_file(path);
    }
    write_record(file, record).inspect_err(|_| forget(file, record.holder))?;
    Ok(lock)
}
fn write_record(file: &Path, record: &Record) -> Result<(), String> {
    let bytes = serde_json::to_vec(record).map_err(|error| error.to_string())?;
    orden_base::paths::write_privately(file, &bytes)
}
fn read_record(file: &Path) -> Option<Record> {
    let bytes = std::fs::read(file).ok().filter(|bytes| bytes.len() <= 4096)?;
    serde_json::from_slice(&bytes).ok()
}
fn forget(file: &Path, holder: u32) {
    if read_record(file).is_some_and(|record| record.holder == holder) {
        let _ = orden_base::kept::delete_own_file(file);
    }
    let _ = orden_base::kept::delete_own_file(lock_of(file, holder));
}
fn kept(file: &Path) -> Option<Record> {
    let record = read_record(file)?;
    if holding(file, record.holder) == Holding::Gone {
        forget(file, record.holder);
        return None;
    }
    Some(record)
}
pub fn record_of(file: &Path) -> Option<Record> {
    let _alone = alone(file);
    kept(file)
}
pub fn lives_silent(file: &Path, holder: u32) -> bool {
    lives(file, holder, false)
}
fn lives(file: &Path, holder: u32, killed: bool) -> bool {
    let _alone = alone(file);
    let lives = holding(file, holder) == Holding::Lives;
    if !lives {
        forget(file, holder);
    } else if killed {
        kill(holder);
    }
    lives
}
pub fn gone_within(file: &Path, holder: u32, patience: Duration) -> bool {
    let since = Instant::now();
    loop {
        let waited = since.elapsed();
        if !lives(file, holder, waited >= patience) {
            return true;
        }
        if waited >= patience + KILLED_WITHIN {
            return false;
        }
        thread::sleep(SAID_AGAIN);
    }
}
#[cfg(unix)]
fn kill(holder: u32) {
    if let Some(pid) = i32::try_from(holder).ok().filter(|pid| *pid > 1) {
        signal(pid, libc::SIGKILL);
    }
}
#[cfg(windows)]
#[allow(unsafe_code)]
fn kill(holder: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
    unsafe {
        if let Ok(process) = OpenProcess(PROCESS_TERMINATE, false, holder) {
            let _ = TerminateProcess(process, 1);
            let _ = CloseHandle(process);
        }
    }
}
impl Apart {
    fn copied(&self) -> Result<PathBuf, String> {
        use orden_base::paths::{cannot, fnv1a, made, made_new, write_atomically};
        let bytes =
            std::fs::read(&self.bundled).map_err(|error| cannot("read", &self.bundled, &error))?;
        let program = self.folder.join(format!("{COPY}{:016x}.exe", fnv1a(&bytes)));
        let whole = || std::fs::read(&program).is_ok_and(|there| there == bytes);
        if !whole() {
            made(&self.folder)?;
            made_new(&program, &bytes)?;
            if !whole() {
                write_atomically(&program, &bytes)?;
            }
        }
        let all = std::fs::read_dir(&self.folder).into_iter().flatten().flatten();
        for old in all.filter(|one| is_copy(&one.file_name())).map(|one| one.path()) {
            if old != program {
                let _ = orden_base::kept::delete_own_file(old);
            }
        }
        Ok(program)
    }
}
fn is_copy(name: &OsStr) -> bool {
    name.to_str()
        .and_then(|name| name.strip_prefix(COPY)?.strip_suffix(".exe"))
        .is_some_and(|hash| hash.len() == 16 && hash.bytes().all(|one| one.is_ascii_hexdigit()))
}
pub fn start(how: &Starter, spec: &Spec) -> Result<u16, String> {
    let told = serde_json::to_string(spec).map_err(|error| error.to_string())?;
    if let Some(apart) = &how.apart {
        match apart.copied().and_then(|program| begun(&program, &[], &told)) {
            Ok(said) => return said,
            Err(why) => orden_base::logs::note(
                "warn",
                &format!("a terminal starts from the app, whose next update ends it: {why}"),
            ),
        }
    }
    begun(&how.program, &how.args, &told)?
}
fn begun(program: &Path, args: &[String], told: &str) -> Result<Result<u16, String>, String> {
    let mut command = orden_base::outside::command(program);
    command
        .args(args)
        .env(SPEC, told)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = spawned(&mut command).map_err(|error| error.to_string())?;
    let out = child.stdout.take().ok_or_else(|| "the session said nothing".to_owned())?;
    orden_base::printed::left_running(child);
    let (tell, heard) = mpsc::channel();
    orden_base::lane::aside(move || {
        for line in BufReader::new(out).lines() {
            let Ok(line) = line else { break };
            if let Some(port) = line.strip_prefix(SAID) {
                let _ = tell.send(port.trim().parse::<u16>().map_err(|error| error.to_string()));
                return;
            }
            if let Some(why) = line.strip_prefix(REFUSED) {
                let _ = tell.send(Err(why.to_owned()));
                return;
            }
        }
    });
    heard.recv_timeout(STARTED_WITHIN).map_err(|why| {
        let late = if why == mpsc::RecvTimeoutError::Timeout { " in time" } else { "" };
        format!("the session did not start{late}")
    })
}
#[cfg(windows)]
fn spawned(command: &mut Command) -> std::io::Result<std::process::Child> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
    command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB);
    command.spawn().or_else(|_| {
        orden_base::logs::note(
            "warn",
            "a terminal's shell starts in the job Orden runs in, which may end it with Orden",
        );
        command.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
        command.spawn()
    })
}
#[cfg(not(windows))]
fn spawned(command: &mut Command) -> std::io::Result<std::process::Child> {
    command.spawn()
}
pub fn token() -> Result<String, String> {
    let mut random = [0u8; 32];
    getrandom::fill(&mut random).map_err(|error| error.to_string())?;
    Ok(orden_base::words::hex(&random))
}
#[cfg(unix)]
#[allow(unsafe_code)]
fn signal(pid: i32, signal: i32) {
    unsafe {
        libc::kill(pid, signal);
    }
}
#[cfg(unix)]
fn end_tree(shell: Option<u32>) {
    let Some(session) = shell.and_then(|one| i32::try_from(one).ok()).filter(|one| *one > 1) else {
        return;
    };
    signal(-session, libc::SIGHUP);
    signal(session, libc::SIGHUP);
    let until = Instant::now() + Duration::from_millis(300);
    while Instant::now() < until && !members(session).is_empty() {
        thread::sleep(Duration::from_millis(20));
    }
    let until = Instant::now() + PARTING;
    loop {
        let left = members(session);
        if left.is_empty() || Instant::now() > until {
            break;
        }
        for pid in left {
            signal(pid, libc::SIGKILL);
        }
        thread::sleep(Duration::from_millis(20));
    }
}
#[cfg(windows)]
fn end_tree(_shell: Option<u32>) {}
#[cfg(target_os = "linux")]
pub fn members(session: i32) -> Vec<i32> {
    orden_base::stat::all()
        .into_iter()
        .filter(|(_, stat)| !stat.gone() && stat.session == session)
        .filter_map(|(pid, _)| i32::try_from(pid).ok())
        .collect()
}
#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
pub fn members(session: i32) -> Vec<i32> {
    let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
    let Ok(room) = usize::try_from(count) else {
        return Vec::new();
    };
    let mut pids: Vec<libc::c_int> = vec![0; room + 64];
    let bytes = libc::c_int::try_from(pids.len() * std::mem::size_of::<libc::c_int>())
        .unwrap_or(libc::c_int::MAX);
    let found = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
    pids.truncate(usize::try_from(found).unwrap_or(0).min(pids.len()));
    let runs = |pid: i32| {
        super::process::info_of::<libc::proc_bsdinfo>(pid, libc::PROC_PIDTBSDINFO)
            .is_some_and(|info| info.pbi_status != libc::SZOMB)
    };
    pids.retain(|&pid| pid > 0 && unsafe { libc::getsid(pid) } == session && runs(pid));
    pids
}
#[cfg(test)]
pub mod tests {
    use super::*;

    #[test]
    #[ignore = "the holder the other tests start as a process of its own"]
    fn holder() {
        if std::env::var_os(SPEC).is_some() {
            std::process::exit(serve());
        }
    }
    pub fn starter() -> Starter {
        Starter {
            apart: None,
            program: std::env::current_exe().expect("the test binary"),
            args: [
                "--exact",
                "terminal::hold::tests::holder",
                "--ignored",
                "--nocapture",
                "--test-threads=1",
                "-q",
            ]
            .map(str::to_owned)
            .to_vec(),
        }
    }
    #[test]
    fn the_copy_a_holder_runs_from_is_the_bundled_program_and_old_ones_go_unless_they_run() {
        let dir = tempfile::tempdir().expect("a folder");
        let apart =
            Apart { folder: dir.path().join("holder"), bundled: dir.path().join("orden-hold.exe") };
        let there = || {
            let all = std::fs::read_dir(&apart.folder).expect("the folder").flatten();
            all.filter(|one| is_copy(&one.file_name())).count()
        };
        assert!(apart.copied().is_err(), "nothing is bundled");
        let shell = std::env::var_os("ComSpec").unwrap_or_else(|| "/bin/sh".into());
        let program = std::fs::read(shell).expect("a program");
        orden_base::paths::put(&apart.bundled, &program).expect("a bundle");
        let first = apart.copied().expect("a copy");
        orden_base::paths::put(&first, "cut short").expect("a broken copy");
        let strange = ["mine.exe", "orden-hold-mine.exe", "orden-hold-0123456789abcdef.txt"];
        for one in strange {
            orden_base::paths::put(apart.folder.join(one), "kept").expect("another file");
        }
        assert_eq!(apart.copied(), Ok(first.clone()));
        assert_eq!((std::fs::read(&first).ok().as_ref(), there()), (Some(&program), 1));
        let mut running = cfg!(windows).then(|| {
            let mut copy = Command::new(&first);
            copy.stdin(Stdio::piped()).stdout(Stdio::null()).spawn().expect("a running copy")
        });
        assert_eq!(apart.copied(), Ok(first.clone()));
        orden_base::paths::put(&apart.bundled, "the next version").expect("an update");
        let second = apart.copied().expect("a copy while the old one runs");
        assert_eq!((second != first, there()), (true, if running.is_some() { 2 } else { 1 }));
        if let Some(running) = &mut running {
            assert!(running.try_wait().expect("its state").is_none());
            drop(running.stdin.take());
            running.wait().expect("its end");
        }
        assert_eq!((apart.copied(), there()), (Ok(second), 1));
        assert!(strange.iter().all(|one| apart.folder.join(one).exists()), "a stranger went");
    }
    #[test]
    fn a_holder_that_refuses_is_told_from_a_program_that_ends_without_a_word() {
        let dir = tempfile::tempdir().expect("a folder");
        let spec = Spec {
            program: dir.path().join("no-shell"),
            args: Vec::new(),
            folder: None,
            env: Vec::new(),
            cols: 80,
            rows: 24,
            file: dir.path().join("held").join("t1.json"),
            token: "t".to_owned(),
            farewell: Vec::new(),
            label: Label::default(),
        };
        let told = serde_json::to_string(&spec).expect("a spec");
        let how = starter();
        let refused = begun(&how.program, &how.args, &told);
        assert!(refused.as_ref().is_ok_and(Result::is_err), "{refused:?}");
        let silent = begun(Path::new("hostname"), &[], &told);
        assert!(silent.is_err(), "{silent:?}");
    }
    #[test]
    fn two_apps_that_make_the_copy_at_once_both_have_it() {
        let dir = tempfile::tempdir().expect("a folder");
        let apart =
            Apart { folder: dir.path().join("holder"), bundled: dir.path().join("orden-hold.exe") };
        orden_base::paths::put(&apart.bundled, vec![7; 4 << 20]).expect("a bundle");
        let made: Vec<_> = (0..8)
            .map(|_| {
                let apart = apart.clone();
                orden_base::lane::beside(move || apart.copied())
            })
            .collect();
        let made: Vec<_> = made.into_iter().map(orden_base::lane::Beside::join).collect();
        assert!(made.iter().all(|one| one.is_ok() && *one == made[0]), "{made:?}");
    }
    #[test]
    fn a_holder_no_port_here_leads_to_is_not_ended_by_its_number() {
        use crate::terminal::session::{end, Place};
        let folder = tempfile::tempdir().expect("a folder");
        let (program, args): (_, &[&str]) =
            if cfg!(windows) { ("ping", &["-n", "60", "127.0.0.1"]) } else { ("sleep", &["60"]) };
        let mut stranger =
            Command::new(program).args(args).stdout(Stdio::null()).spawn().expect("a process");
        let closed = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("a port");
        let record = Record {
            v: wire::VERSION,
            port: closed.local_addr().expect("its number").port(),
            token: "far".to_owned(),
            holder: stranger.id(),
            shell: None,
            started: 0,
            label: Label::default(),
        };
        drop(closed);
        let file = folder.path().join("far.json");
        let lock = lock_at(&lock_of(&file, record.holder)).expect("a lock file");
        lock.try_lock().expect("a free lock");
        write_record(&file, &record).expect("a record");
        let place = Place { folder: folder.path().to_owned(), starter: starter() };
        assert!(end(&place, "far").is_err(), "nobody was there to be told");
        thread::sleep(Duration::from_secs(1));
        let left = stranger.try_wait().expect("its state").is_none();
        let kept = file.exists();
        lock.unlock().expect("let go of");
        end(&place, "far").expect("nothing runs any more");
        let _ = stranger.kill();
        let _ = stranger.wait();
        assert!(left, "a process that only has the number of a holder elsewhere was ended");
        assert!(kept, "the record of a holder that lives was removed");
        assert!(!file.exists(), "the record of a holder that is gone stays");
    }
    fn modes(bytes: &[u8]) -> Vec<u8> {
        let mut modes = Modes::default();
        modes.feed(bytes.iter().copied());
        modes.prelude()
    }
    #[test]
    fn the_modes_a_dropped_part_set_are_set_again_first() {
        assert_eq!(modes(b"plain text\r\n"), b"");
        assert_eq!(
            modes(b"\x1b[?2004h\x1b[?1049h\x1b[2J\x1b[?1;1000h"),
            b"\x1b[?1049h\x1b[?1h\x1b[?1000h\x1b[?2004h".to_vec()
        );
        assert_eq!(modes(b"\x1b[?1049h\x1b[?1049l"), b"\x1b[?1049l".to_vec());
        assert_eq!(modes(b"\x1b[?1049h\x1bc"), b"");
        assert_eq!(modes(b"\x1b[?9999h\x1b[1049h"), b"");
    }
    #[test]
    fn a_mode_split_between_two_reads_is_still_seen() {
        let mut modes = Modes::default();
        modes.feed(b"\x1b[?10".iter().copied());
        modes.feed(b"49h".iter().copied());
        assert_eq!(modes.prelude(), b"\x1b[?1049h".to_vec());
    }
    #[test]
    fn the_ring_keeps_its_end_and_what_it_dropped_shapes_the_screen() {
        let mut ring = Ring::default();
        ring.push(b"\x1b[?1049h");
        ring.push(&vec![b'x'; KEPT]);
        assert_eq!(ring.bytes.len(), KEPT);
        assert_eq!(ring.end(), KEPT as u64 + 8);
        let whole = ring.until(ring.end());
        assert!(whole.starts_with(b"\x1b[?1049hxxx"));
        assert_eq!(whole.len(), 8 + KEPT);
        assert_eq!(ring.until(ring.end() - 3).len(), 8 + KEPT - 3);
        assert_eq!(ring.until(0), b"\x1b[?1049h".to_vec());
        assert_eq!(ring.after(ring.end() - 3, 10), b"xxx".to_vec());
    }
}
