use orden_notes::notes;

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
    assert!(notes::stamp_of(&note).is_some());
    assert!(notes::stamp_of(dir.path()).is_none());
    assert!(notes::stamp_of(&dir.path().join("gone.md")).is_none());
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
