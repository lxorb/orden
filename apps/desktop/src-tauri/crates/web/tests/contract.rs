#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_web::web_stores::named;

#[test]
fn a_store_is_asked_for_by_its_own_name_and_no_name_is_the_shared_one() {
    assert_eq!(named(None), Ok(None));
    assert_eq!(named(Some("")), Ok(None));
    assert_eq!(named(Some("space_0-k3j9x2")), Ok(Some("space_0-k3j9x2")));
    assert!(named(Some("../web")).is_err());
}
