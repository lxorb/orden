#![cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod notices;
#[cfg(all(target_os = "macos", feature = "electron"))]
mod notifier;
pub mod reminders;
