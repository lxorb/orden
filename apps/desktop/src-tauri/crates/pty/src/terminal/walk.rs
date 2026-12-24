use super::hold;
use super::session::tests::soon_in as soon;
use super::session::{end, held, listed, Fresh, Listed, Out, Place, Session};
use super::shells::Launch;
use orden_base::Held as _;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

struct Random(u64);
impl Random {
    fn next(&mut self, below: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        usize::try_from(self.0 >> 16).unwrap_or(0) % below
    }
}
#[derive(Default)]
struct View {
    shown: Vec<u8>,
    writer: bool,
    exit: Option<i64>,
    unseen: usize,
    asleep: bool,
}
struct Window {
    session: Arc<Session>,
    view: Arc<Mutex<View>>,
    size: (u16, u16),
}
impl Window {
    fn wake(&self) {
        let unseen = {
            let mut view = self.view.held();
            view.asleep = false;
            std::mem::take(&mut view.unseen)
        };
        self.session.seen(unseen);
    }
}
struct Shell {
    pid: u32,
    typed: Vec<u8>,
    exits: Option<i64>,
}
struct World {
    far: bool,
    place: Place,
    logs: tempfile::TempDir,
    windows: BTreeMap<(usize, usize), Window>,
    shells: BTreeMap<usize, Shell>,
    typing: BTreeMap<usize, Vec<usize>>,
    random: Random,
    done: Vec<String>,
    word: usize,
}
fn key(at: usize) -> String {
    format!("k{at}")
}
impl World {
    fn new(seed: u64, far: bool) -> Self {
        use std::os::unix::fs::PermissionsExt as _;
        let logs = tempfile::tempdir().expect("a folder");
        let speaker = logs.path().join("speaker.py");
        orden_base::paths::put(&speaker, include_str!("speaker.py")).expect("a program");
        let begins = logs.path().join("begins.sh");
        let line = format!(
            "#!/bin/sh\nname=$(tmux display-message -p '#S')\nexec /usr/bin/python3 {} {} \"${{name#orden-}}\"\n",
            speaker.display(),
            logs.path().display()
        );
        orden_base::paths::put(&begins, line).expect("a shell");
        std::fs::set_permissions(&begins, std::fs::Permissions::from_mode(0o755)).expect("a shell");
        let place = Place { folder: logs.path().join("held"), starter: hold::tests::starter() };
        Self {
            far,
            place,
            logs,
            windows: BTreeMap::new(),
            shells: BTreeMap::new(),
            typing: BTreeMap::new(),
            random: Random(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1),
            done: Vec::new(),
            word: 0,
        }
    }
    fn fail(&self, why: &str) -> ! {
        let from = self.done.len().saturating_sub(60);
        panic!("{why}\n  after {}", self.done[from..].join("\n  "));
    }
    fn log(&self, pid: u32, at: usize, of: &str) -> Vec<u8> {
        std::fs::read(self.logs.path().join(format!("k{at}.{pid}.{of}"))).unwrap_or_default()
    }
    fn running(&self, at: usize) -> Vec<u32> {
        let wanted = format!("speaker.py\0{}\0k{at}\0", self.logs.path().display());
        let all = std::fs::read_dir("/proc").expect("proc").flatten();
        all.filter_map(|one| one.file_name().to_str()?.parse::<u32>().ok())
            .filter(|pid| {
                std::fs::read(format!("/proc/{pid}/cmdline"))
                    .is_ok_and(|line| String::from_utf8_lossy(&line).contains(&wanted))
            })
            .collect()
    }
    fn launch(&self, at: usize) -> Fresh {
        let logs = self.logs.path();
        let text = |path: PathBuf| path.to_string_lossy().into_owned();
        let env = |name: &str, value: String| (name.to_owned(), value);
        let near = vec![text(logs.join("speaker.py")), text(logs.to_owned()), key(at)];
        let (program, args) = if self.far {
            ("/bin/sh", vec!["-c".to_owned(), super::remote::held_command(&key(at))])
        } else {
            ("/usr/bin/python3", near)
        };
        Fresh {
            launch: Launch {
                program: PathBuf::from(program),
                args,
                folder: Some(logs.to_owned()),
                env: vec![
                    env("TERM", "xterm-256color".to_owned()),
                    env("SHELL", text(logs.join("begins.sh"))),
                    env("TMUX_TMPDIR", text(logs.to_owned())),
                    env("TMUX", String::new()),
                ],
            },
            farewell: if self.far { b"\x1b[9001~".to_vec() } else { Vec::new() },
            label: hold::Label::default(),
        }
    }
    fn open(&mut self, window: usize, at: usize) {
        self.heard(at);
        let size = self.size();
        let launch = || Ok(self.launch(at));
        let opened = Session::open(&self.place, &key(at), size.0, size.1, launch);
        let (session, started) = match opened {
            Ok(opened) => opened,
            Err(why) => self.fail(&format!("k{at} did not open: {why}")),
        };
        if self.far && !soon(20, || !self.running(at).is_empty()) {
            self.fail(&format!("k{at} never began"));
        }
        let pid = if self.far { self.running(at)[0] } else { session.shell().expect("a pid") };
        let fresh = session.fresh() && !self.far;
        match self.shells.get(&at) {
            Some(shell) if shell.exits.is_none() && (fresh || shell.pid != pid) => {
                self.fail(&format!("k{at} lost its shell {}: now {pid}", shell.pid))
            }
            Some(shell) if shell.pid == pid => {}
            _ => {
                self.shells.insert(at, Shell { pid, typed: Vec::new(), exits: None });
                if !soon(20, || !self.log(pid, at, "out").is_empty()) {
                    self.fail(&format!("k{at} never began"));
                }
            }
        }
        let session = Arc::new(session);
        let view = Arc::new(Mutex::new(View { writer: true, ..View::default() }));
        let (seeing, acking) = (Arc::clone(&view), Arc::downgrade(&session));
        started.run(
            Box::new(move |out| {
                let mut view = seeing.held();
                match out {
                    Out::Screen(bytes, _, _) => view.shown = bytes,
                    Out::Bytes(bytes) => {
                        view.shown.extend(&bytes);
                        if view.asleep {
                            view.unseen += bytes.len();
                        } else if let Some(session) = acking.upgrade() {
                            drop(view);
                            session.seen(bytes.len());
                        }
                    }
                    Out::Writer(writer) => view.writer = writer,
                    Out::Exit(code) => view.exit = Some(code),
                }
            }),
            |_| {},
        );
        if let Some(old) = self.windows.insert((window, at), Window { session, view, size }) {
            old.session.detach();
        }
        self.typing(window, at);
    }
    fn size(&mut self) -> (u16, u16) {
        let cols = 20 + u16::try_from(self.random.next(180)).unwrap_or(0);
        (cols, 5 + u16::try_from(self.random.next(60)).unwrap_or(0))
    }
    fn writer(&self, at: usize) -> Option<usize> {
        let last = *self.typing.get(&at)?.last()?;
        self.windows[&(last, at)].view.held().writer.then_some(last)
    }
    fn heard(&mut self, at: usize) {
        let size = self.size();
        let last = self.typing.get(&at).and_then(|order| order.last());
        let Some(one) = last.and_then(|last| self.windows.get_mut(&(*last, at))) else {
            return;
        };
        one.size = size;
        one.session.resize(size.0, size.1);
        let sized = |one: &Listed| one.key == key(at) && (one.cols, one.rows) == size;
        if !soon(5, || listed(&self.place).iter().any(sized)) {
            self.fail(&format!("k{at} does not hear its window"));
        }
    }
    fn typing(&mut self, window: usize, at: usize) {
        let order = self.typing.entry(at).or_default();
        order.retain(|one| *one != window);
        if self.windows.contains_key(&(window, at)) {
            order.push(window);
        }
        let Some(&last) = order.last() else {
            return;
        };
        let told = |of: usize, one: &Window| {
            let view = one.view.held();
            view.asleep && view.unseen > 0 || view.exit.is_some() || view.writer == (of == last)
        };
        let mine = || self.windows.iter().filter(|((_, one), _)| *one == at);
        if !soon(5, || mine().all(|((of, _), one)| told(*of, one))) {
            let wrong: Vec<_> =
                mine().filter(|((of, _), one)| !told(*of, one)).map(|((of, _), _)| *of).collect();
            self.fail(&format!("w{last} is typed into k{at}; not so for {wrong:?}"));
        }
    }
    fn typed(&mut self, window: usize, at: usize, bytes: &[u8]) {
        let Some(shell) = self.shells.get_mut(&at).filter(|one| one.exits.is_none()) else {
            return;
        };
        let session = &self.windows[&(window, at)].session;
        if let Err(why) = session.write(bytes) {
            self.fail(&format!("k{at} took no words: {why}"));
        }
        shell.typed.extend(bytes);
    }
    fn settle(&mut self) {
        for window in self.windows.values() {
            window.wake();
        }
        let mut gone = Vec::new();
        for (&at, shell) in &self.shells {
            let pid = shell.pid;
            let mine: Vec<_> = self.windows.iter().filter(|((_, one), _)| *one == at).collect();
            if !soon(20, || self.log(pid, at, "in") == shell.typed) {
                let got = self.log(pid, at, "in");
                self.fail(&format!(
                    "k{at} heard {} bytes of {}, the same up to {}",
                    got.len(),
                    shell.typed.len(),
                    got.iter().zip(&shell.typed).take_while(|(a, b)| a == b).count()
                ));
            }
            let shows = |one: &Window| {
                let shown = one.view.held().shown.clone();
                let said = self.log(pid, at, "out");
                self.far || shown.len() >= said.len().min(3 << 20) && said.ends_with(&shown)
            };
            for ((window, _), one) in &mine {
                if !soon(20, || shows(one)) {
                    let (drawn, said) = (one.view.held().shown.clone(), self.log(pid, at, "out"));
                    let tail = |bytes: &[u8]| {
                        String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(60)..])
                            .into_owned()
                    };
                    self.fail(&format!(
                        "w{window} k{at} shows {} bytes of {} ending {:?}, said {:?}, exit {:?}",
                        drawn.len(),
                        said.len(),
                        tail(&drawn),
                        tail(&said),
                        one.view.held().exit
                    ));
                }
                if !soon(10, || one.view.held().exit == shell.exits) {
                    let exit = one.view.held().exit;
                    self.fail(&format!("w{window} k{at} exit {exit:?} for {:?}", shell.exits));
                }
            }
            if shell.exits.is_some() {
                gone.push(at);
                continue;
            }
            if self.running(at) != [pid] {
                self.fail(&format!("k{at} has shells {:?}, not {pid}", self.running(at)));
            }
            if (!self.far || !mine.is_empty())
                && !listed(&self.place)
                    .iter()
                    .any(|one| one.key == key(at) && (self.far || one.shell == Some(pid)))
            {
                self.fail(&format!("k{at} is not in the list"));
            }
            if mine.is_empty() {
                continue;
            }
            let writers = || mine.iter().filter(|(_, one)| one.view.held().writer).count();
            if !soon(5, || writers() == 1) {
                self.fail(&format!("k{at} has {} writers of {}", writers(), mine.len()));
            }
            let wanted =
                mine.iter().find(|(_, one)| one.view.held().writer).map(|(_, one)| one.size);
            let size = || size_of(pid);
            if !soon(5, || size() == wanted) {
                self.fail(&format!("k{at} is {:?}, its writer {wanted:?}", size()));
            }
        }
        for at in gone {
            self.shells.remove(&at);
            self.windows.retain(|(_, one), _| *one != at);
            self.typing.remove(&at);
            if !soon(20, || self.running(at).is_empty() && !held(&self.place, &key(at))) {
                self.fail(&format!("k{at} is still held after its end"));
            }
        }
    }
    fn note(&mut self, words: std::fmt::Arguments) {
        if let Some(last) = self.done.last_mut() {
            let _ = std::fmt::Write::write_fmt(last, words);
        }
    }
    fn step(&mut self) {
        let (window, at) = (self.random.next(3), self.random.next(2));
        let here = self.windows.contains_key(&(window, at));
        let lives = self.shells.get(&at).is_some_and(|one| one.exits.is_none());
        let kind = self.random.next(20);
        self.done.push(format!("{kind} w{window} k{at}"));
        if !here || !lives {
            if !self.shells.contains_key(&at) || lives {
                self.note(format_args!(" open"));
                self.open(window, at);
            }
            return;
        }
        match kind {
            0..=8 if self.writer(at) == Some(window) => self.say(kind, window, at),
            9..=16 => self.handle(kind, window, at),
            17 | 18 => self.stop(kind, window, at),
            19 => self.settle(),
            _ => {}
        }
    }
    fn say(&mut self, kind: usize, window: usize, at: usize) {
        let line = match kind {
            0..=4 => {
                self.word += 1;
                format!("w{}\n", self.word).into_bytes()
            }
            5 | 6 => {
                let many = [1000, 200_000, 3_000_000, 9_000_000][self.random.next(4)];
                format!("f{many}\n").into_bytes()
            }
            7 => {
                let many = [5_000, 100_000, 400_000][self.random.next(3)];
                let long = (0..many).map(|one| b'a' + u8::try_from(one % 26).unwrap_or(0));
                std::iter::once(b'p').chain(long).chain(*b"\n").collect()
            }
            _ => b"z700\n".to_vec(),
        };
        let start = String::from_utf8_lossy(&line[..line.len().min(12)]).into_owned();
        self.note(format_args!(" type {start:?} of {}", line.len()));
        self.typed(window, at, &line);
    }
    fn handle(&mut self, kind: usize, window: usize, at: usize) {
        match kind {
            9..=11 => {
                let times = 1 + self.random.next(12);
                self.note(format_args!(" resize {times}"));
                for _ in 0..times {
                    let size = self.size();
                    if let Some(one) = self.windows.get_mut(&(window, at)) {
                        one.size = size;
                        one.session.resize(size.0, size.1);
                    }
                }
            }
            12 => {
                self.note(format_args!(" sleep"));
                self.windows[&(window, at)].view.held().asleep = true;
                if let Some(other) = self.writer(at).filter(|one| *one != window) {
                    self.typed(other, at, b"f9000000\n");
                }
            }
            13 => {
                self.note(format_args!(" wake"));
                self.windows[&(window, at)].wake();
            }
            16 => {
                self.note(format_args!(" take"));
                self.heard(at);
                self.windows[&(window, at)].session.take();
                self.typing(window, at);
            }
            _ => {
                self.note(format_args!(" detach"));
                if let Some(one) = self.windows.remove(&(window, at)) {
                    one.session.detach();
                }
                self.typing(window, at);
            }
        }
    }
    fn stop(&mut self, kind: usize, window: usize, at: usize) {
        let writes = self.writer(at) == Some(window);
        if kind == 17 && writes {
            self.note(format_args!(" exit"));
            let others =
                || self.windows.iter().filter(|((of, one), _)| *one == at && *of != window);
            others().for_each(|(_, one)| one.view.held().asleep = true);
            let behind = others().count() > 0 && !self.far;
            let record = hold::record_of(&self.place.folder.join(format!("k{at}.json")));
            let holder = record.expect("a record").holder;
            self.windows[&(window, at)].wake();
            self.typed(window, at, b"f3000000\nx3\n");
            if !soon(20, || !held(&self.place, &key(at))) {
                self.fail(&format!("k{at} did not exit"));
            }
            if behind && soon(1, || !orden_base::stat::running(holder)) {
                self.fail(&format!("the holder of k{at} left before its windows"));
            }
            if let Some(shell) = self.shells.get_mut(&at) {
                shell.exits = Some(if self.far { 0 } else { 3 });
            }
            self.settle();
        } else if kind == 18 && self.far && self.random.next(3) > 0 {
            self.note(format_args!(" cut"));
            self.settle();
            self.cut(at);
        } else if kind == 18 && self.random.next(3) == 0 {
            self.note(format_args!(" end"));
            if writes && self.random.next(2) == 0 {
                self.hang(window, at);
            }
            for one in self.windows.values() {
                one.wake();
            }
            let _ = end(&self.place, &key(at));
            self.shells.remove(&at);
            self.windows.retain(|(_, one), _| *one != at);
            self.typing.remove(&at);
            if !soon(20, || self.running(at).is_empty() && !held(&self.place, &key(at))) {
                self.fail(&format!("k{at} is left: {:?}", self.running(at)));
            }
        }
    }
    fn hang(&mut self, window: usize, at: usize) {
        self.note(format_args!(" hung"));
        self.typed(window, at, b"h\n");
        for _ in 0..2 {
            self.typed(window, at, &b"a".repeat(200_000));
        }
        let size = self.size();
        self.windows[&(window, at)].session.resize(size.0, size.1);
        let pid = self.shells[&at].pid;
        if !soon(5, || size_of(pid) == Some(size)) {
            self.fail(&format!("k{at} hangs and is not resized"));
        }
    }
    fn cut(&mut self, at: usize) {
        let mine: Vec<_> = self.windows.iter().filter(|((_, one), _)| *one == at).collect();
        let Some(link) = mine.first().and_then(|(_, one)| one.session.shell()) else {
            return;
        };
        let words = std::fs::read(format!("/proc/{link}/cmdline")).unwrap_or_default();
        assert!(link > 1 && String::from_utf8_lossy(&words).contains("tmux"), "{link} is no link");
        let killed = orden_base::outside::command("kill").args(["-9", &link.to_string()]).status();
        assert!(killed.is_ok_and(|done| done.success()), "the link was not cut");
        for ((window, _), one) in &mine {
            if !soon(20, || one.view.held().exit.is_some()) {
                self.fail(&format!("w{window} was not told that k{at} lost its link"));
            }
        }
        self.windows.retain(|(_, one), _| *one != at);
        self.typing.remove(&at);
        if !soon(20, || !held(&self.place, &key(at))) {
            self.fail(&format!("k{at} is still held after its link was cut"));
        }
    }
}
fn size_of(pid: u32) -> Option<(u16, u16)> {
    let tty = std::fs::File::open(format!("/proc/{pid}/fd/0")).ok()?;
    let told = orden_base::outside::command("stty").arg("size").stdin(tty).output().ok()?;
    let told = String::from_utf8(told.stdout).ok()?;
    let (rows, cols) = told.trim().split_once(' ')?;
    Some((cols.parse().ok()?, rows.parse().ok()?))
}
fn asked(name: &str) -> Option<u64> {
    std::env::var(name).ok()?.parse().ok()
}
fn walked(far: bool) {
    let steps = asked("WALK_STEPS").unwrap_or(60);
    let one = asked("WALK_SEED");
    let seeds = one.map_or(1..=asked("WALK_MANY").unwrap_or(3), |one| one..=one);
    let mut failed = Vec::new();
    for seed in seeds {
        let run = std::panic::catch_unwind(|| {
            let mut world = World::new(seed, far);
            for _ in 0..steps {
                world.step();
            }
            world.settle();
            for at in 0..2 {
                if far && !world.running(at).is_empty() && !held(&world.place, &key(at)) {
                    world.open(0, at);
                }
                let _ = end(&world.place, &key(at));
                if !soon(20, || world.running(at).is_empty()) {
                    world.fail(&format!("k{at} is left at the end"));
                }
            }
        });
        if let Err(why) = run {
            let why = why.downcast_ref::<String>().cloned().unwrap_or_default();
            println!("SEED {seed}: {why}\n");
            failed.push(seed);
        }
    }
    assert!(failed.is_empty(), "failed: {failed:?}");
}
#[test]
fn whatever_windows_do_a_shell_has_one_typing_hears_every_key_and_shows_all_it_said() {
    walked(false);
}
#[test]
fn a_shell_behind_a_link_outlives_every_cut_and_hears_every_key() {
    walked(true);
}
