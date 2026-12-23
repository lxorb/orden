#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod ahead;
pub mod aside;
mod encoding;
pub mod highlights;
pub mod history;
pub mod notes;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod outside;
pub mod papers;
pub mod space_watch;
pub mod spaces;
#[cfg(test)]
mod tests {
    mod table;
}
pub mod themes;
pub mod trash;
pub mod tree;
