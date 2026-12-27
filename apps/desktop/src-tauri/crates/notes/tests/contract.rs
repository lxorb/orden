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
        orden_base::paths::put(dir.path().join(there), "there").expect("a file there first");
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
        orden_base::paths::put(dir.path().join(there).join("a.md"), "there").expect("a file in it");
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
    orden_base::paths::put(dir.path().join("plan.md"), "there").expect("a file there first");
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
        orden_base::paths::put(dir.path().join(there), "there").expect("a file there first");
        let answer = refused(&dir.path().join(new));
        let names = std::fs::read_dir(dir.path()).expect("the folder").count();
        let apart = names == 2 && answer == Ok(Some(new.to_owned()));
        assert!(apart || (answer == Ok(None) && names == 1), "{new}: {answer:?}");
        assert_eq!(std::fs::read(dir.path().join(there)).expect("kept"), b"there", "{new}");
    }
    let dir = tempfile::tempdir().expect("a folder");
    orden_base::paths::put(dir.path().join("Talk.pages.pdf"), "paper")
        .expect("the paper of a notebook");
    assert_eq!(refused(&dir.path().join("Talk.pages")), Ok(None));
    assert_eq!(refused(&dir.path().join("free.md")), Ok(Some("free.md".to_owned())));
}
#[test]
fn the_paper_of_a_notebook_lands_where_nothing_was_read_and_never_over_a_paper_there() {
    let dir = tempfile::tempdir().expect("a folder");
    let (note, paper) = (dir.path().join("Talk.pages"), dir.path().join("Talk.pages.pdf"));
    orden_base::paths::put(&note, "{}").expect("a notebook");
    let new = |bytes: &[u8]| landed(&paper, notes::bytes_over(&paper, bytes, &NONE, notes::held));
    assert_eq!(new(b"paper"), Ok(true));
    assert_eq!(new(b"other"), Ok(false));
    assert_eq!(std::fs::read(&paper).expect("kept"), b"paper");
    std::fs::remove_file(&note).expect("only its paper left");
    assert_eq!(write(&note, "{}", &NONE), Ok(true));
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
    orden_base::paths::put(&note, "\u{feff}# A\n").expect("a note");
    assert_eq!(notes::words_of(&note).expect("read"), "# A\n");
    let (words, meta) = notes::words_stamped(&note).expect("read");
    assert_eq!(words, "# A\n");
    assert_eq!(meta.len(), 7);
}
#[test]
fn a_fresh_folder_never_takes_a_name_already_there() {
    let dir = tempfile::tempdir().expect("a folder");
    let wanted = dir.path().join("New folder");
    std::fs::create_dir(&wanted).expect("a folder there first");
    orden_base::paths::put(dir.path().join("New folder 2"), "a file").expect("a file there first");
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
        | notes::Look::Unread { token: Some(token), .. } => token,
        other => panic!("{} has no token: {other:?}", note.display()),
    }
}
#[test]
fn a_look_answers_the_words_with_a_token_and_a_missing_file_as_gone() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    orden_base::paths::put(&note, "\u{feff}# A\n").expect("a note");
    let notes::Look::Text { text, token, modified } = notes::looked(&note) else {
        panic!("words");
    };
    assert_eq!(text, "# A\n");
    assert!(token.is_some());
    assert_eq!(
        Some(modified),
        notes::stamp_of(&note).expect("a stamp").map(|stamp| stamp.modified)
    );
    assert_eq!(notes::looked(&note), notes::Look::Text { text, token, modified });
    assert_eq!(notes::looked(&dir.path().join("b.md")), notes::Look::Gone);
}
#[test]
fn the_same_words_in_another_file_have_another_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let (one, two) = (dir.path().join("a.md"), dir.path().join("b.md"));
    orden_base::paths::put(&one, "words").expect("a note");
    orden_base::paths::put(&two, "words").expect("another note");
    assert_ne!(token(&one), token(&two));
}
#[test]
fn a_token_changes_with_every_byte_and_comes_back_with_the_same_bytes_in_the_same_file() {
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    orden_base::paths::put(&note, "words").expect("a note");
    let first = token(&note);
    orden_base::paths::put(&note, "wordz").expect("one byte changed in place");
    assert_ne!(token(&note), first);
    orden_base::paths::put(&note, "words").expect("changed back in place");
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
        orden_base::paths::put(&file, bytes).expect("a file");
        let whole = token(&file);
        assert_eq!(whole.split_once('.').map(|(_, contents)| contents), Some(hash));
    }
}
#[test]
fn a_renamed_file_keeps_its_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let (before, after) = (dir.path().join("a.md"), dir.path().join("b.md"));
    orden_base::paths::put(&before, "words").expect("a note");
    let first = token(&before);
    orden_base::carry::replace(&before, &after).expect("renamed");
    assert_eq!(token(&after), first);
}
#[test]
fn a_file_that_does_not_read_as_words_is_unread_with_a_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let (bytes, large) = (dir.path().join("a.md"), dir.path().join("b.md"));
    orden_base::paths::put(&bytes, [0x80, 0x80]).expect("not words");
    let most = usize::try_from(notes::MOST_NOTE_BYTES).expect("a size");
    orden_base::paths::put(&large, vec![b'a'; most + 2]).expect("too large");
    for note in [&bytes, &large] {
        assert!(matches!(notes::looked(note), notes::Look::Unread { token: Some(_), .. }));
    }
    let first = token(&large);
    orden_base::paths::put(&large, [vec![b'a'; most + 1], vec![b'b']].concat())
        .expect("its last byte changed");
    assert_ne!(token(&large), first);
}
#[cfg(unix)]
#[test]
fn a_note_behind_a_link_has_the_token_of_the_file_it_links_to() {
    let dir = tempfile::tempdir().expect("a folder");
    let (file, link) = (dir.path().join("a.md"), dir.path().join("b.md"));
    orden_base::paths::put(&file, "words").expect("a note");
    std::os::unix::fs::symlink(&file, &link).expect("a link");
    assert_eq!(token(&link), token(&file));
}
#[test]
fn what_cannot_be_opened_as_a_file_is_unread_with_no_token() {
    let dir = tempfile::tempdir().expect("a folder");
    let folder = dir.path().join("a.md");
    std::fs::create_dir(&folder).expect("a folder named like a note");
    assert_eq!(notes::looked(&folder), UNOPENED);
}
fn read(note: &std::path::Path) -> notes::Was {
    notes::Was::Read { token: Some(token(note)) }
}
const NONE: notes::Was = notes::Was::Nothing(notes::Nothing::None);
const UNOPENED: notes::Look = notes::Look::Unread { token: None, modified: None };
fn landed(note: &std::path::Path, wrote: Result<notes::Wrote, String>) -> Result<bool, String> {
    let notes::Wrote::Landed(now) = wrote? else { return Ok(false) };
    let modified = notes::stamp_of(note).expect("a stamp").map(|stamp| stamp.modified);
    assert_eq!(now, notes::Look::Unread { token: Some(token(note)), modified });
    Ok(true)
}
fn write(note: &std::path::Path, words: &str, was: &notes::Was) -> Result<bool, String> {
    let spaces = note.parent().expect("a folder");
    landed(note, notes::written_if(spaces, note, words, was, notes::held))
}
type Act = fn(&std::path::Path, &notes::Was) -> Result<bool, String>;
fn acts() -> [(&'static str, Act, Option<&'static [u8]>); 3] {
    [
        (
            "bytes",
            |note, was| landed(note, notes::bytes_over(note, b"mine", was, notes::held)),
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
        orden_base::paths::put(&note, "words").expect("a note");
        assert_eq!(over(&note, &read(&note)), Ok(true), "{act}");
        assert_eq!(std::fs::read(&note).ok().as_deref(), after, "{act}");
    }
}
#[test]
fn bytes_a_delete_and_a_bin_over_any_other_file_answer_changed_and_leave_it() {
    for (act, over, _) in acts() {
        let dir = tempfile::tempdir().expect("a folder");
        let (note, moved) = (dir.path().join("a.md"), dir.path().join("kept.md"));
        orden_base::paths::put(&note, "words").expect("a note");
        let was = read(&note);
        orden_base::paths::put(&note, "wordz").expect("one byte changed in place");
        assert_eq!(over(&note, &was), Ok(false), "{act}");
        let was = read(&note);
        orden_base::carry::replace(&note, &moved).expect("the read file moved away");
        orden_base::paths::put(&note, "wordz").expect("the same bytes in another file");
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
    orden_base::paths::put(&note, "\u{feff}one\r\ntwo\r\n").expect("a note");
    let was = read(&note);
    let mut reader = std::fs::File::open(&note).expect("a reader holding the note");
    assert_eq!(write(&note, "three\nfour\n", &was), Ok(true));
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
    orden_base::paths::put(&note, "words").expect("a note");
    let was = read(&note);
    orden_base::paths::put(&note, "wordz").expect("one byte changed in place");
    assert_eq!(write(&note, "mine", &was), Ok(false));
    assert_eq!(std::fs::read(&note).expect("the note"), b"wordz");
    orden_base::paths::put(&note, "words").expect("changed back");
    let was = read(&note);
    let moved = dir.path().join("kept.md");
    orden_base::carry::replace(&note, &moved).expect("the read file moved away");
    orden_base::paths::put(&note, "words").expect("the same words in another file");
    assert_eq!(write(&note, "mine", &was), Ok(false));
    assert_eq!(std::fs::read(&note).expect("the new file"), b"words");
    assert_eq!(std::fs::read(&moved).expect("the read file"), b"words");
}
#[test]
fn a_write_over_a_file_or_folder_gone_since_the_read_makes_neither_again() {
    let dir = tempfile::tempdir().expect("a folder");
    let folder = dir.path().join("Trip");
    let (note, deep) = (dir.path().join("a.md"), folder.join("b.md"));
    std::fs::create_dir(&folder).expect("a folder");
    orden_base::paths::put(&note, "words").expect("a note");
    orden_base::paths::put(&deep, "words").expect("a note in the folder");
    let (was, was_deep) = (read(&note), read(&deep));
    std::fs::remove_file(&note).expect("the note deleted");
    orden_base::carry::delete(&folder).expect("the folder deleted");
    assert_eq!(write(&note, "mine", &was), Ok(false));
    assert_eq!(write(&deep, "mine", &was_deep), Ok(false));
    assert!(!note.exists());
    assert!(!folder.exists());
}
#[cfg(unix)]
#[test]
fn a_file_that_cannot_be_opened_is_an_error_and_not_a_change() {
    use std::os::unix::fs::PermissionsExt as _;
    let dir = tempfile::tempdir().expect("a folder");
    let note = dir.path().join("a.md");
    orden_base::paths::put(&note, "words").expect("a note");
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
    orden_base::paths::put(&far, "words").expect("a note");
    std::os::unix::fs::symlink(&far, &link).expect("a link");
    let was = read(&link);
    assert_eq!(write(&link, "mine", &was), Ok(true));
    assert_eq!(std::fs::read(&link).expect("the note"), b"mine");
    assert_eq!(std::fs::read(&far).expect("the far file"), b"words");
}
fn left_aside(note: &std::path::Path) {
    let aside = aside::aside_of(note).expect("a hidden name");
    orden_base::carry::replace(note, &aside).expect("taken");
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
    let dir = tempfile::tempdir().expect("a space");
    let deep = dir.path().join("Trip").join("Days");
    std::fs::create_dir_all(&deep).expect("folders");
    let (top, low) = (dir.path().join("a.md"), deep.join("b.md"));
    let former = dir.path().join(".c.md.7-0.orden.aside");
    for (note, words) in [(&top, "top"), (&low, "low"), (&former, "former")] {
        orden_base::paths::put(note, words).expect("a note");
    }
    left_aside(&top);
    left_aside(&low);
    assert!(!top.exists() && !low.exists());
    assert_eq!(restored(dir.path()), Ok(()));
    assert_eq!((words(&top), words(&low)), ("top".into(), "low".into()));
    assert_eq!(names(dir.path()), ["Trip", "a.md", "c.md"]);
    assert_eq!(names(&deep), ["b.md"]);
}
#[test]
fn a_note_left_aside_whose_name_was_taken_since_comes_back_under_a_visible_new_name() {
    let dir = tempfile::tempdir().expect("a space");
    let note = dir.path().join("a.md");
    orden_base::paths::put(&note, "words").expect("a note");
    left_aside(&note);
    orden_base::paths::put(&note, "new").expect("a new note at its name");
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
    orden_base::paths::put(dir.path().join(".a.md.7-0.orden.aside"), "words")
        .expect("a note left aside");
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
        orden_base::paths::put(&aside, "words").expect("a note left aside");
        let may = |mode| {
            let mode = std::fs::Permissions::from_mode(mode);
            std::fs::set_permissions(dir.path(), mode).expect("the folder's mode");
        };
        let asked = || aside::back_at(&note);
        may(0o555);
        assert!(asked().is_err(), "nothing moves in a folder that is read only");
        may(0o755);
        assert_eq!(notes::looked(&note), UNOPENED);
        assert_eq!(notes::looked(&dir.path().join("b.md")), notes::Look::Gone);
        let nothing = notes::Was::Nothing(notes::Nothing::None);
        assert_eq!(write(&note, "mine", &nothing), Ok(false));
        orden_base::paths::put(&note, "new").expect("a new note at its name");
        let taken = notes::removed_if(&note, &read(&note), notes::held);
        assert_eq!(taken, Ok(notes::Wrote::Changed), "one file at a time lies aside for a name");
        assert_eq!((words(&note), words(&aside)), ("new".into(), "words".into()));
        std::fs::remove_file(&note).expect("the new note is gone again");
        assert_eq!(asked(), Ok(()));
        assert!(!aside.exists());
        assert_eq!(words(&note), "words");
    }
}
#[test]
fn no_name_is_said_to_be_given_or_taken_before_its_folder_is_flushed() {
    use orden_base::carry::{copy_whole, delete, move_whole, UNFLUSHED};
    use orden_base::Held as _;
    use std::path::Path;
    type Way = fn(&Path, &Path, &notes::Was) -> Result<(), String>;
    let broken = if cfg!(windows) { 1117 } else { 5 };
    let tries: [(&str, Way, &[&str]); 9] = [
        (
            "new",
            |_, a, _| fresh(&a.with_file_name("b.md"), &a.with_file_name("b.md"), b"b").map(drop),
            &["a.md"],
        ),
        (
            "new folder",
            |_, a, _| notes::fresh_folder_at(&a.with_file_name("B")).map(drop),
            &["a.md"],
        ),
        ("rename", |_, a, _| move_whole(a, &a.with_file_name("b.md"), "rename"), &["a.md"]),
        ("move out", |out, a, _| move_whole(a, &out.join("b.md"), "move"), &["a.md"]),
        ("copy", |_, a, _| copy_whole(a, &a.with_file_name("b.md")), &["a.md"]),
        ("delete", |_, a, was| notes::removed_if(a, was, notes::held).map(drop), &[]),
        ("delete for good", |_, a, _| delete(a).map_err(|error| error.to_string()), &[]),
        (
            "bin",
            |out, a, was| {
                trash::binned(out, a, "note".into(), false, false, Some(was), notes::held).map(drop)
            },
            &["a.md"],
        ),
        (
            "put back",
            |_, a, _| {
                let _ = orden_base::carry::replace(a, &aside::aside_of(a)?);
                aside::back_at(a)
            },
            &["a.md"],
        ),
    ];
    for (what, does, after) in tries {
        let dir = tempfile::tempdir().expect("a space");
        let folder = dir.path().join("Folder");
        let note = folder.join("a.md");
        std::fs::create_dir(&folder).expect("a folder");
        orden_base::paths::put(&note, "words").expect("a note");
        let was = read(&note);
        UNFLUSHED.held().push((folder.clone(), broken));
        let refused = does(dir.path(), &note, &was).expect_err(what);
        assert!(refused.contains("could not sync"), "{what}: {refused}");
        assert_eq!(names(&folder), after, "{what}");
    }
}
#[cfg(unix)]
#[test]
fn a_folder_that_may_be_written_and_not_opened_still_takes_names_and_gives_them_up() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().expect("a space");
    let folder = dir.path().join("Folder");
    std::fs::create_dir(&folder).expect("a folder");
    let may = |mode| {
        let mode = std::fs::Permissions::from_mode(mode);
        std::fs::set_permissions(&folder, mode).expect("the folder's mode");
    };
    let (note, moved) = (folder.join("a.md"), folder.join("b.md"));
    may(0o300);
    let made = fresh(&note, &note, b"words");
    let went = orden_base::carry::move_whole(&note, &moved, "rename");
    let gone = notes::removed_if(&moved, &read(&moved), notes::held);
    may(0o755);
    assert_eq!((made.is_ok(), went, gone), (true, Ok(()), Ok(notes::Wrote::Landed(()))));
    assert!(names(&folder).is_empty());
}
#[test]
fn a_take_in_flight_in_this_process_is_waited_for_and_never_put_back() {
    let dir = tempfile::tempdir().expect("a space");
    let root = dir.path().to_path_buf();
    let note = root.join("a.md");
    orden_base::paths::put(&note, "words").expect("a note");
    let (said, heard) = std::sync::mpsc::channel();
    let (go, waiting) = std::sync::mpsc::channel::<()>();
    let taking = {
        let note = note.clone();
        spawn(trees_in(None, &[&root]).held_off(move || {
            let aside = aside::aside_of(&note)?;
            orden_base::carry::replace(&note, &aside).expect("taken");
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
        orden_base::paths::put(dir.path().join(made.replacen(".x.", dots, 1)), "x")
            .expect("an odd name");
    }
    let before = names(dir.path());
    assert_eq!(restored(dir.path()), Ok(()));
    assert_eq!(names(dir.path()), before);
}
#[cfg(unix)]
#[test]
fn a_restore_moves_only_files_and_links_taken_aside_and_never_leaves_the_space() {
    let (dir, far) = (tempfile::tempdir().expect("a space"), tempfile::tempdir().expect("away"));
    orden_base::paths::put(far.path().join("c.md"), "c").expect("a note away");
    orden_base::paths::put(far.path().join("d.md"), "d").expect("another note away");
    let link = dir.path().join("link.md");
    std::os::unix::fs::symlink(far.path(), dir.path().join("Away")).expect("a folder link");
    std::os::unix::fs::symlink(far.path().join("d.md"), &link).expect("a note link");
    left_aside(&link);
    left_aside(&far.path().join("c.md"));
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
    let dir = tempfile::tempdir().expect("a space");
    let note = dir.path().join(format!("{}.md", "a".repeat(240)));
    orden_base::paths::put(&note, "long").expect("a note with a long name");
    left_aside(&note);
    assert_eq!(restored(dir.path()), Ok(()));
    let back = names(dir.path());
    assert_eq!(back.len(), 1);
    let shorter = std::path::Path::new(&back[0]);
    assert!(back[0].starts_with("aaa"), "{}", back[0]);
    assert_eq!(shorter.extension(), Some(std::ffi::OsStr::new("md")), "{}", back[0]);
    assert_eq!(words(&dir.path().join(&back[0])), "long");
}
