#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_carry::kept::Kept;

#[test]
fn a_copy_nothing_was_written_into_says_so_in_the_words_the_window_reads() {
    let said = serde_json::to_value(Kept::default()).expect("said");
    assert_eq!(said, serde_json::json!({ "values": {}, "gone": [], "written": {} }));
}
