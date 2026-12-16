use std::path::Path;
use std::sync::mpsc::channel;
use std::sync::Mutex;

use orden_base::{carry, clock, invariant, labels, lane, one_app, paths, real, sent, Held as _};
use tauri::ipc::InvokeBody;

#[test]
fn a_lane_does_its_work_in_the_order_it_was_handed() {
    let (done, heard) = channel();
    let send = lane::lane(move |one: u8| done.send(one).expect("the test listening"));
    for one in 0..10 {
        send.send(one).expect("the lane");
    }
    assert_eq!(heard.iter().take(10).collect::<Vec<_>>(), (0..10).collect::<Vec<_>>());
}
#[test]
fn work_off_the_runtime_hands_back_what_it_made() {
    let made = tauri::async_runtime::block_on(lane::off_the_runtime(|| 6 * 7));
    assert_eq!(made, 42);
}
#[test]
fn a_folded_path_stays_inside_its_root_and_climbing_out_is_seen() {
    let root = Path::new("/spaces/Work");
    assert!(paths::inside(root, &paths::folded(Path::new("/spaces/Work/a/../b.md"))));
    assert!(!paths::inside(root, &paths::folded(Path::new("/spaces/Work/../Home/b.md"))));
    assert!(paths::is_markdown(Path::new("a/b.md")));
    assert!(!paths::is_markdown(Path::new("a/b.pdf")));
}
#[test]
fn a_rename_never_takes_the_place_of_what_is_there() {
    let dir = tempfile::tempdir().expect("a folder");
    let from = dir.path().join("a.md");
    let to = dir.path().join("b.md");
    std::fs::write(&from, "a").expect("a note");
    std::fs::write(&to, "b").expect("another");
    assert!(carry::rename_new(&from, &to).is_err());
    assert_eq!(std::fs::read_to_string(&to).expect("kept"), "b");
    let free = dir.path().join("c.md");
    carry::rename_new(&from, &free).expect("a free name");
    assert_eq!(std::fs::read_to_string(&free).expect("moved"), "a");
}
#[test]
fn a_whole_write_lands_whole() {
    let dir = tempfile::tempdir().expect("a folder");
    let target = dir.path().join("a.json");
    paths::write_atomically(&target, b"{}").expect("written");
    assert_eq!(paths::at_most(&target, 16).expect("read"), Some(b"{}".to_vec()));
}
#[test]
fn only_the_main_and_numbered_windows_hold_documents() {
    assert!(labels::is_document_window(labels::MAIN));
    assert!(labels::is_document_window("orden-3"));
    assert!(!labels::is_document_window("orden-quick-add"));
}
#[test]
fn bytes_come_raw_or_as_numbers() {
    let raw = InvokeBody::Raw(vec![1, 2]);
    assert_eq!(sent::bytes_sent(&raw).as_deref(), Some(&[1_u8, 2][..]));
    let numbers = InvokeBody::Json(serde_json::json!([3, 255]));
    assert_eq!(sent::bytes_sent(&numbers).as_deref(), Some(&[3_u8, 255][..]));
    assert!(sent::bytes_sent(&InvokeBody::Json(serde_json::json!("x"))).is_none());
}
#[test]
fn a_moment_is_written_the_iso_way() {
    assert_eq!(clock::iso(0), "1970-01-01T00:00:00.000Z");
    assert!(clock::now() > 1_700_000_000_000);
}
static HEARD: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());
fn heard(name: &'static str) {
    HEARD.held().push(name);
}
fn times(name: &str) -> usize {
    HEARD.held().iter().filter(|one| **one == name).count()
}
#[cfg(debug_assertions)]
#[test]
fn in_a_debug_build_a_broken_invariant_fails_loudly_and_its_name_is_reported_once() {
    invariant::reported_by(heard);
    for _ in 0..2 {
        let broke = std::panic::catch_unwind(|| invariant::stands(false, "a debug invariant"));
        let said = broke.expect_err("a panic").downcast::<String>().expect("a message");
        assert!(said.contains("a debug invariant"));
    }
    assert_eq!(times("a debug invariant"), 1);
    assert!(invariant::stands(true, "a kept invariant"));
    assert_eq!(times("a kept invariant"), 0);
}
#[cfg(not(debug_assertions))]
#[test]
fn in_a_release_build_a_broken_invariant_answers_false_and_its_name_is_reported_once() {
    invariant::reported_by(heard);
    assert!(!invariant::stands(false, "a release invariant"));
    assert!(!invariant::stands(false, "a release invariant"));
    assert_eq!(times("a release invariant"), 1);
    assert!(invariant::stands(true, "a kept invariant"));
    assert_eq!(times("a kept invariant"), 0);
}
#[test]
fn a_file_is_held_by_the_space_it_really_lies_in_however_its_path_is_written() {
    let dir = tempfile::tempdir().expect("a folder");
    let here = real::plain(&std::fs::canonicalize(dir.path()).expect("the folder"));
    let spaces = here.join("Spaces");
    for folder in ["Work", "Home"] {
        std::fs::create_dir_all(spaces.join(folder)).expect("a space");
    }
    std::fs::write(spaces.join("Home").join("secret.md"), "theirs").expect("a note");
    std::fs::write(spaces.join("Work").join("own.md"), "mine").expect("a note");
    let roots = [spaces.join("Work"), spaces.join("Home")];
    let held =
        |written: &Path| real::held_at(written, &spaces, &roots).map(|one| (one.root, one.path));
    let home = Some((Some(spaces.join("Home")), spaces.join("Home").join("secret.md")));
    #[cfg(windows)]
    {
        let spelled = spaces.display().to_string();
        let forms = [
            format!(r"{spelled}\Home.\secret.md"),
            dir.path().join("Spaces").join("Home").join("secret.md").display().to_string(),
            format!(r"\\?\{spelled}\Home\secret.md"),
            format!(r"{spelled}/Home/secret.md"),
            format!(r"{}\HOME\SECRET.MD", spelled.to_uppercase()),
        ];
        let found: Vec<_> =
            forms.iter().map(|written| (written, held(Path::new(written)))).collect();
        let wanted: Vec<_> = forms.iter().map(|written| (written, home.clone())).collect();
        assert_eq!(found, wanted);
        assert_eq!(held(&spaces.join("Home ").join("secret.md")), None);
    }
    assert_eq!(held(&spaces.join("Work").join("..").join("Home").join("secret.md")), home);
    assert_eq!(
        held(&spaces.join("Work").join("own.md")),
        Some((Some(spaces.join("Work")), spaces.join("Work").join("own.md")))
    );
    assert_eq!(held(&spaces.join("Work").join("gone.md")), None);
    std::fs::write(here.join("loose.md"), "nobody's").expect("a file outside");
    assert_eq!(held(&here.join("loose.md")), Some((None, here.join("loose.md"))));
    let kept = spaces.join(".orden").join("Notes");
    std::fs::create_dir_all(&kept).expect("a space Orden keeps");
    std::fs::write(kept.join(".index.0.json"), "{}").expect("its index");
    assert_eq!(held(&kept.join(".index.0.json")), None);
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(
            spaces.join("Home").join("secret.md"),
            spaces.join("Work").join("x.md"),
        )
        .expect("a note that is a link");
        assert_eq!(held(&spaces.join("Work").join("x.md")), home);
        assert_eq!(
            real::held_at(&spaces.join("Work").join("x.md"), &spaces, &roots)
                .and_then(|one| one.written),
            Some(spaces.join("Work"))
        );
        let vault = here.join("vault");
        std::fs::create_dir(&vault).expect("a folder outside");
        std::fs::write(vault.join("plan.md"), "linked").expect("a note");
        std::os::unix::fs::symlink(&vault, spaces.join("Vault")).expect("a linked space");
        std::os::unix::fs::symlink(&spaces, here.join("Shortcut"))
            .expect("the spaces under a link");
        std::fs::write(here.join("out.md"), "outside").expect("a file outside");
        std::os::unix::fs::symlink(here.join("out.md"), spaces.join("Work").join("out.md"))
            .expect("a link out of the spaces");
        assert_eq!(
            real::held_at(&spaces.join("Work").join("out.md"), &spaces, &roots)
                .map(|one| (one.root, one.written)),
            Some((None, Some(spaces.join("Work"))))
        );
        let linked = [spaces.join("Vault"), here.join("Shortcut").join("Work")];
        assert_eq!(
            real::held_at(&spaces.join("Vault").join("plan.md"), &spaces, &linked)
                .map(|one| one.root),
            Some(Some(spaces.join("Vault")))
        );
        assert_eq!(
            real::held_at(&spaces.join("Work").join("own.md"), &spaces, &linked)
                .map(|one| one.root),
            Some(Some(here.join("Shortcut").join("Work")))
        );
    }
}
#[cfg(unix)]
#[test]
fn of_two_spaces_that_hold_one_file_the_one_written_wins_then_the_first_by_name() {
    let dir = tempfile::tempdir().expect("a folder");
    let here = real::plain(&std::fs::canonicalize(dir.path()).expect("the folder"));
    let spaces = here.join("Spaces");
    std::fs::create_dir_all(spaces.join("Home")).expect("a space");
    std::fs::create_dir(spaces.join("Home").join("sub")).expect("a folder of Home");
    std::fs::write(spaces.join("Home").join("sub").join("deep.md"), "both").expect("a note");
    std::os::unix::fs::symlink(spaces.join("Home").join("sub"), spaces.join("Inner"))
        .expect("a space that is a link into another");
    std::fs::create_dir(here.join("Twin")).expect("a folder two spaces are");
    std::fs::write(here.join("Twin").join("t.md"), "twice").expect("a note in it");
    for name in ["Zed", "Ann"] {
        std::os::unix::fs::symlink(here.join("Twin"), spaces.join(name)).expect("a twin space");
    }
    for twins in
        [[spaces.join("Zed"), spaces.join("Ann")], [spaces.join("Ann"), spaces.join("Zed")]]
    {
        assert_eq!(
            real::held_at(&here.join("Twin").join("t.md"), &spaces, &twins)
                .map(|one| (one.root, one.path)),
            Some((Some(spaces.join("Ann")), spaces.join("Ann").join("t.md")))
        );
    }
    let both = [spaces.join("Home"), spaces.join("Inner")];
    let owner = |written: &Path| real::held_at(written, &spaces, &both).and_then(|one| one.root);
    assert_eq!(owner(&spaces.join("Home").join("sub").join("deep.md")), Some(spaces.join("Home")));
    assert_eq!(owner(&spaces.join("Inner").join("deep.md")), Some(spaces.join("Inner")));
}
const HOLDING: &str = "ORDEN_TEST_HOLDING";
const WAITING: &str = "ORDEN_TEST_WAITING";
const JOURNAL: &str = "ORDEN_TEST_JOURNAL";
const NAMED: &str = "ORDEN_TEST_NAMED";
struct Room {
    test: &'static str,
    _dir: tempfile::TempDir,
    data: std::path::PathBuf,
    journal: std::path::PathBuf,
    tell: std::sync::mpsc::Sender<(String, String)>,
    heard: std::sync::mpsc::Receiver<(String, String)>,
    kept: std::cell::RefCell<Vec<(String, String)>>,
}
struct Orden {
    child: std::process::Child,
}
impl Room {
    fn new(test: &'static str) -> Self {
        let dir = tempfile::tempdir().expect("a folder");
        let data = dir.path().join("so.orden.Orden");
        let journal = dir.path().join("journal");
        let (tell, heard) = channel();
        Self { test, _dir: dir, data, journal, tell, heard, kept: std::cell::RefCell::default() }
    }
    fn start(&self, name: &str, waiting: bool) -> Orden {
        self.start_on(name, &self.data.clone(), waiting)
    }
    fn start_on(&self, name: &str, data: &Path, waiting: bool) -> Orden {
        use std::io::BufRead as _;
        let mut command =
            std::process::Command::new(std::env::current_exe().expect("the test binary"));
        command
            .args(["--exact", self.test, "--nocapture", "--test-threads=1", "-q"])
            .env(HOLDING, data)
            .env(JOURNAL, &self.journal)
            .env(NAMED, name)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped());
        if waiting {
            command.env(WAITING, "1");
        }
        let mut child = command.spawn().expect("a process");
        let out = child.stdout.take().expect("its output");
        let (tell, name) = (self.tell.clone(), name.to_owned());
        std::thread::spawn(move || {
            for line in std::io::BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(word) = line.strip_prefix("orden-test ") {
                    if tell.send((name.clone(), word.to_owned())).is_err() {
                        return;
                    }
                }
            }
        });
        Orden { child }
    }
    fn next(&self, wanted: impl Fn(&(String, String)) -> bool) -> (String, String) {
        let kept = self.kept.borrow().iter().position(&wanted);
        if let Some(at) = kept {
            return self.kept.borrow_mut().remove(at);
        }
        loop {
            let one = self
                .heard
                .recv_timeout(std::time::Duration::from_secs(120))
                .expect("a word from a process before it ended");
            if wanted(&one) {
                return one;
            }
            self.kept.borrow_mut().push(one);
        }
    }
    fn said(&self, name: &str) -> String {
        self.next(|(who, _)| who == name).1
    }
    fn first_to_say(&self, word: &str) -> String {
        self.next(|(_, what)| what == word).0
    }
    fn journal(&self) -> Vec<String> {
        std::fs::read_to_string(&self.journal)
            .expect("the journal")
            .lines()
            .map(str::to_owned)
            .collect()
    }
    fn noted(&self, line: &str) {
        use std::io::Write as _;
        std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.journal)
            .and_then(|mut file| file.write_all(format!("{line}\n").as_bytes()))
            .expect("noted");
    }
    fn before(&self, earlier: &str, later: &str) -> bool {
        let journal = self.journal();
        let at = |line: &str| journal.iter().position(|one| one == line);
        matches!((at(earlier), at(later)), (Some(one), Some(two)) if one < two)
    }
}
impl Orden {
    fn tell(&mut self, word: &str) {
        use std::io::Write as _;
        let input = self.child.stdin.as_mut().expect("its input");
        writeln!(input, "{word}").and_then(|()| input.flush()).expect("told");
    }
    fn kill(mut self) {
        self.child.kill().expect("the process killed");
        self.child.wait().expect("the process gone");
    }
    fn gone(mut self) {
        drop(self.child.stdin.take());
        self.child.wait().expect("the process gone");
    }
}
fn note(word: &str) {
    use std::io::Write as _;
    let name = std::env::var(NAMED).expect("a name");
    let journal = std::env::var_os(JOURNAL).expect("a journal");
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(journal)
        .and_then(|mut file| file.write_all(format!("{name} {word}\n").as_bytes()))
        .expect("noted");
    let mut out = std::io::stdout();
    writeln!(out, "orden-test {word}").and_then(|()| out.flush()).expect("said");
}
fn as_a_process() -> bool {
    use std::io::BufRead as _;
    let Some(data) = std::env::var_os(HOLDING) else {
        return false;
    };
    note("asking");
    match one_app::claim(Some(Path::new(&data)), std::env::var_os(WAITING).is_some()) {
        one_app::Claim::Ours(folder) => {
            note(if folder.unheld().is_none() { "holder" } else { "unheld" });
            for line in std::io::stdin().lock().lines().map_while(Result::ok) {
                if line == "ready" {
                    note("readying");
                    folder.ready().expect("ready");
                    note("ready");
                }
                if line == "leaving" {
                    folder.leaving();
                    note("left");
                }
                if line == "back" {
                    folder.back().expect("back");
                    note("back");
                }
            }
        }
        one_app::Claim::Guest => note("guest"),
    }
    true
}
#[test]
fn two_starts_at_once_give_one_holder_and_the_other_is_a_guest_only_once_the_holder_is_ready() {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "two_starts_at_once_give_one_holder_and_the_other_is_a_guest_only_once_the_holder_is_ready",
    );
    let mut starts = [("a", room.start("a", false)), ("b", room.start("b", false))];
    let holder = room.first_to_say("holder");
    let other = if holder == "a" { "b" } else { "a" };
    room.next(|(who, what)| who == other && what == "asking");
    let (_, first) = starts.iter_mut().find(|(name, _)| *name == holder).expect("the holder");
    first.tell("ready");
    assert_eq!(room.first_to_say("guest"), other);
    assert!(room.before(&format!("{holder} readying"), &format!("{other} guest")));
    assert_eq!(room.journal().iter().filter(|line| line.ends_with(" holder")).count(), 1);
    for (name, start) in starts {
        if name == holder {
            start.kill();
        } else {
            start.gone();
        }
    }
}
#[test]
fn a_start_while_the_holder_is_starting_waits_until_it_is_ready_and_is_then_a_guest() {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "a_start_while_the_holder_is_starting_waits_until_it_is_ready_and_is_then_a_guest",
    );
    let mut first = room.start("a", false);
    assert_eq!(room.said("a"), "asking");
    assert_eq!(room.said("a"), "holder");
    let second = room.start("b", false);
    assert_eq!(room.said("b"), "asking");
    first.tell("ready");
    assert_eq!(room.said("a"), "readying");
    assert_eq!(room.said("b"), "guest");
    assert!(room.before("a readying", "b guest"));
    first.kill();
    second.gone();
}
#[test]
fn a_holder_that_ends_before_it_is_ready_leaves_the_folder_to_the_next_start() {
    if as_a_process() {
        return;
    }
    let room =
        Room::new("a_holder_that_ends_before_it_is_ready_leaves_the_folder_to_the_next_start");
    let first = room.start("a", false);
    assert_eq!(room.said("a"), "asking");
    assert_eq!(room.said("a"), "holder");
    let second = room.start("b", false);
    assert_eq!(room.said("b"), "asking");
    first.kill();
    assert_eq!(room.said("b"), "holder");
    second.kill();
    assert!(room.data.join(one_app::FILE).exists());
}
#[test]
fn a_start_beside_a_ready_holder_is_a_guest_and_a_waiting_claim_takes_the_folder_once_the_holder_is_killed(
) {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "a_start_beside_a_ready_holder_is_a_guest_and_a_waiting_claim_takes_the_folder_once_the_holder_is_killed",
    );
    let mut first = room.start("a", false);
    assert_eq!(room.said("a"), "asking");
    assert_eq!(room.said("a"), "holder");
    first.tell("ready");
    assert_eq!(room.said("a"), "readying");
    assert_eq!(room.said("a"), "ready");
    let second = room.start("b", false);
    assert_eq!(room.said("b"), "asking");
    assert_eq!(room.said("b"), "guest");
    let waiting = room.start("c", true);
    assert_eq!(room.said("c"), "asking");
    first.kill();
    assert_eq!(room.said("c"), "holder");
    second.gone();
    waiting.kill();
}
#[test]
fn a_start_while_the_holder_is_leaving_waits_until_it_is_gone_and_then_holds_the_folder() {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "a_start_while_the_holder_is_leaving_waits_until_it_is_gone_and_then_holds_the_folder",
    );
    let mut first = room.start("a", false);
    assert_eq!(room.said("a"), "asking");
    assert_eq!(room.said("a"), "holder");
    first.tell("ready");
    assert_eq!(room.said("a"), "readying");
    assert_eq!(room.said("a"), "ready");
    first.tell("leaving");
    assert_eq!(room.said("a"), "left");
    let second = room.start("b", false);
    assert_eq!(room.said("b"), "asking");
    room.noted("a killed");
    first.kill();
    assert_eq!(room.said("b"), "holder");
    assert!(room.before("a killed", "b holder"));
    second.kill();
}
#[test]
fn a_start_waiting_on_a_leaving_holder_is_its_guest_once_the_holder_stays_and_later_starts_are_not_held_up(
) {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "a_start_waiting_on_a_leaving_holder_is_its_guest_once_the_holder_stays_and_later_starts_are_not_held_up",
    );
    let mut first = room.start("a", false);
    assert_eq!(room.said("a"), "asking");
    assert_eq!(room.said("a"), "holder");
    first.tell("ready");
    assert_eq!(room.said("a"), "readying");
    assert_eq!(room.said("a"), "ready");
    first.tell("leaving");
    assert_eq!(room.said("a"), "left");
    let second = room.start("b", false);
    assert_eq!(room.said("b"), "asking");
    room.noted("a staying");
    first.tell("back");
    assert_eq!(room.said("a"), "back");
    assert_eq!(room.said("b"), "guest");
    assert!(room.before("a staying", "b guest"));
    let third = room.start("c", false);
    assert_eq!(room.said("c"), "asking");
    assert_eq!(room.said("c"), "guest");
    second.gone();
    third.gone();
    first.kill();
}
#[test]
fn another_data_folder_is_held_apart() {
    if as_a_process() {
        return;
    }
    let room = Room::new("another_data_folder_is_held_apart");
    let first = room.start("a", false);
    assert_eq!(room.said("a"), "asking");
    assert_eq!(room.said("a"), "holder");
    let probe =
        room.start_on("b", &room.data.with_file_name("so.orden.Orden.probe.web-tab"), false);
    assert_eq!(room.said("b"), "asking");
    assert_eq!(room.said("b"), "holder");
    first.kill();
    probe.kill();
}
#[test]
fn a_data_folder_that_cannot_be_locked_is_not_held_and_says_why() {
    let dir = tempfile::tempdir().expect("a folder");
    let file = dir.path().join("a file");
    std::fs::write(&file, "").expect("a file where the folder would be");
    let one_app::Claim::Ours(folder) = one_app::claim(Some(&file.join("so.orden.Orden")), false)
    else {
        panic!("a folder that cannot be made was given to another holder");
    };
    assert!(folder
        .unheld()
        .is_some_and(|why| why.starts_with("the data folder could not be locked")));
    let one_app::Claim::Ours(nowhere) = one_app::claim(None, false) else {
        panic!("no folder was given to another holder");
    };
    assert!(nowhere.unheld().is_some_and(|why| why.contains("no folder")));
}
