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
    orden_base::paths::put(&from, "a").expect("a note");
    orden_base::paths::put(&to, "b").expect("another");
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
    orden_base::paths::put(CHOICE.at(&deeper), " off\n").expect("by hand");
    assert_eq!(CHOICE.read(&deeper), Ok(Some("off".to_owned())));
    assert!(!CHOICE.is(&deeper, "on"));
    orden_base::paths::put(CHOICE.at(&deeper), b"\xff").expect("no words");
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
            orden_base::paths::put(dir.join("counts.unread.json"), "an earlier one")
                .expect("written");
            orden_base::paths::put(dir.join("counts.json"), bytes).expect("written");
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
            orden_base::paths::put(dir.join("other.json"), "{}").expect("written");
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
    orden_base::paths::put(&path, later).expect("written");
    let why = COUNTS.read(dir).expect_err("refused");
    assert!(!why.contains("s3cret"), "{why}");
    assert_eq!(counted(dir, "a"), Err(why));
    assert_eq!(std::fs::read_to_string(&path).expect("there"), later);
    orden_base::kept::delete_own_file(&path).expect("gone");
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
    orden_base::paths::put(dir.join("counts.json"), "not json").expect("written");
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
        orden_base::paths::put(dir.join("one.json"), "half").expect("written over in place");
        Unwritten
    });
    for (kept, left) in [(&WHOLE, &["one.json"][..]), (&HALF, &["one.json", "one.unread.json"])] {
        let dir = tempfile::tempdir().expect("a folder");
        orden_base::paths::put(dir.path().join("one.json"), "not json").expect("written");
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
        orden_base::paths::put(dir.path().join(folder).join("a.md"), "a").expect("a note");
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
    orden_base::paths::put(spaces.join("Home").join("secret.md"), "theirs").expect("a note");
    orden_base::paths::put(spaces.join("Work").join("own.md"), "mine").expect("a note");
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
    orden_base::paths::put(here.join("loose.md"), "nobody's").expect("a file outside");
    assert_eq!(held(&here.join("loose.md")), Some((None, here.join("loose.md"))));
    let kept = spaces.join(".orden").join("Notes");
    std::fs::create_dir_all(&kept).expect("a space Orden keeps");
    orden_base::paths::put(kept.join(".index.0.json"), "{}").expect("its index");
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
        orden_base::paths::put(vault.join("plan.md"), "linked").expect("a note");
        std::os::unix::fs::symlink(&vault, spaces.join("Vault")).expect("a linked space");
        std::os::unix::fs::symlink(&spaces, here.join("Shortcut"))
            .expect("the spaces under a link");
        orden_base::paths::put(here.join("out.md"), "outside").expect("a file outside");
        std::os::unix::fs::symlink(here.join("out.md"), spaces.join("Work").join("out.md"))
            .expect("a link out of the spaces");
        assert_eq!(
            real::held_at(&spaces.join("Work").join("out.md"), &spaces, &roots)
                .map(|one| (one.root, one.written)),
            Some((None, Some(spaces.join("Work"))))
        );
        std::os::unix::fs::symlink(kept.join(".index.0.json"), spaces.join("Work").join("in.md"))
            .expect("a link to what Orden keeps");
        assert_eq!(
            real::held_at(&spaces.join("Work").join("in.md"), &spaces, &roots)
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
    orden_base::paths::put(spaces.join("Home").join("sub").join("deep.md"), "both")
        .expect("a note");
    std::os::unix::fs::symlink(spaces.join("Home").join("sub"), spaces.join("Inner"))
        .expect("a space that is a link into another");
    std::fs::create_dir(here.join("Twin")).expect("a folder two spaces are");
    orden_base::paths::put(here.join("Twin").join("t.md"), "twice").expect("a note in it");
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
const STEPS: usize = 6;
#[derive(Default)]
enum Orden {
    #[default]
    Unstarted,
    Starting(one_app::Starting),
    Up(one_app::DataFolder, Vec<one_app::Heard>),
    Over,
}
struct World {
    data: tempfile::TempDir,
    ordens: [Orden; 3],
    shown: Vec<String>,
}
impl World {
    fn new() -> Self {
        let data = tempfile::tempdir().expect("a folder");
        Self { data, ordens: Default::default(), shown: Vec::new() }
    }
    fn starts(&mut self, who: usize) -> bool {
        let Orden::Unstarted = self.ordens[who] else { return false };
        let own =
            one_app::Start { argv: vec!["orden".into(), who.to_string()], cwd: String::new() };
        let data = Some(self.data.path().to_path_buf());
        self.ordens[who] = Orden::Starting(one_app::Starting::new(data, vec![own]));
        true
    }
    fn looks(&mut self, who: usize) -> bool {
        let Orden::Starting(starting) = &self.ordens[who] else { return false };
        self.ordens[who] = match starting.take() {
            None => return false,
            Some(one_app::Come::Ours(folder)) => {
                assert_eq!(folder.unheld(), None);
                assert!(!self.shown.contains(&who.to_string()), "it came up for what was shown");
                assert!(!self.ordens.iter().any(|one| matches!(one, Orden::Up(..))), "two at once");
                let mut hand = folder.own.clone();
                hand.extend(folder.left());
                Orden::Up(folder, hand)
            }
            Some(one_app::Come::Shown) => {
                assert!(self.shown.contains(&who.to_string()), "it left before its file was shown");
                Orden::Over
            }
            Some(_) => panic!("a start could not be written"),
        };
        true
    }
    fn hears(&mut self, who: usize) -> bool {
        let Orden::Up(folder, hand) = &mut self.ordens[who] else { return false };
        let (before, waited_for) = (hand.len(), folder.waited_for());
        hand.extend(folder.heard());
        assert_eq!(waited_for, hand.len() > before);
        waited_for
    }
    fn shows(&mut self, who: usize) -> bool {
        let Orden::Up(_, hand) = &mut self.ordens[who] else { return false };
        let one = if hand.is_empty() { return false } else { hand.remove(0) };
        self.shown.push(one.start.argv[1].clone());
        one.ticket.expect("a file of its own").done();
        true
    }
    fn ends(&mut self, who: usize, unshown: &mut bool) -> bool {
        match &self.ordens[who] {
            Orden::Up(_, hand) if !hand.is_empty() && std::mem::replace(unshown, true) => {
                return false
            }
            Orden::Up(..) | Orden::Starting(_) => self.ordens[who] = Orden::Over,
            Orden::Unstarted | Orden::Over => return false,
        }
        true
    }
    fn went(steps: &[usize]) -> Option<Self> {
        let (mut world, mut unshown) = (Self::new(), false);
        let all = steps.iter().all(|step| {
            let who = step % 2;
            match step / 2 {
                0 => world.starts(who),
                1 => world.looks(who),
                2 => world.hears(who),
                3 => world.shows(who),
                _ => world.ends(who, &mut unshown),
            }
        });
        all.then_some(world)
    }
    fn settles(mut self) {
        let started: Vec<_> =
            (0..2).filter(|who| !matches!(self.ordens[*who], Orden::Unstarted)).collect();
        self.starts(2);
        while started.iter().chain(&[2]).any(|who| !matches!(self.ordens[*who], Orden::Over)) {
            let mut moved = false;
            for who in 0..3 {
                moved |= self.looks(who) | self.hears(who);
                while self.shows(who) {
                    moved = true;
                }
                if matches!(self.ordens[who], Orden::Up(..)) {
                    moved |= self.ends(who, &mut false);
                }
            }
            assert!(moved, "every one waits for another");
        }
        for who in started {
            assert!(self.shown.contains(&who.to_string()), "what {who} brought was never shown");
        }
    }
}
#[test]
fn however_starts_and_ends_fall_together_every_start_is_shown_and_none_waits_forever() {
    let mut paths = vec![vec![0]];
    while let Some(steps) = paths.pop() {
        let Some(world) = World::went(&steps) else { continue };
        if steps.len() < STEPS {
            paths.extend((0..10).map(|step| [&steps[..], &[step]].concat()));
        }
        if let Err(why) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| world.settles()))
        {
            eprintln!("after {steps:?}");
            std::panic::resume_unwind(why);
        }
    }
}
#[test]
fn a_start_that_cannot_be_handed_over_or_held_says_why() {
    let dir = tempfile::tempdir().expect("a folder");
    let own = || vec![one_app::Start { argv: vec!["orden".into()], cwd: String::new() }];
    let starting = |data: Option<&Path>| one_app::Starting::new(data.map(Path::to_path_buf), own());
    let ours = |come| match come {
        Some(one_app::Come::Ours(folder)) => folder,
        _ => panic!("it did not come up"),
    };
    let data = dir.path().join("so.orden.Orden");
    let holder = ours(starting(Some(&data)).take());
    orden_base::carry::delete(data.join("starts")).expect("the folder gone");
    orden_base::paths::put(data.join("starts"), "").expect("a file in its place");
    assert!(matches!(starting(Some(&data)).take(), Some(one_app::Come::Untold(_))));
    drop(holder);
    let file = dir.path().join("a file");
    orden_base::paths::put(&file, "").expect("a file where the folder would be");
    let unheld = ours(starting(Some(&file.join("so.orden.Orden"))).take());
    assert!(unheld
        .unheld()
        .is_some_and(|why| why.starts_with("the data folder could not be locked")));
    assert!(ours(starting(None).take()).unheld().is_some_and(|why| why.contains("no folder")));
    assert_eq!(unheld.own.len(), 1);
}
#[test]
fn only_an_orden_that_holds_the_folder_and_takes_nothing_is_ended() {
    let dir = tempfile::tempdir().expect("a folder");
    let own = vec![one_app::Start { argv: vec!["orden".into()], cwd: String::new() }];
    let data = Some(dir.path().to_path_buf());
    let come = one_app::Starting::new(data.clone(), own.clone()).take();
    let Some(one_app::Come::Ours(holder)) = come else { panic!("it did not come up") };
    holder.own[0].ticket.as_ref().expect("its file").done();
    let mut hung = std::process::Command::new(if cfg!(windows) { "ping" } else { "sleep" })
        .args(if cfg!(windows) { &["-n", "60", "127.0.0.1"][..] } else { &["60"][..] })
        .stdout(std::process::Stdio::null())
        .spawn()
        .expect("a process to end");
    holder.says(one_app::UP);
    let said = dir.path().join("starts").join("holder");
    let words = std::fs::read_to_string(&said).expect("who holds the folder");
    let named = |pid: u32| words.replacen(&std::process::id().to_string(), &pid.to_string(), 1);
    orden_base::paths::put(&said, named(hung.id())).expect("the hung one named");
    let starting = one_app::Starting::new(data, own);
    assert_eq!(starting.may_end(), Some(hung.id()));
    assert_eq!(starting.wait(starting.unanswered()).err(), Some(()), "nobody took it");
    let elsewhere = named(hung.id()).replacen(' ', " elsewhere", 1);
    orden_base::paths::put(&said, elsewhere).expect("one whose pid says nothing here");
    assert_eq!(starting.may_end(), None);
    orden_base::paths::put(&said, named(hung.id())).expect("the hung one named again");
    let own = holder.heard();
    assert!(!starting.end(hung.id()), "it took what the start brought");
    own.iter().flat_map(|one| &one.ticket).for_each(one_app::Ticket::done);
    let later = vec![one_app::Start { argv: vec!["orden".into()], cwd: String::new() }];
    let starting = one_app::Starting::new(Some(dir.path().to_path_buf()), later);
    drop(holder);
    for _ in 0..3 {
        assert!(!starting.end(hung.id()), "it had ended");
    }
    assert_eq!(hung.try_wait().expect("asked"), None);
    let Some(one_app::Come::Ours(holder)) = starting.take() else { panic!("it did not come up") };
    assert_eq!(holder.own.len(), 1, "what it brought is still there");
    let later = vec![one_app::Start { argv: vec!["orden".into()], cwd: String::new() }];
    let starting = one_app::Starting::new(Some(dir.path().to_path_buf()), later);
    orden_base::paths::put(&said, named(hung.id())).expect("the hung one named");
    assert!(starting.end(hung.id()), "it is ended");
    assert!(!hung.wait().expect("ended").success());
}
