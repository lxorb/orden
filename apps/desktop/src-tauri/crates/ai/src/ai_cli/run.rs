use orden_base::family::{self, Family};
use orden_base::Held as _;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;

const LONGEST_LINE: u64 = 8 << 20;
const ERR_TAIL: usize = 16 << 10;
#[derive(Debug, PartialEq, Eq)]
pub enum Heard {
    Line(String),
    End(Ended),
}
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ended {
    pub code: Option<i32>,
    pub timed_out: bool,
    pub stopped: bool,
    pub err: String,
}
struct Shared {
    child: Mutex<Option<Child>>,
    family: Family,
    stopped: AtomicBool,
    timed_out: AtomicBool,
    input: Mutex<Option<mpsc::Sender<Vec<u8>>>>,
    spoken: AtomicBool,
}
impl Shared {
    fn child(&self) -> MutexGuard<'_, Option<Child>> {
        self.child.held()
    }
    fn input(&self) -> MutexGuard<'_, Option<mpsc::Sender<Vec<u8>>>> {
        self.input.held()
    }
    fn end(&self) {
        let held = self.child();
        if held.is_some() {
            self.family.end();
        }
    }
    fn gone(&self) -> bool {
        self.child().as_mut().is_none_or(|child| matches!(child.try_wait(), Ok(Some(_))))
    }
}
#[derive(Clone)]
pub struct Running(Arc<Shared>);
impl Running {
    pub fn stop(&self) {
        self.0.stopped.store(true, Ordering::SeqCst);
        self.0.end();
    }
    pub fn write_line(&self, line: &str) -> io::Result<()> {
        let mut held = self.0.input();
        let closed = || io::Error::new(io::ErrorKind::BrokenPipe, "the input is closed");
        let input = held.as_ref().ok_or_else(closed)?;
        let mut bytes = Vec::with_capacity(line.len() + 1);
        bytes.extend_from_slice(line.as_bytes());
        bytes.push(b'\n');
        if input.send(bytes).is_err() {
            held.take();
            return Err(closed());
        }
        drop(held);
        self.0.spoken.store(true, Ordering::SeqCst);
        Ok(())
    }
    pub fn close_input(&self) {
        self.0.input().take();
    }
}
#[derive(Clone, Copy, Debug)]
enum Limit {
    Total(Duration),
    Idle(Duration),
}
pub fn start(
    command: Command,
    input: Vec<u8>,
    timeout: Duration,
    heard: impl Fn(Heard) + Send + 'static,
) -> io::Result<Running> {
    launch(command, Some(input), Limit::Total(timeout), move |_, one| heard(one))
}
pub fn open(
    command: Command,
    idle: Duration,
    heard: impl Fn(&Running, Heard) + Send + 'static,
) -> io::Result<Running> {
    launch(command, None, Limit::Idle(idle), heard)
}
fn launch(
    mut command: Command,
    input: Option<Vec<u8>>,
    limit: Limit,
    heard: impl Fn(&Running, Heard) + Send + 'static,
) -> io::Result<Running> {
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let (mut child, family) = family::spawn(&mut command)?;
    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let (once, kept) = match input {
        Some(bytes) => (stdin.map(|stdin| (stdin, bytes)), None),
        None => (None, stdin.map(writer)),
    };
    let shared = Arc::new(Shared {
        child: Mutex::new(Some(child)),
        family,
        stopped: AtomicBool::new(false),
        timed_out: AtomicBool::new(false),
        input: Mutex::new(kept),
        spoken: AtomicBool::new(false),
    });
    if let Some((mut stdin, input)) = once {
        orden_base::lane::aside(move || {
            let _ = stdin.write_all(&input);
        });
    }
    let err = stderr.map(|stderr| {
        let ending = Arc::clone(&shared);
        orden_base::lane::beside(move || {
            tail(orden_base::printed::lapsing(stderr, move || ending.gone()))
        })
    });
    let (done, waiting) = mpsc::channel::<()>();
    let watched = Arc::clone(&shared);
    orden_base::lane::aside(move || watch(&watched, &waiting, limit));
    let running = Running(shared);
    let reading = running.clone();
    orden_base::lane::aside(move || {
        let shared = &reading.0;
        if let Some(stdout) = stdout {
            let ending = Arc::clone(shared);
            let stdout = orden_base::printed::lapsing(stdout, move || ending.gone());
            lines(stdout, &|one| {
                shared.spoken.store(true, Ordering::SeqCst);
                heard(&reading, one);
            });
        }
        shared.input().take();
        let code = family::reaped(&shared.child);
        let _ = done.send(());
        let err = err.map(orden_base::lane::Beside::join).unwrap_or_default();
        let ended = Ended {
            code,
            timed_out: shared.timed_out.load(Ordering::SeqCst),
            stopped: shared.stopped.load(Ordering::SeqCst),
            err,
        };
        heard(&reading, Heard::End(ended));
    });
    Ok(running)
}
fn writer(mut stdin: ChildStdin) -> mpsc::Sender<Vec<u8>> {
    let (sent, lines) = mpsc::channel::<Vec<u8>>();
    orden_base::lane::aside(move || {
        for line in lines {
            if stdin.write_all(&line).and_then(|()| stdin.flush()).is_err() {
                return;
            }
        }
    });
    sent
}
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Said {
    pub out: String,
    #[serde(flatten)]
    pub ended: Ended,
}
impl Said {
    pub fn signed_out() -> Self {
        let ended = Ended { code: Some(1), timed_out: false, stopped: false, err: String::new() };
        Self { out: String::new(), ended }
    }
}
pub fn run_to_end(command: Command, timeout: Duration) -> io::Result<Said> {
    let (sent, heard) = mpsc::channel();
    start(command, Vec::new(), timeout, move |one| {
        let _ = sent.send(one);
    })?;
    let mut out = Vec::new();
    for one in heard {
        match one {
            Heard::Line(line) => out.push(line),
            Heard::End(ended) => return Ok(Said { out: out.join("\n"), ended }),
        }
    }
    Err(io::Error::other("the run ended without saying so"))
}
fn watch(shared: &Shared, waiting: &Receiver<()>, limit: Limit) {
    let (most, idle) = match limit {
        Limit::Total(most) => (most, false),
        Limit::Idle(most) => (most, true),
    };
    let tick = most.min(Duration::from_secs(1));
    let mut waited = Duration::ZERO;
    while waited < most {
        if waiting.recv_timeout(tick) != Err(RecvTimeoutError::Timeout) {
            return;
        }
        let spoken = shared.spoken.swap(false, Ordering::SeqCst);
        waited = if idle && spoken { Duration::ZERO } else { waited + tick };
    }
    shared.timed_out.store(true, Ordering::SeqCst);
    shared.end();
}
fn lines(out: impl Read, heard: &impl Fn(Heard)) {
    let mut reader = BufReader::new(out);
    let mut line = Vec::new();
    loop {
        line.clear();
        match (&mut reader).take(LONGEST_LINE).read_until(b'\n', &mut line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        if !line.ends_with(b"\n") && line.len() as u64 == LONGEST_LINE {
            skip_line(&mut reader);
            continue;
        }
        let text = String::from_utf8_lossy(&line);
        let text = text.trim_end_matches(['\r', '\n']);
        if !text.is_empty() {
            heard(Heard::Line(text.to_owned()));
        }
    }
}
fn skip_line(reader: &mut impl BufRead) {
    loop {
        let Ok(buffer) = reader.fill_buf() else {
            return;
        };
        if buffer.is_empty() {
            return;
        }
        if let Some(at) = buffer.iter().position(|&byte| byte == b'\n') {
            reader.consume(at + 1);
            return;
        }
        let all = buffer.len();
        reader.consume(all);
    }
}
fn tail(mut err: impl Read) -> String {
    let mut kept = Vec::new();
    let mut chunk = [0_u8; 8192];
    while let Ok(read) = err.read(&mut chunk) {
        if read == 0 {
            break;
        }
        kept.extend_from_slice(&chunk[..read]);
        if kept.len() > 2 * ERR_TAIL {
            kept.drain(..kept.len() - ERR_TAIL);
        }
    }
    let from = kept.len().saturating_sub(ERR_TAIL);
    String::from_utf8_lossy(&kept[from..]).into_owned()
}
#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn a_line_to_a_program_that_is_not_reading_yet_does_not_wait_for_it() {
        let folder = tempfile::tempdir().unwrap();
        let gate = folder.path().join("written");
        let mut command = Command::new("sh");
        command.env("GATE", &gate).args([
            "-c",
            "for n in $(seq 400); do [ -e \"$GATE\" ] && break; sleep 0.05; done; \
             [ -e \"$GATE\" ] || echo late; cat",
        ]);
        let (sent, heard) = mpsc::channel();
        let running = open(command, Duration::from_secs(30), move |_, one| {
            let _ = sent.send(one);
        })
        .unwrap();
        let long = "x".repeat(1 << 20);
        running.write_line(&long).unwrap();
        running.write_line("after").unwrap();
        running.close_input();
        orden_base::paths::put(&gate, "").unwrap();
        let lines: Vec<String> = heard
            .iter()
            .take_while(|one| matches!(one, Heard::Line(_)))
            .filter_map(|one| match one {
                Heard::Line(line) => Some(line),
                Heard::End(_) => None,
            })
            .collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].len(), 1 << 20);
        assert_eq!(lines[1], "after");
    }
    #[test]
    fn a_program_that_leaves_something_holding_its_output_ends_when_it_does() {
        let mut command = Command::new("sh");
        command.args(["-c", "sleep 30 & echo said; echo told >&2"]);
        let started = Instant::now();
        let said = run_to_end(command, Duration::from_secs(20)).unwrap();
        assert_eq!(said.out, "said");
        assert_eq!(said.ended.err, "told\n");
        assert_eq!(said.ended.code, Some(0));
        assert!(!said.ended.timed_out);
        assert!(started.elapsed() < Duration::from_secs(5));
    }
}
