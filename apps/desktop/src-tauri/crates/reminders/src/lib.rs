#![cfg(not(any(target_os = "android", target_os = "ios")))]
#[cfg(all(target_os = "macos", feature = "electron"))]
#[allow(
    unsafe_code,
    reason = "a run started by a click on a notice keeps AppKit's event loop going with two plain messages so the click reaches it"
)]
pub mod helper;
pub mod notices;
pub mod reminders;
