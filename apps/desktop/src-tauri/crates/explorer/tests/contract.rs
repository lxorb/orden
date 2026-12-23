#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_explorer::explorer::listing::explorer_icon;

fn icon(ending: &str) -> Option<String> {
    tauri::async_runtime::block_on(explorer_icon(ending.to_owned()))
}
#[test]
fn a_kind_no_file_could_end_in_has_no_icon() {
    assert_eq!(icon("not/an/ending"), None);
    assert_eq!(icon("an-ending-far-too-long"), None);
}
#[test]
fn a_kind_is_the_same_kind_in_any_case() {
    assert_eq!(icon("TXT"), icon("txt"));
}
