use regex_lite::{Captures, Match, Regex, Replacer};
use std::borrow::Cow;
use std::sync::OnceLock;

#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod code_blocks;
#[cfg_attr(not(test), deny(clippy::indexing_slicing))]
pub mod front_matter;
pub mod fuzzy;
mod letters;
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

struct Written {
    marks: &'static [&'static str],
    source: &'static str,
    made: OnceLock<Regex>,
}
impl Written {
    const fn new(marks: &'static [&'static str], source: &'static str) -> Self {
        Written { marks, source, made: OnceLock::new() }
    }
    fn on(&self, text: &str) -> Option<&Regex> {
        self.marks.iter().any(|mark| text.contains(mark)).then(|| {
            self.made.get_or_init(|| {
                let space: String =
                    letters::SPACE.into_iter().flat_map(|(from, to)| [from, '-', to]).collect();
                let source = self.source.replace(r"[^\s", &format!("[^{space}"));
                let source = source.replace(r"\s", &format!("[{space}]"));
                Regex::new(&source.replace(r"\S", &format!("[^{space}]")))
                    .expect("a pattern of our own")
            })
        })
    }
    fn is_match(&self, text: &str) -> bool {
        self.on(text).is_some_and(|made| made.is_match(text))
    }
    fn captures<'t>(&self, text: &'t str) -> Option<Captures<'t>> {
        self.on(text)?.captures(text)
    }
    fn find<'t>(&self, text: &'t str) -> Option<Match<'t>> {
        self.on(text)?.find(text)
    }
    fn replaced<'t>(&self, text: &'t str, with: impl Replacer) -> Cow<'t, str> {
        self.on(text).map_or(Cow::Borrowed(text), |made| made.replace_all(text, with))
    }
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
