use orden_base::trees::trees_in;
use orden_notes::{aside, notes, trash};
use tauri::async_runtime::{block_on, spawn};

fn fresh(target: &std::path::Path, top: &std::path::Path, bytes: &[u8]) -> Result<String, String> {
    notes::fresh_written(target, top, bytes, notes::Taken::Next)?
        .ok_or_else(|| "refused".to_owned())
}

const SAME_TO_SOME_DISK: [(&str, &str); 6] = [
    ("plan.md", "plan.md"),
    ("Plan.md", "plan.md"),
    ("\u{3b1}\u{3c2}.md", "\u{3b1}\u{3c3}.md"),
    ("\u{131}.md", "I.md"),
    ("e\u{301}.md", "\u{e9}.md"),
    ("plan.md", "plan.md."),
];
#[test]
fn a_new_file_never_replaces_a_file_the_disk_holds_under_the_same_name() {
    for (there, new) in SAME_TO_SOME_DISK {
        let dir = tempfile::tempdir().expect("a folder");
        std::fs::write(dir.path().join(there), "there").expect("a file there first");
        let wanted = dir.path().join(new);
        let made = dir.path().join(fresh(&wanted, &wanted, b"new").expect("made"));
        assert_eq!(std::fs::read(dir.path().join(there)).expect("kept"), b"there", "{new}");
        assert_eq!(std::fs::read(&made).expect("made"), b"new", "{new}");
    }
}
#[test]
fn a_new_folder_never_merges_into_a_folder_the_disk_holds_under_the_same_name() {
    for (there, new) in SAME_TO_SOME_DISK {
        let dir = tempfile::tempdir().expect("a folder");
        std::fs::create_dir(dir.path().join(there)).expect("a folder there first");
        std::fs::write(dir.path().join(there).join("a.md"), "there").expect("a file in it");
        let top = dir.path().join(new);
        let made = dir.path().join(fresh(&top.join("a.md"), &top, b"new").expect("made"));
        let kept = std::fs::read_dir(dir.path().join(there)).expect("kept").count();
        assert_eq!(kept, 1, "{new}");
        assert_eq!(std::fs::read(dir.path().join(there).join("a.md")).expect("kept"), b"there");
        assert_eq!(std::fs::read(&made).expect("made"), b"new", "{new}");
    }
}
#[test]
fn a_new_file_or_folder_answers_where_it_landed_below_the_folder_it_was_asked_into() {
    let dir = tempfile::tempdir().expect("a folder");
    std::fs::write(dir.path().join("plan.md"), "there").expect("a file there first");
    std::fs::create_dir(dir.path().join("Trip")).expect("a folder there first");
    let plan = dir.path().join("plan.md");
    assert_eq!(fresh(&plan, &plan, b"new"), Ok("plan 2.md".to_owned()));
    let trip = dir.path().join("Trip");
    let deep = trip.join("Days").join("a.md");
    assert_eq!(fresh(&deep, &trip, b"new"), Ok("Trip 2/Days/a.md".to_owned()));
    let later = dir.path().join("Trip 2").join("Days").join("a.md");
    assert_eq!(fresh(&later, &later, b"new"), Ok("a 2.md".to_owned()));
}
#[test]
fn a_new_file_asked_for_by_exactly_its_name_is_refused_where_the_disk_holds_that_name() {
    let refused = |wanted: &std::path::Path| {
        notes::fresh_written(wanted, wanted, b"new", notes::Taken::Refuse)
    };
    for (there, new) in SAME_TO_SOME_DISK {
        let dir = tempfile::tempdir().expect("a folder");
        std::fs::write(dir.path().join(there), "there").expect("a file there first");
        let answer = refused(&dir.path().join(new));
        let names = std::fs::read_dir(dir.path()).expect("the folder").count();
        let apart = names == 2 && answer == Ok(Some(new.to_owned()));
        assert!(apart || (answer == Ok(None) && names == 1), "{new}: {answer:?}");
        assert_eq!(std::fs::read(dir.path().join(there)).expect("kept"), b"there", "{new}");
    }
    let dir = tempfile::tempdir().expect("a folder");
    std::fs::write(dir.path().join("Talk.pages.pdf"), "paper").expect("the paper of a notebook");
    assert_eq!(refused(&dir.path().join("Talk.pages")), Ok(None));
    assert_eq!(refused(&dir.path().join("free.md")), Ok(Some("free.md".to_owned())));
}
#[test]
fn the_paper_of_a_notebook_lands_where_nothing_was_read_and_never_over_a_paper_there() {
    let dir = tempfile::tempdir().expect("a folder");
    let (note, paper) = (dir.path().join("Talk.pages"), dir.path().join("Talk.pages.pdf"));
    std::fs::write(&note, "{}").expect("a notebook");
    let new = |bytes: &[u8]| notes::bytes_over(&paper, "", bytes, Some(&NONE), notes::held);
    assert_eq!(new(b"paper"), Ok(notes::Wrote::Landed(None)));
    assert_eq!(new(b"other"), Ok(notes::Wrote::Changed));
    assert_eq!(std::fs::read(&paper).expect("kept"), b"paper");
    std::fs::remove_file(&note).expect("only its paper left");
    assert_eq!(write(&note, "{}", &NONE), Ok(notes::Wrote::Landed(None)));
    assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 2);
}
#[test]
fn a_new_file_that_cannot_be_made_leaves_nothing_behind() {
    let dir = tempfile::tempdir().expect("a folder");
    let wanted = dir.path().join(format!("{}.md", "a".repeat(300)));
    assert!(fresh(&wanted, &wanted, b"new").is_err());
    assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 0);
}
#[test]
fn a_new_file_or_folder_never_takes_a_name_windows_keeps_for_a_device() {
    let dir = tempfile::tempdir().expect("a folder");
    let con = dir.path().join("CON.md");
    assert!(fresh(&con, &con, b"new").is_err());
    let trip = dir.path().join("Trip");
    assert!(fresh(&trip.join("aux").join("a.md"), &trip, b"new").is_err());
    assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 0);
}

#[test]
fn a_note_reads_back_its_words_without_the_byte_order_mark() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "\u{feff}# A\n").expect("a note");
    assert_eq!(notes::words_of(&note).expect("read"), "# A\n");
    let (words, meta) = notes::words_stamped(&note).expect("read");
    assert_eq!(words, "# A\n");
    assert_eq!(meta.len(), 7);
}
#[test]
fn only_a_file_has_a_stamp() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "abc").expect("a note");
    let stamped = |path| notes::stamp_of(path).expect("read").is_some();
    assert!(stamped(&note));
    assert!(!stamped(dir.path()));
    assert!(!stamped(&dir.path().join("gone.md")));
}
#[test]
fn words_that_are_not_text_are_refused() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, [0x80, 0x80]).expect("a note");
    assert!(notes::words_of(&note).is_err());
}
#[test]
fn a_fresh_folder_never_takes_a_name_already_there() {
    let dir = tempfile::tempdir().expect("a folder");
    let wanted = dir.path().join("New folder");
    std::fs::create_dir(&wanted).expect("a folder there first");
    std::fs::write(dir.path().join("New folder 2"), "a file").expect("a file there first");
    #[cfg(unix)]
    std::os::unix::fs::symlink(dir.path().join("gone"), dir.path().join("New folder 3"))
        .expect("a link to nothing");
    let made = notes::fresh_folder_at(&wanted).expect("made");
    assert_eq!(made, dir.path().join(if cfg!(unix) { "New folder 4" } else { "New folder 3" }));
    assert!(made.is_dir());
    assert_eq!(std::fs::read_dir(&wanted).expect("the first").count(), 0);
    assert!(notes::fresh_folder_at(&dir.path().join("gone").join("New folder")).is_err());
}
fn token(note: &std::path::Path) -> String {
    match notes::looked(note) {
        notes::Look::Text { token: Some(token), .. }
        | notes::Look::Unread { token: Some(token) } => token,
        other => panic!("{} has no token: {other:?}", note.display()),
    }
}
#[test]
fn a_look_answers_the_words_with_a_token_and_a_missing_file_as_gone() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "\u{feff}# A\n").expect("a note");
    let notes::Look::Text { text, token } = notes::looked(&note) else {
        panic!("words");
    };
    assert_eq!(text, "# A\n");
    assert!(token.is_some());
    assert_eq!(notes::looked(&note), notes::Look::Text { text, token });
    assert_eq!(notes::looked(&dir.path().join("b.md")), notes::Look::Gone);
}
#[test]
fn the_same_words_in_another_file_have_another_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let (one, two) = (dir.path().join("a.md"), dir.path().join("b.md"));
    std::fs::write(&one, "words").expect("a note");
    std::fs::write(&two, "words").expect("another note");
    assert_ne!(token(&one), token(&two));
}
#[test]
fn a_token_changes_with_every_byte_and_comes_back_with_the_same_bytes_in_the_same_file() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "words").expect("a note");
    let first = token(&note);
    std::fs::write(&note, "wordz").expect("one byte changed in place");
    assert_ne!(token(&note), first);
    std::fs::write(&note, "words").expect("changed back in place");
    assert_eq!(token(&note), first);
}
#[test]
fn a_token_ends_in_the_hash_of_the_bytes_on_disk() {
    let dir = tempfile::tempdir().expect("a folder");
    let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    let marked = "1c28dc3f1f804a1ad9c9b4b4cf5e2658d16ad4ed08e3020d04a8d2865018947c";
    for (name, bytes, hash) in
        [("a.md", b"abc".as_slice(), abc), ("b.md", b"\xef\xbb\xbfabc", marked)]
    {
        let file = dir.path().join(name);
        std::fs::write(&file, bytes).expect("a file");
        let whole = token(&file);
        assert_eq!(whole.split_once('.').map(|(_, contents)| contents), Some(hash));
    }
}
#[test]
fn a_renamed_file_keeps_its_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let (before, after) = (dir.path().join("a.md"), dir.path().join("b.md"));
    std::fs::write(&before, "words").expect("a note");
    let first = token(&before);
    std::fs::rename(&before, &after).expect("renamed");
    assert_eq!(token(&after), first);
}
#[test]
fn a_file_that_does_not_read_as_words_is_unread_with_a_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let (bytes, large) = (dir.path().join("a.md"), dir.path().join("b.md"));
    std::fs::write(&bytes, [0x80, 0x80]).expect("not words");
    let most = usize::try_from(notes::MOST_NOTE_BYTES).expect("a size");
    std::fs::write(&large, vec![b'a'; most + 2]).expect("too large");
    for note in [&bytes, &large] {
        assert!(matches!(notes::looked(note), notes::Look::Unread { token: Some(_) }));
    }
    let first = token(&large);
    std::fs::write(&large, [vec![b'a'; most + 1], vec![b'b']].concat())
        .expect("its last byte changed");
    assert_ne!(token(&large), first);
}
#[cfg(unix)]
#[test]
fn a_note_behind_a_link_has_the_token_of_the_file_it_links_to() {
    let dir = tempfile::tempdir().expect("a folder");
    let (file, link) = (dir.path().join("a.md"), dir.path().join("b.md"));
    std::fs::write(&file, "words").expect("a note");
    std::os::unix::fs::symlink(&file, &link).expect("a link");
    assert_eq!(token(&link), token(&file));
}
#[test]
fn what_cannot_be_opened_as_a_file_is_unread_with_no_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let folder = dir.path().join("a.md");
    std::fs::create_dir(&folder).expect("a folder named like a note");
    assert_eq!(notes::looked(&folder), notes::Look::Unread { token: None });
}
fn read(note: &std::path::Path) -> notes::Was {
    notes::Was::Read { token: Some(token(note)) }
}
const NONE: notes::Was = notes::Was::Nothing(notes::Nothing::None);
fn write(note: &std::path::Path, words: &str, was: &notes::Was) -> Result<notes::Wrote, String> {
    let spaces = note.parent().expect("a folder");
    notes::written_if(spaces, note, &note.to_string_lossy(), words, was, notes::held)
}
type Act = fn(&std::path::Path, &notes::Was) -> Result<bool, String>;
fn acts() -> [(&'static str, Act, Option<&'static [u8]>); 3] {
    [
        (
            "bytes",
            |note, was| {
                let wrote = notes::bytes_over(note, "", b"mine", Some(was), notes::held)?;
                Ok(wrote == notes::Wrote::Landed(None))
            },
            Some(b"mine".as_slice()),
        ),
        (
            "delete",
            |note, was| Ok(notes::removed_if(note, was, notes::held)? == notes::Wrote::Landed(())),
            None,
        ),
        (
            "bin",
            |note, was| {
                let base = note.parent().expect("a folder");
                let kind = "note".to_owned();
                let binned = trash::binned(base, note, kind, false, false, Some(was), notes::held)?;
                Ok(matches!(binned, notes::Wrote::Landed(_)))
            },
            None,
        ),
    ]
}
#[test]
fn bytes_a_delete_and_a_bin_land_over_the_file_that_was_read() {
    for (act, over, after) in acts() {
        let dir = tempfile::tempdir().expect("a folder");
        let note = dir.path().join("a.md");
        std::fs::write(&note, "words").expect("a note");
        assert_eq!(over(&note, &read(&note)), Ok(true), "{act}");
        assert_eq!(std::fs::read(&note).ok().as_deref(), after, "{act}");
    }
}
#[test]
fn bytes_a_delete_and_a_bin_over_any_other_file_answer_changed_and_leave_it() {
    for (act, over, _) in acts() {
        let dir = tempfile::tempdir().expect("a folder");
        let (note, moved) = (dir.path().join("a.md"), dir.path().join("kept.md"));
        std::fs::write(&note, "words").expect("a note");
        let was = read(&note);
        std::fs::write(&note, "wordz").expect("one byte changed in place");
        assert_eq!(over(&note, &was), Ok(false), "{act}");
        let was = read(&note);
        std::fs::rename(&note, &moved).expect("the read file moved away");
        std::fs::write(&note, "wordz").expect("the same bytes in another file");
        assert_eq!(over(&note, &was), Ok(false), "{act}");
        assert_eq!(over(&note, &NONE), Ok(false), "{act}");
        assert_eq!(over(&note, &notes::Was::Read { token: None }), Ok(false), "{act}");
        assert_eq!(std::fs::read(&note).expect("left"), b"wordz", "{act}");
        assert_eq!(std::fs::read(&moved).expect("left"), b"wordz", "{act}");
        assert!(!dir.path().join(orden_base::paths::TRASH).exists(), "{act}");
    }
}
#[test]
fn a_write_over_what_was_read_lands_in_that_file_with_its_line_endings_and_mark() {
    use std::io::{Read as _, Seek as _};
    let data = tempfile::tempdir().expect("a data folder");
    orden_base::pours::start(data.path(), Box::new(|_, _| Ok(None))).expect("started");
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "\u{feff}one\r\ntwo\r\n").expect("a note");
    let was = read(&note);
    let mut reader = std::fs::File::open(&note).expect("a reader holding the note");
    assert_eq!(write(&note, "three\nfour\n", &was), Ok(notes::Wrote::Landed(None)));
    assert_eq!(std::fs::read(&note).expect("the note"), b"\xEF\xBB\xBFthree\r\nfour\r\n");
    let mut through = Vec::new();
    reader.rewind().expect("back to the start");
    reader.read_to_end(&mut through).expect("the held file");
    assert_eq!(through, b"\xEF\xBB\xBFthree\r\nfour\r\n");
}
#[test]
fn a_write_over_a_file_changed_or_replaced_since_the_read_writes_nothing() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "words").expect("a note");
    let was = read(&note);
    std::fs::write(&note, "wordz").expect("one byte changed in place");
    assert_eq!(write(&note, "mine", &was), Ok(notes::Wrote::Changed));
    assert_eq!(std::fs::read(&note).expect("the note"), b"wordz");
    std::fs::write(&note, "words").expect("changed back");
    let was = read(&note);
    let moved = dir.path().join("kept.md");
    std::fs::rename(&note, &moved).expect("the read file moved away");
    std::fs::write(&note, "words").expect("the same words in another file");
    assert_eq!(write(&note, "mine", &was), Ok(notes::Wrote::Changed));
    assert_eq!(std::fs::read(&note).expect("the new file"), b"words");
    assert_eq!(std::fs::read(&moved).expect("the read file"), b"words");
}
#[test]
fn a_write_over_a_file_or_folder_gone_since_the_read_makes_neither_again() {
    let dir = tempfile::tempdir().expect("a folder");
    let folder = dir.path().join("Trip");
    let (note, deep) = (dir.path().join("a.md"), folder.join("b.md"));
    std::fs::create_dir(&folder).expect("a folder");
    std::fs::write(&note, "words").expect("a note");
    std::fs::write(&deep, "words").expect("a note in the folder");
    let (was, was_deep) = (read(&note), read(&deep));
    std::fs::remove_file(&note).expect("the note deleted");
    std::fs::remove_dir_all(&folder).expect("the folder deleted");
    assert_eq!(write(&note, "mine", &was), Ok(notes::Wrote::Changed));
    assert_eq!(write(&deep, "mine", &was_deep), Ok(notes::Wrote::Changed));
    assert!(!note.exists());
    assert!(!folder.exists());
}
#[test]
fn a_read_that_carries_no_token_never_lets_a_write_land() {
    let dir = tempfile::tempdir().expect("a folder");
    let (note, gone) = (dir.path().join("a.md"), dir.path().join("b.md"));
    std::fs::write(&note, "words").expect("a note");
    let blind = notes::Was::Read { token: None };
    assert_eq!(write(&note, "mine", &blind), Ok(notes::Wrote::Changed));
    assert_eq!(write(&gone, "mine", &blind), Ok(notes::Wrote::Changed));
    assert_eq!(std::fs::read(&note).expect("the note"), b"words");
    assert!(!gone.exists());
}
#[test]
fn a_write_that_saw_no_file_makes_one_and_never_replaces_one_or_makes_a_folder() {
    let dir = tempfile::tempdir().expect("a folder");
    let (new, there) = (dir.path().join("a.md"), dir.path().join("b.md"));
    std::fs::write(&there, "\u{feff}theirs\r\n").expect("a note");
    assert_eq!(write(&new, "mine\n", &NONE), Ok(notes::Wrote::Landed(None)));
    assert_eq!(std::fs::read(&new).expect("made"), b"mine\n");
    assert_eq!(write(&there, "mine\n", &NONE), Ok(notes::Wrote::Changed));
    assert_eq!(std::fs::read(&there).expect("kept"), b"\xEF\xBB\xBFtheirs\r\n");
    let folder = dir.path().join("Trip");
    assert!(write(&folder.join("c.md"), "mine\n", &NONE).is_err());
    assert!(!folder.exists());
}
#[test]
fn a_file_read_as_not_words_is_set_aside_before_the_write_lands() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, [0xff, 0xfe, b'x']).expect("not words");
    let was = read(&note);
    assert_eq!(write(&note, "mine", &was), Ok(notes::Wrote::Landed(None)));
    assert_eq!(std::fs::read(&note).expect("the note"), b"mine");
    let trash = dir.path().join(orden_base::paths::TRASH);
    assert!(std::fs::read_dir(trash).expect("the old bytes kept").count() > 0);
}
#[derive(serde::Deserialize)]
struct Sent {
    was: Option<notes::Was>,
}
#[test]
fn each_was_the_page_sends_reads_as_the_write_it_means_and_each_answer_as_the_page_reads_it() {
    let was = |sent: &str| serde_json::from_str::<Sent>(sent).expect("a shape the page sends").was;
    assert_eq!(was(r#"{"was":{}}"#), Some(notes::Was::Read { token: None }));
    let read = Some(notes::Was::Read { token: Some("x".to_owned()) });
    assert_eq!(was(r#"{"was":{"token":"x"}}"#), read);
    assert_eq!(was(r#"{"was":"none"}"#), Some(NONE));
    assert_eq!(was(r#"{"was":null}"#), None);
    assert_eq!(was("{}"), None);
    assert!(serde_json::from_str::<Sent>(r#"{"was":"nothing"}"#).is_err());
    let answer = |wrote| serde_json::to_value(wrote).expect("an answer");
    assert_eq!(answer(notes::Wrote::Changed), serde_json::json!("changed"));
    assert_eq!(answer(notes::Wrote::Landed(None::<String>)), serde_json::Value::Null);
}
#[test]
fn a_new_file_with_its_own_name_refuses_a_was() {
    let dir = tempfile::tempdir().expect("a folder");
    let wanted = dir.path().join("a.md");
    let fresh = |was: Option<&notes::Was>| {
        notes::fresh_unless_was(&wanted, &wanted, b"new", notes::Taken::Next, was)
    };
    assert!(fresh(Some(&NONE)).is_err());
    assert!(!wanted.exists());
    assert_eq!(fresh(None), Ok(notes::Wrote::Landed(Some("a.md".to_owned()))));
}
#[cfg(unix)]
#[test]
fn a_file_that_cannot_be_opened_is_an_error_and_not_a_change() {
    use std::os::unix::fs::PermissionsExt as _;
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "words").expect("a note");
    let was = read(&note);
    let mode = |mode| {
        std::fs::set_permissions(&note, std::fs::Permissions::from_mode(mode)).expect("its mode");
    };
    mode(0o000);
    let denied = std::fs::File::open(&note).is_err();
    let answer = write(&note, "mine", &was);
    mode(0o644);
    assert!(denied, "needs a user that cannot open a file without read permission, not root");
    assert!(answer.is_err(), "{answer:?}");
    assert_eq!(std::fs::read(&note).expect("the note"), b"words");
}
#[cfg(unix)]
#[test]
fn a_write_over_a_link_that_was_read_lands_and_leaves_the_far_file_alone() {
    let dir = tempfile::tempdir().expect("a folder");
    let (far, link) = (dir.path().join("far.md"), dir.path().join("a.md"));
    std::fs::write(&far, "words").expect("a note");
    std::os::unix::fs::symlink(&far, &link).expect("a link");
    let was = read(&link);
    assert_eq!(write(&link, "mine", &was), Ok(notes::Wrote::Landed(None)));
    assert_eq!(std::fs::read(&link).expect("the note"), b"mine");
    assert_eq!(std::fs::read(&far).expect("the far file"), b"words");
}
const TAKING: &str = "ORDEN_TEST_TAKING";
fn as_a_taker() -> bool {
    use std::io::Write as _;
    let Some(asked) = std::env::var_os(TAKING) else {
        return false;
    };
    for note in std::env::split_paths(&asked) {
        std::fs::rename(&note, aside::aside_of(&note).expect("a hidden name")).expect("taken");
    }
    let mut out = std::io::stdout();
    writeln!(out, "orden-test taken").and_then(|()| out.flush()).expect("said");
    let _ = std::io::stdin().read_line(&mut String::new());
    true
}
fn taker(test: &str, notes: &[&std::path::Path]) -> std::process::Child {
    use std::io::BufRead as _;
    let mut child = std::process::Command::new(std::env::current_exe().expect("the test binary"))
        .args(["--exact", test, "--nocapture", "--test-threads=1", "-q"])
        .env(TAKING, std::env::join_paths(notes).expect("paths"))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .expect("another Orden");
    let said = std::io::BufReader::new(child.stdout.take().expect("its output"));
    let taken = said.lines().map_while(Result::ok).any(|line| line.contains("orden-test taken"));
    assert!(taken, "the other Orden took its notes aside");
    child
}
fn crashed(mut taker: std::process::Child) {
    taker.kill().expect("killed");
    taker.wait().expect("gone");
}
fn restored(root: &std::path::Path) -> Result<(), String> {
    block_on(aside::restored_in(root.to_path_buf(), trees_in(None, &[root])))
}
fn names(dir: &std::path::Path) -> Vec<String> {
    let all = std::fs::read_dir(dir).expect("a folder").filter_map(Result::ok);
    let mut names: Vec<String> = all.map(|one| one.file_name().to_string_lossy().into()).collect();
    names.sort();
    names
}
fn words(note: &std::path::Path) -> String {
    std::fs::read_to_string(note).expect("a note")
}
#[test]
fn notes_left_aside_by_an_orden_that_ended_come_back_to_their_names() {
    if as_a_taker() {
        return;
    }
    let dir = tempfile::tempdir().expect("a space");
    let deep = dir.path().join("Trip").join("Days");
    std::fs::create_dir_all(&deep).expect("folders");
    let (top, low) = (dir.path().join("a.md"), deep.join("b.md"));
    std::fs::write(&top, "top").expect("a note");
    std::fs::write(&low, "low").expect("a deep note");
    let test = "notes_left_aside_by_an_orden_that_ended_come_back_to_their_names";
    crashed(taker(test, &[&top, &low]));
    assert!(!top.exists() && !low.exists());
    assert_eq!(restored(dir.path()), Ok(()));
    assert_eq!((words(&top), words(&low)), ("top".into(), "low".into()));
    assert_eq!(names(dir.path()), ["Trip", "a.md"]);
    assert_eq!(names(&deep), ["b.md"]);
}
#[test]
fn a_note_left_aside_whose_name_was_taken_since_comes_back_under_a_visible_new_name() {
    if as_a_taker() {
        return;
    }
    let dir = tempfile::tempdir().expect("a space");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "words").expect("a note");
    let test = "a_note_left_aside_whose_name_was_taken_since_comes_back_under_a_visible_new_name";
    crashed(taker(test, &[&note]));
    std::fs::write(&note, "new").expect("a new note at its name");
    for scan in ["first", "again"] {
        assert_eq!(restored(dir.path()), Ok(()), "{scan}");
        assert_eq!(names(dir.path()), ["a 2.md", "a.md"], "{scan}");
        assert_eq!(words(&note), "new", "{scan}");
        assert_eq!(words(&dir.path().join("a 2.md")), "words", "{scan}");
    }
}
#[cfg(unix)]
#[test]
fn a_scan_that_cannot_put_a_note_back_names_the_note_and_not_its_hidden_name() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().expect("a space");
    std::fs::write(dir.path().join(".a.md.7-0.orden.aside"), "words").expect("a note left aside");
    let may = |mode| {
        let mode = std::fs::Permissions::from_mode(mode);
        std::fs::set_permissions(dir.path(), mode).expect("the folder's mode");
    };
    may(0o555);
    let said = restored(dir.path()).expect_err("nothing moves in a folder that is read only");
    may(0o755);
    assert!(said.contains(&dir.path().join("a.md").display().to_string()), "{said}");
    assert!(!said.contains(".orden.aside"), "{said}");
    assert_eq!(names(dir.path()), [".a.md.7-0.orden.aside"]);
}
#[cfg(unix)]
#[test]
fn a_note_that_cannot_be_put_back_is_there_unread_and_never_written_over_until_it_is_back() {
    use std::os::unix::fs::PermissionsExt;
    for name in ["a.md".to_owned(), format!("{}.md", "a".repeat(240))] {
        let dir = tempfile::tempdir().expect("a space");
        let note = dir.path().join(name);
        let aside = aside::aside_of(&note).expect("a hidden name");
        std::fs::write(&aside, "words").expect("a note left aside");
        let may = |mode| {
            let mode = std::fs::Permissions::from_mode(mode);
            std::fs::set_permissions(dir.path(), mode).expect("the folder's mode");
        };
        let asked = || aside::back_at(&note);
        may(0o555);
        assert!(asked().is_err(), "nothing moves in a folder that is read only");
        may(0o755);
        assert_eq!(notes::looked(&note), notes::Look::Unread { token: None });
        assert_eq!(notes::looked(&dir.path().join("b.md")), notes::Look::Gone);
        let nothing = notes::Was::Nothing(notes::Nothing::None);
        assert_eq!(write(&note, "mine", &nothing), Ok(notes::Wrote::Changed));
        std::fs::write(&note, "new").expect("a new note at its name");
        let taken = notes::removed_if(&note, &read(&note), notes::held);
        assert_eq!(taken, Ok(notes::Wrote::Changed), "one file at a time lies aside for a name");
        assert_eq!((words(&note), words(&aside)), ("new".into(), "words".into()));
        std::fs::remove_file(&note).expect("the new note is gone again");
        assert_eq!((asked(), asked()), (Ok(true), Ok(false)));
        assert!(!aside.exists());
        assert_eq!(words(&note), "words");
    }
}
#[test]
fn a_note_left_aside_comes_back_whatever_process_its_name_names() {
    if as_a_taker() {
        return;
    }
    let dir = tempfile::tempdir().expect("a space");
    let note = dir.path().join("a.md");
    std::fs::write(&note, "words").expect("a note");
    let test = "a_note_left_aside_comes_back_whatever_process_its_name_names";
    let mut running = taker(test, &[&note]);
    assert_eq!(restored(dir.path()), Ok(()));
    assert_eq!(names(dir.path()), ["a.md"]);
    assert_eq!(words(&note), "words");
    drop(running.stdin.take());
    running.wait().expect("ended");
}
#[test]
fn a_take_in_flight_in_this_process_is_waited_for_and_never_put_back() {
    let dir = tempfile::tempdir().expect("a space");
    let root = dir.path().to_path_buf();
    let note = root.join("a.md");
    std::fs::write(&note, "words").expect("a note");
    let (said, heard) = std::sync::mpsc::channel();
    let (go, waiting) = std::sync::mpsc::channel::<()>();
    let taking = {
        let note = note.clone();
        spawn(trees_in(None, &[&root]).held_off(move || {
            let aside = aside::aside_of(&note)?;
            std::fs::rename(&note, &aside).expect("taken");
            said.send(()).expect("said");
            waiting.recv().expect("looked");
            std::fs::remove_file(&aside).expect("removed");
            Ok(())
        }))
    };
    heard.recv().expect("taken");
    let left = aside::left_in(&root);
    assert_eq!(left.len(), 1, "the look sees the take in flight");
    go.send(()).expect("go on");
    let trees = trees_in(None, &[&root]);
    assert_eq!(block_on(aside::restored_from(left, trees)), Ok(()));
    assert_eq!(block_on(taking).expect("the take"), Ok(()));
    assert!(names(&root).is_empty(), "{:?}", names(&root));
}
#[test]
fn an_aside_name_that_reads_as_dot_or_dot_dot_is_left() {
    let dir = tempfile::tempdir().expect("a space");
    let made = aside::aside_of(&dir.path().join("x")).expect("a hidden name");
    let made = made.file_name().expect("a name").to_string_lossy().into_owned();
    for dots in ["...", "...."] {
        std::fs::write(dir.path().join(made.replacen(".x.", dots, 1)), "x").expect("an odd name");
    }
    let before = names(dir.path());
    assert_eq!(restored(dir.path()), Ok(()));
    assert_eq!(names(dir.path()), before);
}
#[cfg(unix)]
#[test]
fn a_restore_moves_only_files_and_links_taken_aside_and_never_leaves_the_space() {
    if as_a_taker() {
        return;
    }
    let (dir, far) = (tempfile::tempdir().expect("a space"), tempfile::tempdir().expect("away"));
    std::fs::write(far.path().join("c.md"), "c").expect("a note away");
    std::fs::write(far.path().join("d.md"), "d").expect("another note away");
    let link = dir.path().join("link.md");
    std::os::unix::fs::symlink(far.path(), dir.path().join("Away")).expect("a folder link");
    std::os::unix::fs::symlink(far.path().join("d.md"), &link).expect("a note link");
    let test = "a_restore_moves_only_files_and_links_taken_aside_and_never_leaves_the_space";
    crashed(taker(test, &[&link, &far.path().join("c.md")]));
    let folder = aside::aside_of(&dir.path().join("x.md")).expect("a hidden name");
    std::fs::create_dir(&folder).expect("a folder named like a note taken aside");
    let away = names(far.path());
    assert_eq!(restored(dir.path()), Ok(()));
    assert!(std::fs::symlink_metadata(&link).expect("back").file_type().is_symlink());
    assert_eq!(words(&link), "d");
    assert_eq!(names(far.path()), away);
    assert!(folder.is_dir());
    assert!(!dir.path().join("x.md").exists());
}
#[cfg(unix)]
#[test]
fn a_note_whose_name_leaves_no_room_for_the_hidden_name_comes_back_under_a_shorter_one() {
    if as_a_taker() {
        return;
    }
    let dir = tempfile::tempdir().expect("a space");
    let note = dir.path().join(format!("{}.md", "a".repeat(240)));
    std::fs::write(&note, "long").expect("a note with a long name");
    let test =
        "a_note_whose_name_leaves_no_room_for_the_hidden_name_comes_back_under_a_shorter_one";
    crashed(taker(test, &[&note]));
    assert_eq!(restored(dir.path()), Ok(()));
    let back = names(dir.path());
    assert_eq!(back.len(), 1);
    let shorter = std::path::Path::new(&back[0]);
    assert!(back[0].starts_with("aaa"), "{}", back[0]);
    assert_eq!(shorter.extension(), Some(std::ffi::OsStr::new("md")), "{}", back[0]);
    assert_eq!(words(&dir.path().join(&back[0])), "long");
}
