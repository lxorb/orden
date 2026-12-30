#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod ahead;
pub mod aside;
mod encoding;
pub mod history;
pub mod notes;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod old_home;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod outside;
pub mod papers;
pub mod reading;
pub mod space_watch;
pub mod spaces;
#[cfg(test)]
mod tests {
    mod table;
}
pub mod themes;
pub mod trash;
pub mod tree;
pub use encoding::{like, text_in, wide_mark};
