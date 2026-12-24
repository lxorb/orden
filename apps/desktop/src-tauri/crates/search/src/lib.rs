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
const SPACE: &str =
    r"\t-\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}";
const WORD: &str = "0-9A-Za-z_";
fn written(source: &str) -> regex::Regex {
    let source = source
        .replace(r"\s", &format!("[{SPACE}]"))
        .replace(r"\S", &format!("[^{SPACE}]"))
        .replace(r"\w", &format!("[{WORD}]"))
        .replace(r"\b", r"(?-u:\b)");
    regex::Regex::new(&source).expect("a pattern of our own")
}
fn blank(one: char) -> bool {
    one == '\u{feff}' || (one != '\u{85}' && one.is_whitespace())
}
fn pieces(text: &str) -> impl Iterator<Item = &str> {
    text.split(blank).filter(|one| !one.is_empty())
}
fn lines(text: &str) -> impl Iterator<Item = &str> {
    text.split_terminator('\n').map(|one| one.strip_suffix('\r').unwrap_or(one))
}
