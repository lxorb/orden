#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_system::package_manager;

#[test]
fn a_test_build_was_installed_by_no_package_manager() {
    assert_eq!(package_manager::install_manager(), None);
}
