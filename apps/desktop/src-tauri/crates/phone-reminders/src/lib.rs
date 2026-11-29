pub mod commands;
pub const NAME: &str = "orden-phone-reminders";
pub const PROBE_ARGUMENT: &str = "-ordenRemindersProbe";
#[cfg(all(target_os = "ios", feature = "phone"))]
mod phone;
#[cfg(all(target_os = "ios", feature = "phone"))]
pub use phone::init;
