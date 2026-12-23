#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod code_blocks;
#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod front_matter;
pub mod fuzzy;
#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod links;
pub mod matcher;
mod pattern;
pub mod query;
pub mod search;
mod steps;
#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod tags;
#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod tasks;
pub mod turn;

type Written = std::sync::LazyLock<regex::Regex>;
fn written(source: &str) -> regex::Regex {
    regex::Regex::new(source).expect("a pattern of our own")
}
