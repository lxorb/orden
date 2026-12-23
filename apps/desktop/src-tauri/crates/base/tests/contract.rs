use std::collections::BTreeMap;
use std::path::Path;
use std::sync::mpsc::channel;

use orden_base::kept::{Kept, Start, Word};
use orden_base::{carry, clock, labels, lane, one_app, paths, real, sent};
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
    let lies = |path| paths::lies(root, &paths::folded(Path::new(path)));
    assert!(matches!(lies("/spaces/Work/a/../b.md"), paths::Place::In));
    assert!(matches!(lies("/spaces/Work/../Home/b.md"), paths::Place::Out));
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
#[cfg(unix)]
#[test]
fn a_private_folder_is_the_owners_alone_even_when_it_was_open_before() {
    use std::os::unix::fs::PermissionsExt as _;
    let dir = tempfile::tempdir().expect("a folder");
    let open = dir.path().join("history");
    std::fs::create_dir(&open).expect("made before");
    std::fs::set_permissions(&open, std::fs::Permissions::from_mode(0o755)).expect("open");
    for one in [open, dir.path().join("new")] {
        let folder = paths::made_private(one).expect("made");
        let allowed = std::fs::metadata(folder).expect("there").permissions().mode();
        assert_eq!(allowed & 0o777, 0o700);
    }
}
#[test]
fn a_whole_write_lands_whole() {
    let dir = tempfile::tempdir().expect("a folder");
    let target = dir.path().join("a.json");
    paths::write_atomically(&target, b"{}").expect("written");
    assert_eq!(paths::at_most(&target, 16).expect("read"), Some(b"{}".to_vec()));
}
#[test]
fn a_word_is_what_its_file_says_and_a_file_that_cannot_be_read_is_not_one_that_is_missing() {
    static CHOICE: Word = Word::new("choice");
    let dir = tempfile::tempdir().expect("a folder");
    let deeper = dir.path().join("not").join("yet");
    assert_eq!(CHOICE.read(&deeper), Ok(None));
    CHOICE.keep(&deeper, "on").expect("kept");
    assert!(CHOICE.is(&deeper, "on"));
    std::fs::write(CHOICE.at(&deeper), " off\n").expect("by hand");
    assert_eq!(CHOICE.read(&deeper), Ok(Some("off".to_owned())));
    assert!(!CHOICE.is(&deeper, "on"));
    std::fs::write(CHOICE.at(&deeper), b"\xff").expect("no words");
    assert!(CHOICE.read(&deeper).is_err());
}
fn begun(start: Start, _: &Path) -> BTreeMap<String, u8> {
    match start {
        Start::Missing => BTreeMap::new(),
        Start::Broken(aside) => {
            BTreeMap::from([(aside.file_name().expect("a name").to_string_lossy().into(), 1)])
        }
    }
}
static COUNTS: Kept<BTreeMap<String, u8>> = Kept::new("counts.json", begun);
fn counted(dir: &Path, name: &str) -> Result<(), String> {
    COUNTS.update(dir, |counts| {
        *counts.entry(name.to_owned()).or_default() += 1;
        Ok(())
    })
}
fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .expect("the folder")
        .map(|one| one.expect("an entry").file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}
#[test]
fn a_kept_file_is_missing_until_a_change_is_kept_and_a_refused_change_is_not() {
    let dir = tempfile::tempdir().expect("a folder");
    let dir = dir.path().join("made");
    assert_eq!(COUNTS.read(&dir), Ok(BTreeMap::new()));
    assert!(!dir.exists());
    counted(&dir, "a").expect("kept");
    let refused: Result<(), String> = COUNTS.update(&dir, |counts| {
        counts.clear();
        Err("no".into())
    });
    assert!(refused.is_err());
    counted(&dir, "a").expect("kept");
    assert_eq!(COUNTS.read(&dir), Ok(BTreeMap::from([("a".to_owned(), 2)])));
    assert_eq!(names(&dir), ["counts.json"]);
}
#[test]
fn a_damaged_kept_file_is_copied_beside_it_once_and_begins_as_its_owner_says() {
    let broken: [&[u8]; 5] = [b"not json", &[0xff, 0xfe], b"", b"{\"a\": 3", &[0; 40]];
    for bytes in broken {
        for reads_first in [true, false] {
            let dir = tempfile::tempdir().expect("a folder");
            let dir = dir.path();
            std::fs::write(dir.join("counts.unread.json"), "an earlier one").expect("written");
            std::fs::write(dir.join("counts.json"), bytes).expect("written");
            let mut wanted = BTreeMap::from([("counts.unread 2.json".to_owned(), 1)]);
            if reads_first {
                assert_eq!(COUNTS.read(dir), Ok(wanted.clone()));
            }
            counted(dir, "a").expect("kept");
            wanted.insert("a".to_owned(), 1);
            assert_eq!(COUNTS.read(dir), Ok(wanted));
            assert_eq!(names(dir), ["counts.json", "counts.unread 2.json", "counts.unread.json"]);
            let copy = std::fs::read(dir.join("counts.unread 2.json")).expect("the copy");
            assert_eq!(copy, bytes);
            #[cfg(unix)]
            for name in ["counts.json", "counts.unread 2.json"] {
                use std::os::unix::fs::PermissionsExt as _;
                let mode = std::fs::metadata(dir.join(name)).expect("there").permissions().mode();
                assert_eq!(mode & 0o777, 0o600, "{name}");
            }
            std::fs::write(dir.join("other.json"), "{}").expect("written");
            COUNTS.forget_copies(dir).expect("forgotten");
            assert_eq!(names(dir), ["counts.json", "other.json"]);
        }
    }
}
#[test]
fn a_kept_file_of_an_unknown_form_or_out_of_reach_is_refused_and_left_as_it_is() {
    let dir = tempfile::tempdir().expect("a folder");
    let dir = dir.path();
    let path = dir.join("counts.json");
    let later = r#"{"a": "s3cret-value"}"#;
    std::fs::write(&path, later).expect("written");
    let why = COUNTS.read(dir).expect_err("refused");
    assert!(!why.contains("s3cret"), "{why}");
    assert_eq!(counted(dir, "a"), Err(why));
    assert_eq!(std::fs::read_to_string(&path).expect("there"), later);
    std::fs::remove_file(&path).expect("gone");
    std::fs::create_dir(&path).expect("a folder in its place");
    assert!(COUNTS.read(dir).is_err() && counted(dir, "a").is_err());
    assert_eq!(names(dir), ["counts.json"]);
}
#[cfg(unix)]
#[test]
fn a_damaged_kept_file_that_cannot_be_copied_is_refused_and_left_as_it_is() {
    use std::os::unix::fs::PermissionsExt as _;
    let dir = tempfile::tempdir().expect("a folder");
    let dir = dir.path();
    std::fs::write(dir.join("counts.json"), "not json").expect("written");
    let mode = |mode| {
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(mode)).expect("mode");
    };
    mode(0o500);
    let read = COUNTS.read(dir);
    mode(0o700);
    assert!(read.is_err());
    assert_eq!(names(dir), ["counts.json"]);
    assert_eq!(std::fs::read(dir.join("counts.json")).expect("there"), b"not json");
}
#[derive(serde::Deserialize)]
struct Unwritten;
impl serde::Serialize for Unwritten {
    fn serialize<S: serde::Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
        Err(serde::ser::Error::custom("not written"))
    }
}
#[test]
fn a_copy_goes_after_a_failed_beginning_only_while_the_damaged_file_is_as_it_was() {
    static WHOLE: Kept<Unwritten> = Kept::new("one.json", |_, _| Unwritten);
    static HALF: Kept<Unwritten> = Kept::new("one.json", |_, dir| {
        std::fs::write(dir.join("one.json"), "half").expect("written over in place");
        Unwritten
    });
    for (kept, left) in [(&WHOLE, &["one.json"][..]), (&HALF, &["one.json", "one.unread.json"])] {
        let dir = tempfile::tempdir().expect("a folder");
        std::fs::write(dir.path().join("one.json"), "not json").expect("written");
        assert!(kept.read(dir.path()).is_err());
        assert_eq!(names(dir.path()), left);
        let last = dir.path().join(left[left.len() - 1]);
        assert_eq!(std::fs::read(last).expect("the damaged words"), b"not json");
    }
}
#[test]
fn a_change_that_could_not_be_read_again_is_refused_and_not_written() {
    #[derive(Default, serde::Serialize, serde::Deserialize)]
    struct Even(#[serde(deserialize_with = "even")] u8);
    fn even<'de, D: serde::Deserializer<'de>>(said: D) -> Result<u8, D::Error> {
        let said: u8 = serde::Deserialize::deserialize(said)?;
        if said.is_multiple_of(2) {
            Ok(said)
        } else {
            Err(serde::de::Error::custom("odd"))
        }
    }
    static EVEN: Kept<Even> = Kept::new("even.json", |_, _| Even::default());
    let dir = tempfile::tempdir().expect("a folder");
    let set = |to| {
        EVEN.update(dir.path(), |kept| {
            kept.0 = to;
            Ok(())
        })
    };
    set(2).expect("kept");
    assert!(set(3).is_err());
    assert_eq!(EVEN.read(dir.path()).map(|kept| kept.0), Ok(2));
}
#[test]
fn changes_made_at_once_are_all_kept() {
    let dir = tempfile::tempdir().expect("a folder");
    std::thread::scope(|scope| {
        for _ in 0..8 {
            scope.spawn(|| (0..5).for_each(|_| counted(dir.path(), "a").expect("kept")));
        }
    });
    assert_eq!(COUNTS.read(dir.path()), Ok(BTreeMap::from([("a".to_owned(), 40)])));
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
#[test]
fn a_real_path_is_inside_a_root_as_the_file_system_names_it_and_a_sibling_never_is() {
    let dir = tempfile::tempdir().expect("a folder");
    let root = dir.path().join("Root");
    for folder in ["Root", "Root-other"] {
        std::fs::create_dir(dir.path().join(folder)).expect("a folder");
        std::fs::write(dir.path().join(folder).join("a.md"), "a").expect("a note");
    }
    let real = real::real_spelling(&root.join("a.md"));
    assert_eq!(real::real_inside(&root, &root.join("a.md")), real);
    assert_eq!(real::real_inside(&root, &dir.path().join("Root-other").join("a.md")), None);
    let respelled = dir.path().join("ROOT").join("A.MD");
    if respelled.exists() {
        assert_eq!(real::real_inside(&root, &respelled), real);
        assert_eq!(real::real_inside(&dir.path().join("rOOT"), &root.join("a.md")), real);
        assert_eq!(paths::below(&root, &respelled), Some(Path::new("A.MD")));
    }
}
#[cfg(windows)]
#[test]
fn a_path_is_said_without_the_mark_of_a_verbatim_one() {
    assert_eq!(real::plain(Path::new(r"\\?\C:\Users\a.md")), Path::new(r"C:\Users\a.md"));
    assert_eq!(real::plain(Path::new(r"\\?\UNC\host\share\a.md")), Path::new(r"\\host\share\a.md"));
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
const ASKING: &str = "ORDEN_TEST_ASKING";
const RELAUNCHED: &str = "ORDEN_TEST_RELAUNCHED";
const ENDING: &str = "ORDEN_TEST_ENDING";
const JOURNAL: &str = "ORDEN_TEST_JOURNAL";
const NAMED: &str = "ORDEN_TEST_NAMED";
struct Room {
    test: &'static str,
    ending: u64,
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
        Self {
            test,
            ending: 120,
            _dir: dir,
            data,
            journal,
            tell,
            heard,
            kept: std::cell::RefCell::default(),
        }
    }
    fn ready(&self, name: &str) -> Orden {
        let mut one = self.start(name, false);
        assert_eq!(self.said(name), "asking");
        assert_eq!(self.said(name), "holder");
        one.tell("ready");
        assert_eq!(self.said(name), "readying");
        assert_eq!(self.said(name), "ready");
        one
    }
    fn start(&self, name: &str, asking: bool) -> Orden {
        self.start_on(name, &self.data.clone(), asking)
    }
    fn relaunch(&self, name: &str) -> Orden {
        self.spawned(name, &self.data.clone(), &[(ASKING, "1"), (RELAUNCHED, "1")])
    }
    fn start_on(&self, name: &str, data: &Path, asking: bool) -> Orden {
        let more: &[(&str, &str)] = if asking { &[(ASKING, "1")] } else { &[] };
        self.spawned(name, data, more)
    }
    fn spawned(&self, name: &str, data: &Path, more: &[(&str, &str)]) -> Orden {
        use std::io::BufRead as _;
        let mut command =
            std::process::Command::new(std::env::current_exe().expect("the test binary"));
        command
            .args(["--exact", self.test, "--nocapture", "--test-threads=1", "-q"])
            .env(HOLDING, data)
            .env(JOURNAL, &self.journal)
            .env(NAMED, name)
            .env(ENDING, self.ending.to_string())
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .envs(more.iter().copied());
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
    let mut lines = std::io::stdin().lock().lines().map_while(Result::ok);
    let ending = std::env::var(ENDING).ok().and_then(|secs| secs.parse().ok()).unwrap_or(120);
    let asking = std::env::var_os(ASKING).is_some();
    let ask = || {
        if !asking {
            return one_app::Answer::Unasked;
        }
        note("handing");
        match lines.next().as_deref() {
            Some("taken") => one_app::Answer::Taken,
            Some("unheard") => one_app::Answer::Unheard,
            _ => one_app::Answer::Unasked,
        }
    };
    let turn = if std::env::var_os(RELAUNCHED).is_some() {
        one_app::Turn::Relaunch
    } else {
        one_app::Turn::Start
    };
    let within = std::time::Duration::from_secs(ending);
    note("asking");
    match one_app::claim(Some(Path::new(&data)), turn, within, ask) {
        one_app::Claim::Ours(folder) => {
            note(if folder.unheld().is_none() { "holder" } else { "unheld" });
            for line in lines {
                if line == "ready" {
                    note("readying");
                    folder.ready().expect("ready");
                    note("ready");
                }
                if line == "leaving" {
                    folder.leaving();
                    note("left");
                }
            }
        }
        one_app::Claim::HandedOver => note("handed"),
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
fn a_start_beside_a_ready_holder_that_cannot_be_asked_is_a_guest() {
    if as_a_process() {
        return;
    }
    let room = Room::new("a_start_beside_a_ready_holder_that_cannot_be_asked_is_a_guest");
    let first = room.ready("a");
    let second = room.start("b", false);
    assert_eq!(room.said("b"), "asking");
    assert_eq!(room.said("b"), "guest");
    second.gone();
    first.kill();
}
#[test]
fn a_start_beside_a_killed_holder_no_one_answers_for_holds_the_folder() {
    if as_a_process() {
        return;
    }
    let room = Room::new("a_start_beside_a_killed_holder_no_one_answers_for_holds_the_folder");
    let first = room.ready("a");
    let mut second = room.start("b", true);
    assert_eq!(room.said("b"), "asking");
    assert_eq!(room.said("b"), "handing");
    first.kill();
    second.tell("unheard");
    assert_eq!(room.said("b"), "holder");
    second.kill();
}
#[test]
fn two_starts_waiting_on_a_killed_holder_give_one_holder_and_the_other_hands_over_to_it() {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "two_starts_waiting_on_a_killed_holder_give_one_holder_and_the_other_hands_over_to_it",
    );
    let first = room.ready("a");
    let mut starts = [("b", room.start("b", true)), ("c", room.start("c", true))];
    let asked = room.first_to_say("handing");
    let other = if asked == "b" { "c" } else { "b" };
    first.kill();
    let at = |name: &str| starts.iter().position(|(one, _)| *one == name).expect("a start");
    let (one, two) = (at(&asked), at(other));
    starts[one].1.tell("unheard");
    room.next(|(who, what)| *who == asked && what == "holder");
    starts[one].1.tell("ready");
    room.next(|(who, what)| *who == asked && what == "ready");
    room.next(|(who, what)| who == other && what == "handing");
    starts[two].1.tell("taken");
    room.next(|(who, what)| who == other && what == "handed");
    assert_eq!(room.journal().iter().filter(|line| line.ends_with(" holder")).count(), 2);
    let [(_, b), (_, c)] = starts;
    let (holder, handed) = if asked == "b" { (b, c) } else { (c, b) };
    handed.gone();
    holder.kill();
}
#[test]
fn a_relaunch_beside_a_ready_holder_never_asks_it_and_holds_the_folder_once_it_has_ended() {
    if as_a_process() {
        return;
    }
    let room = Room::new(
        "a_relaunch_beside_a_ready_holder_never_asks_it_and_holds_the_folder_once_it_has_ended",
    );
    let first = room.ready("a");
    let relaunch = room.relaunch("r");
    assert_eq!(room.said("r"), "asking");
    room.noted("a killed");
    first.kill();
    assert_eq!(room.said("r"), "holder");
    assert!(room.before("a killed", "r holder"));
    relaunch.kill();
}
#[test]
fn a_relaunch_beside_a_holder_that_stays_hands_over_once_the_ending_is_over() {
    if as_a_process() {
        return;
    }
    let mut room =
        Room::new("a_relaunch_beside_a_holder_that_stays_hands_over_once_the_ending_is_over");
    room.ending = 2;
    let first = room.ready("a");
    let mut relaunch = room.relaunch("r");
    assert_eq!(room.said("r"), "asking");
    assert_eq!(room.said("r"), "handing");
    relaunch.tell("taken");
    assert_eq!(room.said("r"), "handed");
    relaunch.gone();
    first.kill();
}
#[test]
fn a_start_beside_a_live_holder_no_one_answers_for_leaves_as_a_guest_once_the_ending_is_over() {
    if as_a_process() {
        return;
    }
    let mut room = Room::new(
        "a_start_beside_a_live_holder_no_one_answers_for_leaves_as_a_guest_once_the_ending_is_over",
    );
    room.ending = 2;
    let first = room.ready("a");
    let mut second = room.start("b", true);
    assert_eq!(room.said("b"), "asking");
    assert_eq!(room.said("b"), "handing");
    second.tell("unheard");
    assert_eq!(room.said("b"), "guest");
    second.gone();
    first.kill();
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
fn a_start_right_after_a_ready_holder_is_killed_holds_the_folder() {
    if as_a_process() {
        return;
    }
    let room = Room::new("a_start_right_after_a_ready_holder_is_killed_holds_the_folder");
    for round in 0..10 {
        let name = format!("a{round}");
        let mut holder = room.start(&name, false);
        assert_eq!(room.said(&name), "asking");
        assert_eq!(room.said(&name), "holder", "start {round} came right after a killed holder");
        holder.tell("ready");
        assert_eq!(room.said(&name), "readying");
        assert_eq!(room.said(&name), "ready");
        holder.kill();
    }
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
    let unasked = || one_app::Answer::Unasked;
    let data = file.join("so.orden.Orden");
    let claim =
        |data| one_app::claim(data, one_app::Turn::Start, std::time::Duration::ZERO, unasked);
    let one_app::Claim::Ours(folder) = claim(Some(&data)) else {
        panic!("a folder that cannot be made was given to another holder");
    };
    assert!(folder
        .unheld()
        .is_some_and(|why| why.starts_with("the data folder could not be locked")));
    let one_app::Claim::Ours(nowhere) = claim(None) else {
        panic!("no folder was given to another holder");
    };
    assert!(nowhere.unheld().is_some_and(|why| why.contains("no folder")));
}
