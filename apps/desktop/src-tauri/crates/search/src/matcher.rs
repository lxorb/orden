use std::borrow::Cow;
use std::cell::{Cell, OnceCell};
use std::cmp::Ordering;
use std::collections::HashMap;

use icu_normalizer::ComposingNormalizerBorrowed;
use serde::Serialize;

use crate::code_blocks::{heading, CodeBlocks, CodeLine};
use crate::front_matter::block as front_matter_block;
use crate::pattern::{budget_for, Pattern};
use crate::query::{Compare, Query, Unit};
use crate::tags::tags_in;
use crate::tasks::task_at;
use crate::turn::{Budget, Turn};
use crate::{blank, written, Written};

const LINE: usize = 200;
#[derive(Clone, Copy)]
struct Region {
    from: usize,
    to: usize,
}
struct Span {
    from: usize,
    to: usize,
}
#[derive(Serialize, Clone)]
pub struct Range {
    pub(crate) from: usize,
    pub(crate) to: usize,
}
#[derive(Serialize, Clone)]
pub struct Hit {
    path: String,
    name: String,
    line: usize,
    text: String,
    ranges: Vec<Range>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    bare: bool,
}
pub struct Note<'a> {
    pub path: &'a str,
    pub relative: Cow<'a, str>,
    pub name: Cow<'a, str>,
    pub body: Cow<'a, str>,
    without_pictures: Option<String>,
    pictures: Vec<Region>,
    lowered: OnceCell<Folded>,
}
impl<'a> Note<'a> {
    #[must_use]
    pub fn new(path: &'a str, relative: &'a str, name: &'a str, body: &'a str) -> Self {
        let body = composed(body);
        let (without_pictures, pictures) = blanked(&body);
        Self {
            path,
            relative: composed(relative),
            name: composed(name),
            body,
            without_pictures,
            pictures,
            lowered: OnceCell::new(),
        }
    }
    pub(crate) fn seen(&self) -> &str {
        self.without_pictures.as_deref().unwrap_or(&self.body)
    }
    pub(crate) fn folded(&self) -> &Folded {
        self.lowered.get_or_init(|| Folded::of(self.seen()))
    }
    fn touches(&self, span: &Span) -> bool {
        self.pictures.iter().any(|one| span.to > one.from && span.from < one.to)
    }
    fn cuts(&self, span: &Span) -> bool {
        self.pictures.iter().any(|one| {
            let touches = span.to > one.from && span.from < one.to;
            touches && (span.from > one.from || span.to < one.to)
        })
    }
}
pub(crate) fn composed(text: &str) -> Cow<'_, str> {
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}
fn blanked(body: &str) -> (Option<String>, Vec<Region>) {
    static PICTURE: Written =
        Written::new(|| written("data:image/[A-Za-z0-9_.+;=-]{1,99};base64,"));
    let mut pictures = Vec::new();
    let mut seen = String::new();
    let mut at = 0;
    while let Some(start) = PICTURE.find_at(body, at) {
        let from = start.end();
        let data = |one: char| one.is_ascii_alphanumeric() || matches!(one, '+' | '/' | '=');
        let rest = body.get(from..).unwrap_or_default();
        let to = body.len() - rest.trim_start_matches(data).len();
        seen.push_str(body.get(at..from).unwrap_or_default());
        seen.extend(std::iter::repeat_n(' ', to - from));
        pictures.push(Region { from, to });
        at = to;
    }
    if pictures.is_empty() {
        return (None, pictures);
    }
    seen.push_str(body.get(at..).unwrap_or_default());
    (Some(seen), pictures)
}
enum Term {
    All(Vec<Term>),
    Any(Vec<Term>),
    Not(Box<Term>),
    Text { needle: String, folded: bool, body: bool },
    Regex(Option<Pattern>),
    Path { needle: String, folded: bool },
    File { needle: String, folded: bool },
    Tag(String),
    Property { name: String, value: Option<String>, compare: Compare, upto: Option<String> },
    Scope { unit: Unit, of: Box<Term>, bare: bool },
}
#[derive(Default)]
struct Needs {
    tags: bool,
    front: bool,
    units: [bool; UNITS],
    refused: bool,
}
struct Facts<'a> {
    body: &'a str,
    starts: OnceCell<Vec<usize>>,
    tags: Vec<String>,
    front: HashMap<String, Vec<String>>,
    units: [Vec<Region>; UNITS],
    budget: Budget,
}
impl Facts<'_> {
    fn starts(&self) -> &[usize] {
        self.starts.get_or_init(|| line_starts(self.body))
    }
    fn units_of(&self, unit: Unit) -> Units<'_> {
        if matches!(unit, Unit::Line) {
            Units::Lines { body: self.body, starts: self.starts(), at: 0 }
        } else {
            Units::Held(self.units[slot(unit)].iter())
        }
    }
}
enum Units<'a> {
    Lines { body: &'a str, starts: &'a [usize], at: usize },
    Held(std::slice::Iter<'a, Region>),
}
impl Iterator for Units<'_> {
    type Item = Region;
    fn next(&mut self) -> Option<Region> {
        match self {
            Units::Lines { body, starts, at } => {
                let from = *starts.get(*at)?;
                let to = line_end(body, starts, *at);
                *at += 1;
                Some(Region { from, to })
            }
            Units::Held(rest) => rest.next().copied(),
        }
    }
}
fn slot(unit: Unit) -> usize {
    match unit {
        Unit::Line => 0,
        Unit::Block => 1,
        Unit::Section => 2,
        Unit::Task => 3,
        Unit::TaskTodo => 4,
        Unit::TaskDone => 5,
    }
}
const UNITS: usize = 6;
fn fold_char(one: char) -> char {
    if one.is_ascii() {
        return one.to_ascii_lowercase();
    }
    let mut lower = one.to_lowercase();
    match (lower.next(), lower.next()) {
        (Some(only), None) => only,
        _ => one,
    }
}
pub(crate) fn fold(text: &str) -> String {
    text.chars().map(fold_char).collect()
}
pub(crate) struct Folded {
    pub(crate) text: String,
    capitals: bool,
}
impl Folded {
    pub(crate) fn of(seen: &str) -> Self {
        if seen.is_ascii() {
            return Self { text: seen.to_ascii_lowercase(), capitals: false };
        }
        let mut capitals = false;
        let in_place = |one: char| {
            let lower = fold_char(one);
            let fits = lower.len_utf8() == one.len_utf8();
            capitals |= !fits;
            if fits {
                lower
            } else {
                one
            }
        };
        let text = seen.chars().map(in_place).collect();
        Self { text, capitals }
    }
    pub(crate) fn find(&self, letter: char, from: usize, to: usize) -> Option<usize> {
        let region = self.text.get(from..to)?;
        let found = if self.capitals {
            region.find(|one| fold_char(one) == letter)
        } else {
            region.find(letter)
        };
        found.map(|at| from + at)
    }
    fn literals(&self, needle: &str, region: Region) -> Vec<Span> {
        if !self.capitals {
            return literals(&self.text, needle, region);
        }
        spans_of(&self.text, region, |rest| {
            rest.char_indices().find_map(|(at, _)| {
                let mut said = rest.get(at..)?.chars();
                let all = needle.chars().all(|one| said.next().map(fold_char) == Some(one));
                all.then(|| (at, rest.len() - said.as_str().len()))
            })
        })
    }
}
fn line_starts(body: &str) -> Vec<usize> {
    let mut starts = vec![0];
    starts.extend(body.match_indices('\n').map(|(at, _)| at + 1));
    starts
}
fn line_at(starts: &[usize], offset: usize) -> usize {
    starts.partition_point(|start| *start <= offset).saturating_sub(1)
}
fn line_end(body: &str, starts: &[usize], index: usize) -> usize {
    let Some(&next) = starts.get(index + 1) else {
        return body.len();
    };
    let start = starts.get(index).copied().unwrap_or(0);
    if next >= start + 2 && body.as_bytes().get(next - 2) == Some(&b'\r') {
        next - 2
    } else {
        next - 1
    }
}
fn units_in(body: &str, starts: &[usize], unit: Unit) -> Vec<Region> {
    let end_of = |index: usize| line_end(body, starts, index);
    let mut code = CodeBlocks::default();
    if matches!(unit, Unit::Task | Unit::TaskTodo | Unit::TaskDone) {
        let tasks = starts.iter().enumerate().filter_map(|(index, &start)| {
            let to = end_of(index);
            let text = body.get(start..to).unwrap_or_default();
            let task = (code.line(text) == CodeLine::Words).then(|| task_at(text)).flatten()?;
            let other = if task.done { Unit::TaskTodo } else { Unit::TaskDone };
            (unit != other).then_some(Region { from: start + task.marker, to })
        });
        return tasks.collect();
    }
    let sectioned = matches!(unit, Unit::Section);
    let mut out = Vec::new();
    let mut open: Option<usize> = None;
    for (index, &start) in starts.iter().enumerate() {
        let text = body.get(start..end_of(index)).unwrap_or_default();
        let previous = if index == 0 { start } else { end_of(index - 1) };
        let breaks = if sectioned {
            code.line(text) == CodeLine::Words && heading(text)
        } else {
            text.trim_matches(blank).is_empty()
        };
        if breaks {
            if let Some(from) = open.take() {
                out.push(Region { from, to: previous });
            }
            if sectioned {
                open = Some(start);
            }
        } else if open.is_none() {
            open = Some(start);
        }
    }
    if let Some(from) = open {
        out.push(Region { from, to: body.len() });
    }
    out
}
fn front_matter(body: &str) -> HashMap<String, Vec<String>> {
    let mut out = HashMap::new();
    let Some(block) = front_matter_block(body) else {
        return out;
    };
    for line in crate::front_matter::key_lines(body, &block) {
        if !line.name.is_empty() {
            out.entry(line.name.to_lowercase()).or_insert_with(|| line.items());
        }
    }
    out
}
fn literals(hay: &str, needle: &str, region: Region) -> Vec<Span> {
    spans_of(hay, region, |rest| rest.find(needle).map(|at| (at, at + needle.len())))
}
fn spans_of(hay: &str, region: Region, next: impl Fn(&str) -> Option<(usize, usize)>) -> Vec<Span> {
    let mut out = Vec::new();
    let mut at = region.from;
    while let Some((from, to)) = hay.get(at..region.to).and_then(&next) {
        if from == to {
            break;
        }
        out.push(Span { from: at + from, to: at + to });
        at += to;
    }
    out
}
fn patterned(pattern: &Pattern, body: &str, region: Region, budget: &Budget) -> Vec<Span> {
    let text = body.get(region.from..region.to).unwrap_or_default();
    let found = pattern.spans(text, budget).into_iter().filter(|hit| !hit.is_empty());
    found.map(|hit| Span { from: region.from + hit.start, to: region.from + hit.end }).collect()
}
fn clip(one: Region, other: Region) -> Option<Region> {
    let from = one.from.max(other.from);
    let to = one.to.min(other.to);
    (from <= to).then_some(Region { from, to })
}
pub(crate) fn utf16_at(text: &str, byte: usize) -> usize {
    text.get(..byte).unwrap_or_default().chars().map(char::len_utf16).sum()
}
#[derive(Serialize, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Ended {
    Whole,
    Unread,
    Slow,
}
pub struct Matcher {
    root: Term,
    needs: Needs,
    ended: Cell<Ended>,
    turn: Turn,
}
impl Matcher {
    #[must_use]
    pub fn new(query: Query) -> Self {
        Self::in_turn(query, Turn::default())
    }
    #[must_use]
    pub fn in_turn(query: Query, turn: Turn) -> Self {
        let mut needs = Needs::default();
        let root = compile(query, &mut needs);
        let ended = if needs.refused { Ended::Slow } else { Ended::Whole };
        Self { root, needs, ended: Cell::new(ended), turn }
    }
    #[must_use]
    pub fn ended(&self) -> Ended {
        self.ended.get()
    }
    #[must_use]
    pub fn hits(&self, note: &Note, most: usize) -> Vec<Hit> {
        if most == 0 {
            return Vec::new();
        }
        let facts = self.facts(note.seen());
        let whole = Region { from: 0, to: note.body.len() };
        let spans = walk(&self.root, note, &facts, whole);
        if facts.budget.left.get() == 0 {
            self.ended.set(Ended::Slow);
        }
        let Found::Yes(mut spans) = spans else {
            return Vec::new();
        };
        if spans.is_empty() {
            let past = past_front_matter(&note.body, facts.starts());
            let line = (past..facts.starts().len())
                .find(|&index| {
                    !line_text(&note.body, facts.starts(), index).trim_matches(blank).is_empty()
                })
                .unwrap_or(0);
            return vec![row(note, facts.starts(), line, &[])];
        }
        spans.sort_by_key(|span| span.from);
        let mut out: Vec<Hit> = Vec::new();
        let mut current: Vec<Span> = Vec::new();
        let mut at: Option<usize> = None;
        for span in spans {
            let line = line_at(facts.starts(), span.from);
            if at != Some(line) {
                if let Some(previous) = at {
                    out.push(row(note, facts.starts(), previous, &current));
                    if out.len() >= most {
                        return out;
                    }
                }
                current = Vec::new();
                at = Some(line);
            }
            current.push(span);
        }
        if let Some(previous) = at {
            out.push(row(note, facts.starts(), previous, &current));
        }
        out.truncate(most);
        out
    }
    fn facts<'a>(&self, body: &'a str) -> Facts<'a> {
        let wanted = self.needs.units.iter().any(|one| *one);
        let starts = if wanted { OnceCell::from(line_starts(body)) } else { OnceCell::new() };
        let unit_of = |unit: Unit| {
            if self.needs.units[slot(unit)] && !matches!(unit, Unit::Line) {
                units_in(body, starts.get().map_or(&[][..], Vec::as_slice), unit)
            } else {
                Vec::new()
            }
        };
        let units = [
            unit_of(Unit::Line),
            unit_of(Unit::Block),
            unit_of(Unit::Section),
            unit_of(Unit::Task),
            unit_of(Unit::TaskTodo),
            unit_of(Unit::TaskDone),
        ];
        Facts {
            body,
            tags: if self.needs.tags {
                tags_in(body)
                    .iter()
                    .map(|tag| tag_path(tag.strip_prefix('#').unwrap_or(tag)))
                    .collect()
            } else {
                Vec::new()
            },
            front: if self.needs.front { front_matter(body) } else { HashMap::new() },
            units,
            starts,
            budget: Budget::new(budget_for(body.len()), &self.turn),
        }
    }
}
enum Found {
    No,
    Unsure,
    Yes(Vec<Span>),
}
impl Found {
    fn said(yes: bool) -> Found {
        if yes {
            Found::Yes(Vec::new())
        } else {
            Found::No
        }
    }
    fn at(spans: Vec<Span>) -> Found {
        if spans.is_empty() {
            Found::No
        } else {
            Found::Yes(spans)
        }
    }
    fn or(self, other: Found) -> Found {
        match (self, other) {
            (Found::Yes(mut spans), Found::Yes(mut more)) => {
                spans.append(&mut more);
                Found::Yes(spans)
            }
            (Found::Yes(spans), _) | (_, Found::Yes(spans)) => Found::Yes(spans),
            (Found::Unsure, _) | (_, Found::Unsure) => Found::Unsure,
            (Found::No, Found::No) => Found::No,
        }
    }
    fn and(self, other: Found) -> Found {
        match (self, other) {
            (Found::No, _) | (_, Found::No) => Found::No,
            (Found::Unsure, _) | (_, Found::Unsure) => Found::Unsure,
            (Found::Yes(mut spans), Found::Yes(mut more)) => {
                spans.append(&mut more);
                Found::Yes(spans)
            }
        }
    }
    fn not(self) -> Found {
        match self {
            Found::No => Found::Yes(Vec::new()),
            Found::Unsure => Found::Unsure,
            Found::Yes(_) => Found::No,
        }
    }
}
fn walk(term: &Term, note: &Note, facts: &Facts, region: Region) -> Found {
    match term {
        Term::All(of) => {
            let mut out = Found::Yes(Vec::new());
            for one in of {
                out = out.and(walk(one, note, facts, region));
                if matches!(out, Found::No) {
                    break;
                }
            }
            out
        }
        Term::Any(of) => {
            of.iter().fold(Found::No, |out, one| out.or(walk(one, note, facts, region)))
        }
        Term::Not(of) => walk(of, note, facts, region).not(),
        Term::Text { needle, folded, body } => {
            let words = if *body { words_in(&note.body) } else { 0 };
            let Some(within) = clip(Region { from: words, to: note.body.len() }, region) else {
                return Found::No;
            };
            let mut spans = if *folded {
                note.folded().literals(needle, within)
            } else {
                literals(note.seen(), needle, within)
            };
            spans.retain(|span| !note.touches(span));
            Found::at(spans)
        }
        Term::Regex(None) => Found::Unsure,
        Term::Regex(Some(pattern)) => {
            let mut spans = patterned(pattern, note.seen(), region, &facts.budget);
            if spans.iter().any(|span| note.touches(span)) {
                spans = patterned(pattern, &note.body, region, &facts.budget);
                spans.retain(|span| !note.cuts(span));
            }
            if spans.is_empty() && facts.budget.left.get() == 0 {
                Found::Unsure
            } else {
                Found::at(spans)
            }
        }
        Term::Path { needle, folded } => Found::said(holds(&note.relative, needle, *folded)),
        Term::File { needle, folded } => Found::said(holds(&note.name, needle, *folded)),
        Term::Tag(wanted) => {
            Found::said(facts.tags.iter().any(|tag| tag == wanted || under(tag, wanted)))
        }
        Term::Property { name, value, compare, upto } => {
            let held = facts.front.get(name);
            Found::said(match (compare, held, value) {
                (Compare::Null, held, _) => {
                    held.is_none_or(|all| all.iter().all(|one| says_null(one)))
                }
                (_, None, _) => false,
                (_, Some(_), None) => true,
                (_, Some(held), Some(wanted)) => {
                    held.iter().any(|one| held_against(one, wanted, *compare, upto.as_deref()))
                }
            })
        }
        Term::Scope { unit, of, bare } => {
            let within = facts.units_of(*unit).filter_map(|one| clip(one, region));
            within.fold(Found::No, |out, within| {
                out.or(match walk(of, note, facts, within) {
                    Found::Yes(_) if *bare => {
                        Found::Yes(vec![Span { from: within.from, to: within.from }])
                    }
                    found => found,
                })
            })
        }
    }
}
fn tag_path(tag: &str) -> String {
    tag.to_lowercase()
        .split('/')
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}
fn under(tag: &str, parent: &str) -> bool {
    tag.starts_with(parent) && tag.as_bytes().get(parent.len()) == Some(&b'/')
}
fn words_in(body: &str) -> usize {
    front_matter_block(body).map_or(0, |block| (block.end + 1).min(body.len()))
}
fn past_front_matter(body: &str, starts: &[usize]) -> usize {
    let Some(block) = front_matter_block(body) else {
        return 0;
    };
    starts.iter().position(|&start| start > block.close).unwrap_or(starts.len())
}
fn a_number(said: &str) -> bool {
    static NUMBER: Written = Written::new(|| written(r"^-?[0-9]+(?:\.[0-9]+)?$"));
    NUMBER.is_match(said)
}
fn wall_clock(said: &str) -> Option<&str> {
    static CLOCK: Written = Written::new(|| {
        written(concat!(
            "^(?:([0-9]{4}-[0-9]{2}-[0-9]{2})|",
            "([0-9]{4}-[0-9]{2}-[0-9]{2}[Tt ][0-9]{2}:[0-9]{2}(?::[0-9]{2})?)",
            r"(?:\.[0-9]+)?(?:[Zz]|[+-][0-9]{2}:?[0-9]{2})?)$",
        ))
    });
    Some(CLOCK.captures(said)?.iter().flatten().nth(1)?.as_str())
}
fn says_null(value: &str) -> bool {
    matches!(value.trim_matches(blank), "" | "~" | "null" | "Null" | "NULL")
}
fn order(value: &str, asked: &str) -> Ordering {
    let one = value.trim_matches(blank);
    let other = asked.trim_matches(blank);
    if a_number(one) && a_number(other) {
        let here: f64 = one.parse().unwrap_or(f64::NAN);
        let there: f64 = other.parse().unwrap_or(f64::NAN);
        return here.partial_cmp(&there).unwrap_or(Ordering::Equal);
    }
    if let (Some(here), Some(there)) = (wall_clock(one), wall_clock(other)) {
        let shared = here.len().min(there.len());
        let even = |said: &str| Some(said.get(..shared)?.replacen([' ', 't'], "T", 1));
        return even(here).cmp(&even(there));
    }
    one.to_lowercase().cmp(&other.to_lowercase())
}
fn alike(value: &str, asked: &str) -> bool {
    let one = value.trim_matches(blank);
    let other = asked.trim_matches(blank);
    let measured = (a_number(one) && a_number(other))
        || (wall_clock(one).is_some() && wall_clock(other).is_some());
    if measured {
        order(one, other) == Ordering::Equal
    } else {
        one.to_lowercase() == other.to_lowercase()
    }
}
fn held_against(value: &str, asked: &str, compare: Compare, upto: Option<&str>) -> bool {
    let ordered = !matches!(compare, Compare::Has | Compare::Is);
    if ordered && says_null(value) {
        return false;
    }
    match compare {
        Compare::Has => holds(value, &asked.to_lowercase(), true),
        Compare::Is => alike(value, asked),
        Compare::Lt => order(value, asked) == Ordering::Less,
        Compare::Lte => order(value, asked) != Ordering::Greater,
        Compare::Gt => order(value, asked) == Ordering::Greater,
        Compare::Gte => order(value, asked) != Ordering::Less,
        Compare::Range => {
            order(value, asked) != Ordering::Less
                && order(value, upto.unwrap_or(asked)) != Ordering::Greater
        }
        Compare::Null => false,
    }
}
fn holds(hay: &str, needle: &str, folded: bool) -> bool {
    if folded {
        hay.to_lowercase().contains(needle)
    } else {
        hay.contains(needle)
    }
}
fn line_text<'a>(body: &'a str, starts: &[usize], line: usize) -> &'a str {
    let from = starts.get(line).copied().unwrap_or_default();
    let to = starts.get(line + 1).map_or(body.len(), |next| next - 1);
    body.get(from..to).unwrap_or_default()
}
fn row(note: &Note, starts: &[usize], line: usize, spans: &[Span]) -> Hit {
    let from = starts.get(line).copied().unwrap_or_default();
    let raw = line_text(&note.body, starts, line);
    let lead = raw.len() - raw.trim_start_matches(blank).len();
    let trimmed = raw.trim_matches(blank);
    let text: String = trimmed.chars().take(LINE).collect();
    let mut ranges = Vec::new();
    for span in spans {
        let start = span.from.saturating_sub(from + lead);
        let end = span.to.saturating_sub(from + lead).min(text.len());
        if start < end {
            ranges.push(Range { from: utf16_at(&text, start), to: utf16_at(&text, end) });
        }
    }
    Hit {
        path: note.path.to_string(),
        name: note.name.to_string(),
        line,
        text,
        ranges,
        bare: !spans.iter().any(|span| span.from < span.to),
    }
}
fn needle(text: &str, folded: bool, fold: fn(&str) -> String) -> String {
    let text = composed(text);
    if folded {
        fold(&text)
    } else {
        text.into_owned()
    }
}
fn compile(query: Query, needs: &mut Needs) -> Term {
    match query {
        Query::All { of } => Term::All(of.into_iter().map(|one| compile(one, needs)).collect()),
        Query::Any { of } => Term::Any(of.into_iter().map(|one| compile(one, needs)).collect()),
        Query::Not { of } => Term::Not(Box::new(compile(*of, needs))),
        Query::Text { text, fold: folded } => {
            Term::Text { needle: needle(&text, folded, fold), folded, body: false }
        }
        Query::Content { text, fold: folded } => {
            Term::Text { needle: needle(&text, folded, fold), folded, body: true }
        }
        Query::Regex { source, fold, refused } => {
            let made = if refused { None } else { Pattern::compile(&composed(&source), fold) };
            needs.refused |= made.is_none();
            Term::Regex(made)
        }
        Query::Path { text, fold: folded } => {
            Term::Path { needle: needle(&text, folded, str::to_lowercase), folded }
        }
        Query::File { text, fold: folded } => {
            Term::File { needle: needle(&text, folded, str::to_lowercase), folded }
        }
        Query::Tag { tag } => {
            needs.tags = true;
            Term::Tag(tag_path(&composed(&tag)))
        }
        Query::Property { name, value, compare, upto } => {
            needs.front = true;
            let said = |one: String| composed(&one).into_owned();
            Term::Property {
                name: composed(&name).to_lowercase(),
                value: value.map(said),
                compare,
                upto: upto.map(said),
            }
        }
        Query::Scope { unit, of } => {
            needs.units[slot(unit)] = true;
            let bare = matches!(&*of, Query::All { of } if of.is_empty());
            Term::Scope { unit, of: Box::new(compile(*of, needs)), bare }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::{line_at, line_starts, Ended, Matcher, Note};
    use crate::query::Query;

    const NOTE: &str = "---\nstatus: done\nproject: Orden\n---\n\n# Meeting notes #work/2026\n\nAlpha met Beta on Monday.\nGamma was away.\n\n## Later\n\nBeta wrote it up. #done\n\n```\n#notatag\n```\n";
    const CLOSE: &str = "alpha here\nbeta there\n\nalpha and beta\n";
    fn matcher(json: &str) -> Matcher {
        let query: Query = serde_json::from_str(json).expect("a query the app could have sent");
        Matcher::new(query)
    }
    fn note(body: &str) -> Note<'_> {
        Note::new("/space/Work/Meeting.md", "Work/Meeting.md", "Meeting.md", body)
    }
    #[test]
    fn a_search_that_ran_out_of_steps_in_one_note_did_not_end_whole() {
        let costly = matcher(r#"{"kind":"regex","source":"a{0,999}!","fold":false}"#);
        assert!(costly.hits(&note("a short one"), 50).is_empty());
        assert_eq!(costly.ended(), Ended::Whole);
        assert!(costly.hits(&note(&"a".repeat(300_000)), 50).is_empty());
        assert_eq!(costly.hits(&note("aa!"), 50).len(), 1);
        assert_eq!(costly.ended(), Ended::Slow);
    }
    #[test]
    fn a_note_folds_itself_once() {
        let note = note("The Quarter Plan");
        assert_eq!(note.folded().text, "the quarter plan");
        assert!(std::ptr::eq(note.folded(), note.folded()));
    }
    fn answers(json: &str, body: &str) -> bool {
        !matcher(json).hits(&note(body), 50).is_empty()
    }
    fn lines(json: &str, body: &str) -> Vec<String> {
        matcher(json).hits(&note(body), 50).into_iter().map(|hit| hit.text).collect()
    }
    fn marked(json: &str, body: &str) -> Vec<String> {
        matcher(json)
            .hits(&note(body), 50)
            .into_iter()
            .flat_map(|hit| {
                let units: Vec<u16> = hit.text.encode_utf16().collect();
                hit.ranges
                    .into_iter()
                    .map(|range| {
                        String::from_utf16_lossy(
                            units.get(range.from..range.to).unwrap_or_default(),
                        )
                    })
                    .collect::<Vec<String>>()
            })
            .collect()
    }
    fn text(word: &str) -> String {
        format!(r#"{{"kind":"text","text":"{word}","fold":true}}"#)
    }
    fn exact(word: &str) -> String {
        format!(r#"{{"kind":"text","text":"{word}","fold":false}}"#)
    }
    fn content(word: &str) -> String {
        format!(r#"{{"kind":"content","text":"{word}","fold":true}}"#)
    }
    fn all(parts: &[String]) -> String {
        format!(r#"{{"kind":"all","of":[{}]}}"#, parts.join(","))
    }
    fn any(parts: &[String]) -> String {
        format!(r#"{{"kind":"any","of":[{}]}}"#, parts.join(","))
    }
    fn without(part: &str) -> String {
        format!(r#"{{"kind":"not","of":{part}}}"#)
    }
    fn scope(unit: &str, part: &str) -> String {
        format!(r#"{{"kind":"scope","unit":"{unit}","of":{part}}}"#)
    }
    fn pattern(source: &str, fold: bool) -> String {
        format!(r#"{{"kind":"regex","source":"{source}","fold":{fold}}}"#)
    }
    #[test]
    fn a_pattern_that_was_not_searched_decides_no_note_alone() {
        let refused = r#"{"kind":"regex","source":"(\\d+\\.?)+","fold":false,"refused":true}"#;
        let shipped = "Version 1.2.3 shipped";
        assert!(answers(&pattern(r"(\\d+\\.?)+", false), shipped));
        for (query, found) in [
            (refused.to_owned(), false),
            (without(refused), false),
            (without(&without(refused)), false),
            (without(&scope("line", refused)), false),
            (all(&[text("shipped"), without(refused)]), false),
            (without(&all(&[text("gone"), refused.to_owned()])), true),
            (any(&[refused.to_owned(), text("shipped")]), true),
        ] {
            let matcher = matcher(&query);
            assert_eq!(!matcher.hits(&note(shipped), 50).is_empty(), found, "{query}");
            assert_eq!(matcher.ended(), Ended::Slow, "{query}");
        }
    }
    #[test]
    fn both_matchers_read_a_picture_and_a_long_line_by_the_one_table() {
        let table: Vec<(serde_json::Value, String, bool)> = serde_json::from_str(include_str!(
            "../../../../../../packages/scan/src/search/match-table.json"
        ))
        .expect("the table parses");
        let data = "iVBORw0KGgo".repeat(200_000);
        let picture = format!("- [ ] ![a](data:image/png;base64,{data}) mail me@example.com\n");
        let long = format!("{}foo bar", "foo bar ".repeat(300));
        for (query, body, found) in table {
            let matcher = matcher(&query.to_string());
            let body = body.replace("PICTURE", &picture).replace("LONG", &long);
            let hits = matcher.hits(&note(&body), 50);
            assert_eq!(!hits.is_empty(), found, "{query}");
            assert_eq!(matcher.ended(), Ended::Whole, "{query}");
            assert!(hits.iter().all(|hit| !hit.text.contains("  ")), "shown as written");
        }
    }
    #[test]
    fn a_section_and_a_task_stop_at_nothing_inside_a_code_fence() {
        let body = "# One\nalpha\n```sh\n# comment\n```\nbeta\n";
        assert!(answers(&scope("section", &all(&[text("alpha"), text("beta")])), body));
        assert!(!answers(&scope("section", &all(&[text("alpha"), text("gamma")])), body));
        let body = "```\n- [ ] not a task\n```\n- [ ] a task\n";
        assert_eq!(lines(&scope("task", &text("task")), body), ["- [ ] a task"]);
    }
    #[test]
    fn a_line_is_shown_without_the_marks_the_web_trims_off_it() {
        assert_eq!(lines(&text("alpha"), "\u{feff}alpha one\n"), vec!["alpha one"]);
        assert_eq!(lines(&text("alpha"), "\u{85}alpha\u{a0}\n"), vec!["\u{85}alpha"]);
    }
    #[test]
    fn words_match_anywhere_folded_in_any_order_one_row_per_line() {
        assert!(answers(&text("alpha"), NOTE));
        assert!(answers(&text("ALPHA"), NOTE));
        assert!(!answers(&text("zeta"), NOTE));
        assert!(answers(&all(&[text("alpha"), text("gamma")]), NOTE));
        assert!(answers(&all(&[text("gamma"), text("alpha")]), NOTE));
        assert!(!answers(&all(&[text("alpha"), text("zeta")]), NOTE));
        assert_eq!(lines(&text("gamma"), NOTE), ["Gamma was away."]);
        assert_eq!(marked(&text("gamma"), NOTE), ["Gamma"]);
        assert_eq!(
            lines(&text("beta"), NOTE),
            ["Alpha met Beta on Monday.", "Beta wrote it up. #done"]
        );
        assert!(answers(&text("met Beta"), NOTE));
        assert!(!answers(&text("Beta met"), NOTE));
        assert!(answers(&text("ALPHA"), NOTE));
        assert!(!answers(&exact("ALPHA"), NOTE));
        assert!(answers(&exact("Alpha"), NOTE));
        let path = |one: &str| format!(r#"{{"kind":"path","text":"{one}","fold":true}}"#);
        assert!(answers(&path("Work/"), NOTE));
        assert!(answers(&path("work/"), NOTE));
        assert!(!answers(&path("Drafts/"), NOTE));
    }
    #[test]
    fn excluding_turns_a_match_into_a_miss() {
        assert!(!answers(&all(&[text("alpha"), without(&text("gamma"))]), NOTE));
        assert!(answers(&all(&[text("alpha"), without(&text("zeta"))]), NOTE));
        assert!(answers(&without(&text("zeta")), NOTE));
        assert!(!answers(&without(&text("alpha")), NOTE));
    }
    #[test]
    fn or_takes_either_side() {
        assert!(answers(&any(&[text("zeta"), text("gamma")]), NOTE));
        assert!(!answers(&any(&[text("zeta"), text("omega")]), NOTE));
        assert_eq!(lines(&any(&[text("gamma"), text("zeta")]), NOTE), ["Gamma was away."]);
    }
    #[test]
    fn file_reads_the_note_name_and_shows_a_line_it_never_says() {
        let file = |one: &str| format!(r#"{{"kind":"file","text":"{one}","fold":true}}"#);
        assert!(answers(&file("Meeting"), NOTE));
        assert!(!answers(&file("Agenda"), NOTE));
        assert_eq!(lines(&file("Meeting"), NOTE), ["# Meeting notes #work/2026"]);
        assert!(marked(&file("Meeting"), NOTE).is_empty());
        assert_eq!(lines(&file("Meeting"), "\nthe first words\n"), ["the first words"]);
        assert_eq!(lines(&file("Meeting"), "---\nstatus: done\n"), ["---"]);
    }
    #[test]
    fn content_asks_the_notes_own_words_and_not_its_front_matter() {
        assert!(answers(&text("orden"), NOTE));
        assert!(!answers(&content("orden"), NOTE));
        assert!(answers(&text("status"), NOTE));
        assert!(!answers(&content("status"), NOTE));
        assert!(answers(&content("alpha"), NOTE));
        assert!(answers(&content("alpha"), CLOSE));
        assert!(answers(&content("status"), "---\nstatus: done\n"));
    }
    #[test]
    fn content_brings_back_the_line_folded_like_any_other_word() {
        assert_eq!(lines(&content("GAMMA"), NOTE), ["Gamma was away."]);
        assert_eq!(marked(&content("gamma"), NOTE), ["Gamma"]);
        assert!(answers(r#"{"kind":"content","text":"Alpha","fold":false}"#, NOTE));
        assert!(!answers(r#"{"kind":"content","text":"alpha","fold":false}"#, NOTE));
    }
    #[test]
    fn a_tag_matches_itself_and_its_children() {
        let tag = |one: &str| format!(r#"{{"kind":"tag","tag":"{one}"}}"#);
        assert!(answers(&tag("done"), NOTE));
        assert!(!answers(&tag("missing"), NOTE));
        assert!(answers(&tag("work"), NOTE));
        assert!(answers(&tag("work/2026"), NOTE));
        assert!(!answers(&tag("work/2025"), NOTE));
        assert!(!answers(&tag("notatag"), NOTE));
        assert!(!answers(&tag("meeting"), NOTE));
        let tag = |one: &str| format!(r#"{{"kind":"tag","tag":"{one}"}}"#);
        assert!(answers(&tag("a/b"), "see #a//b here\n"));
        assert!(answers(&tag("a"), "see #a//b here\n"));
        assert!(answers(&tag("a//b"), "see #a/b here\n"));
    }
    #[test]
    fn front_matter_answers_for_a_key_and_for_what_it_says() {
        let key = |one: &str| format!(r#"{{"kind":"property","name":"{one}","value":null}}"#);
        let pair = |one: &str, said: &str| {
            format!(r#"{{"kind":"property","name":"{one}","value":"{said}"}}"#)
        };
        assert!(answers(&key("status"), NOTE));
        assert!(!answers(&key("due"), NOTE));
        assert!(answers(&pair("status", "done"), NOTE));
        assert!(!answers(&pair("status", "open"), NOTE));
        assert!(!answers(&key("later"), NOTE));
        assert!(!answers(&key("status"), "status: done\n"));
    }
    #[test]
    fn front_matter_answers_for_every_member_of_a_list_and_a_value_however_written() {
        let pair = |one: &str, said: &str, compare: &str| {
            format!(
                r#"{{"kind":"property","name":"{one}","value":"{said}","compare":"{compare}"}}"#
            )
        };
        let missing = |one: &str| {
            format!(r#"{{"kind":"property","name":"{one}","value":null,"compare":"null"}}"#)
        };
        let listed = "---\nauthors:\n  - Herbert\n  - Ursula\ntags: [a, b] # old\n---\n\nWords.\n";
        assert!(answers(&pair("authors", "herbert", "has"), listed));
        assert!(answers(&pair("authors", "Ursula", "is"), listed));
        assert!(!answers(&pair("authors", "Frank", "has"), listed));
        assert!(answers(&pair("tags", "a", "is"), listed));
        assert!(answers(&pair("tags", "b", "is"), listed));
        assert!(!answers(&pair("tags", "old", "has"), listed));
        assert!(!answers(&missing("authors"), listed));
        let quoted = "---\nstatus: \"done\"\nnext: done # soon\nempty:\n---\n";
        assert!(answers(&pair("status", "done", "is"), quoted));
        assert!(answers(&pair("next", "done", "is"), quoted));
        assert!(answers(&missing("empty"), quoted));
    }
    #[test]
    fn front_matter_keys_and_lists_are_read_as_the_web_search_reads_them() {
        let pair = |one: &str, said: &str, compare: &str| {
            format!(
                r#"{{"kind":"property","name":"{one}","value":"{said}","compare":"{compare}"}}"#
            )
        };
        let written = "---\n\"status\": done\nauthors: ['Doe, Jane', Other]\n---\n";
        assert!(answers(&pair("status", "done", "is"), written));
        assert!(answers(&pair("authors", "Doe, Jane", "is"), written));
        assert!(!answers(&pair("authors", "Jane'", "is"), written));
    }
    #[test]
    fn a_date_and_time_asked_for_is_held_against_one_written_with_a_space() {
        let pair = |said: &str, compare: &str| {
            format!(r#"{{"kind":"property","name":"due","value":"{said}","compare":"{compare}"}}"#)
        };
        let note = "---\ndue: 2024-01-01 11:00\n---\n";
        assert!(answers(&pair("2024-01-01T10:00", "gt"), note));
        assert!(!answers(&pair("2024-01-01T12:00", "gt"), note));
        assert!(answers(&pair("DUE", "has"), "---\ndue: Due soon\n---\n"));
    }
    #[test]
    fn a_bare_day_is_the_whole_of_that_day_against_a_time_written_on_it() {
        let pair = |said: &str, compare: &str| {
            format!(r#"{{"kind":"property","name":"due","value":"{said}","compare":"{compare}"}}"#)
        };
        let due = |said: &str| format!("---\ndue: {said}\n---\n\nWords.\n");
        assert!(answers(&pair("2026-11-15", "lte"), &due("2026-11-15 10:00")));
        assert!(answers(&pair("2026-11-15", "is"), &due("2026-11-15 10:00")));
        assert!(!answers(&pair("2026-11-15", "gt"), &due("2026-11-15 10:00")));
        assert!(answers(&pair("2026-11-16", "lt"), &due("2026-11-15T23:59")));
        assert!(answers(&pair("2026-11-15 10:00", "gte"), &due("2026-11-15")));
        assert!(answers(&pair("2026-11-15 10:00", "lt"), &due("2026-11-15T09:00:00Z")));
        assert!(answers(&pair("2026-11-15 10:00", "gt"), &due("2026-11-15t11:30:00.250+02:00")));
        assert!(!answers(&pair("2026-11-15 10:00", "lt"), &due("2026-11-15 10:30")));
        assert!(!answers(&pair("2026-11-15", "is"), &due("2026-11-15Z")));
        assert!(answers(&pair("5", "is"), "---\nn: 5.0\ndue: 5.0\n---\n"));
        assert!(!answers(&pair("5", "is"), "---\ndue: 50\n---\n"));
    }
    #[test]
    fn a_key_yaml_reads_as_null_holds_nothing() {
        let null = r#"{"kind":"property","name":"n","value":null,"compare":"null"}"#;
        for written in ["null", "Null", "NULL", "~"] {
            assert!(answers(null, &format!("---\nn: {written}\n---\n")));
        }
        assert!(!answers(null, "---\nn: nullable\n---\n"));
        let past = r#"{"kind":"property","name":"n","value":"2026-01-01","compare":"gt"}"#;
        assert!(!answers(past, "---\nn: null\n---\n"));
        let listed = r#"{"kind":"property","name":"tags","value":"b","compare":"has"}"#;
        assert!(answers(listed, "---\ntags:\n  - a\n  # later\n  - b\n---\n"));
    }
    #[test]
    fn a_block_nobody_closed_holds_no_keys() {
        const OPEN: &str = "---\nstatus: done\n\n# Plan\n";
        let key = |one: &str| format!(r#"{{"kind":"property","name":"{one}","value":null}}"#);
        let pair = |one: &str, said: &str| {
            format!(r#"{{"kind":"property","name":"{one}","value":"{said}"}}"#)
        };
        let file = |one: &str| format!(r#"{{"kind":"file","text":"{one}","fold":true}}"#);
        assert!(!answers(&key("status"), OPEN));
        assert!(!answers(&pair("status", "done"), OPEN));
        assert_eq!(lines(&file("Meeting"), OPEN), ["---"]);
    }
    #[test]
    fn front_matter_is_held_against_a_number_a_date_or_a_range() {
        const NUMBERS: &str =
            "---\nduration: 4\ndue: 2026-09-01\npages: 150\nstatus: done\nempty:\n---\n\nWords.\n";
        let held = |name: &str, said: &str, compare: &str| {
            format!(
                r#"{{"kind":"property","name":"{name}","value":"{said}","compare":"{compare}"}}"#
            )
        };
        let ranged = |name: &str, from: &str, to: &str| {
            format!(
                r#"{{"kind":"property","name":"{name}","value":"{from}","compare":"range","upto":"{to}"}}"#
            )
        };
        let missing = |name: &str| {
            format!(r#"{{"kind":"property","name":"{name}","value":null,"compare":"null"}}"#)
        };
        assert!(answers(&held("duration", "5", "lt"), NUMBERS));
        assert!(!answers(&held("duration", "4", "lt"), NUMBERS));
        assert!(answers(&held("duration", "4", "lte"), NUMBERS));
        assert!(answers(&held("duration", "3", "gt"), NUMBERS));
        assert!(!answers(&held("duration", "5", "gte"), NUMBERS));
        assert!(answers(&held("due", "2026-08-31", "gt"), NUMBERS));
        assert!(answers(&held("due", "2026-10-01", "lt"), NUMBERS));
        assert!(!answers(&held("due", "2026-09-02", "gt"), NUMBERS));
        assert!(answers(&ranged("pages", "100", "200"), NUMBERS));
        assert!(answers(&ranged("pages", "150", "150"), NUMBERS));
        assert!(!answers(&ranged("pages", "151", "200"), NUMBERS));
        assert!(answers(&held("status", "don", "has"), NUMBERS));
        assert!(!answers(&held("status", "don", "is"), NUMBERS));
        assert!(answers(&held("status", "done", "is"), NUMBERS));
        assert!(answers(&missing("missing"), NUMBERS));
        assert!(!answers(&missing("status"), NUMBERS));
        assert!(answers(&missing("empty"), NUMBERS));
        assert!(answers(&held("status", "a", "gt"), NUMBERS));
        assert!(!answers(&held("status", "z", "gt"), NUMBERS));
        assert!(!answers(&held("due", "5", "gt"), NUMBERS));
        assert!(answers(&held("due", "5", "lt"), NUMBERS));
    }
    #[test]
    fn a_task_is_a_unit_and_the_row_is_the_task() {
        const TASKS: &str = "# This week\n\n- [ ] write the plan\n- [x] read the paper\n- [ ] send the ledger\n    - [X] a nested one that is done\n- not a task at all\n";
        assert_eq!(
            lines(&scope("task", &text("plan")), TASKS),
            vec!["- [ ] write the plan".to_string()]
        );
        assert_eq!(
            lines(&scope("task-todo", &text("the")), TASKS),
            vec!["- [ ] write the plan".to_string(), "- [ ] send the ledger".to_string(),]
        );
        assert_eq!(
            lines(&scope("task-done", &text("the")), TASKS),
            vec!["- [x] read the paper".to_string()]
        );
        let bare = all(&[]);
        assert_eq!(
            lines(&scope("task-todo", &bare), TASKS),
            vec!["- [ ] write the plan".to_string(), "- [ ] send the ledger".to_string(),]
        );
        assert_eq!(lines(&scope("task", &bare), TASKS).len(), 4);
        assert_eq!(
            lines(&scope("task-done", &text("nested")), TASKS),
            vec!["- [X] a nested one that is done".to_string()]
        );
        assert!(!answers(&scope("task", &exact("not a task")), TASKS));
        assert!(!answers(&scope("task-done", &text("x")), TASKS));
        assert_eq!(
            lines(&scope("task", &all(&[text("write"), text("plan")])), TASKS),
            vec!["- [ ] write the plan".to_string()]
        );
        assert!(!answers(&scope("task", &all(&[text("write"), text("ledger")])), TASKS));
        assert!(!answers(&scope("task-todo", &bare), NOTE));
    }
    #[test]
    fn patterns_match_what_they_describe() {
        assert!(answers(&pattern("G[a-z]+a", false), NOTE));
        assert!(!answers(&pattern("Z[a-z]+a", false), NOTE));
        assert!(!answers(&pattern("gamma", false), NOTE));
        assert!(answers(&pattern("gamma", true), NOTE));
        assert_eq!(marked(&pattern("B[a-z]+a on", false), NOTE), ["Beta on"]);
        assert!(!answers(&pattern("([a-", false), NOTE));
        let body = "のnoteのanotherのnote\n";
        assert_eq!(marked(&pattern("note", false), body), ["note", "note"]);
        assert_eq!(marked(&pattern("の.", false), body), ["のn", "のa", "のn"]);
        let body = "a done\r\nb\r\n";
        assert!(answers(&scope("line", &pattern("done$", false)), body));
        assert!(!answers(&scope("line", &pattern("b.$", false)), body));
    }
    #[test]
    fn a_pattern_finds_its_match_at_the_end_of_a_long_note() {
        let day = format!("{}\n", "the cat sat on the mat ".repeat(20));
        let body = format!("{}the zebra\n", day.repeat(400));
        for source in ["the.*zebra", "zebra(?!s)", r"[\\s\\S]{0,4}zebra", r"\\bzebra\\b"] {
            let query = pattern(source, false);
            assert_eq!(lines(&query, &body), ["the zebra"], "{source}");
            assert!(!answers(&without(&query), &body), "{source}");
        }
    }
    #[test]
    fn a_pattern_that_cannot_finish_never_counts_as_missing() {
        let body = format!("{}\n", "ab".repeat(28)).repeat(20);
        let hopeless = scope("line", &pattern(r"(a|b|ab)*\\1c", false));
        assert!(!answers(&hopeless, &body));
        assert!(!answers(&without(&hopeless), &body));
        assert!(answers(&any(&[hopeless, without(&text("zzz"))]), &body));
    }
    #[test]
    fn nearness_holds_terms_to_one_line_and_one_paragraph() {
        let line = scope("line", &all(&[text("alpha"), text("beta")]));
        assert!(answers(&line, CLOSE));
        assert_eq!(lines(&line, CLOSE), ["alpha and beta"]);
        assert!(!answers(&scope("line", &all(&[text("alpha"), text("there")])), CLOSE));
        assert!(answers(&scope("block", &all(&[text("alpha"), text("there")])), CLOSE));
        assert!(!answers(&scope("block", &all(&[text("there"), text("and")])), CLOSE));
    }
    #[test]
    fn nearness_holds_terms_to_one_section() {
        let body = "# One\n\nalpha\n\nbeta\n\n# Two\n\ngamma\n";
        let together = scope("section", &all(&[text("alpha"), text("beta")]));
        let apart = scope("section", &all(&[text("beta"), text("gamma")]));
        assert!(answers(&together, body));
        assert!(!answers(&apart, body));
        let before = "alpha beta\n\n# One\n\ngamma\n";
        assert!(answers(&together, before));
        assert!(!answers(&apart, before));
    }
    #[test]
    fn nearness_excludes_within_the_line_it_is_given() {
        let one = scope("line", &all(&[text("alpha"), without(&text("beta"))]));
        assert!(answers(&one, CLOSE));
        assert!(!answers(&one, "alpha beta\n"));
    }
    #[test]
    fn a_row_trims_the_line_and_moves_the_mark_with_it() {
        assert_eq!(lines(&text("beta"), "   indented Beta here\n"), ["indented Beta here"]);
        assert_eq!(marked(&text("beta"), "   indented Beta here\n"), ["Beta"]);
    }
    #[test]
    fn a_row_cuts_a_very_long_line_short() {
        let body = format!("{} beta\n", "x".repeat(400));
        let hits = matcher(&text("beta")).hits(&note(&body), 10);
        let first = hits.first().expect("a hit");
        assert_eq!(first.text.chars().count(), 200);
        assert!(first.ranges.is_empty());
    }
    #[test]
    fn a_row_with_no_words_to_replace_says_so() {
        let body = "- [ ] buy milk\n- [ ] call Ana\nmilk here\n";
        let shape = |json: &str| -> Vec<serde_json::Value> {
            matcher(json)
                .hits(&note(body), 50)
                .iter()
                .map(|hit| serde_json::to_value(hit).expect("a hit as JSON"))
                .map(|hit| serde_json::json!([hit["text"], hit.get("bare").cloned()]))
                .collect()
        };
        let task_todo = scope("task-todo", &all(&[]));
        assert_eq!(
            shape(&task_todo),
            [
                serde_json::json!(["- [ ] buy milk", true]),
                serde_json::json!(["- [ ] call Ana", true]),
            ]
        );
        assert_eq!(
            shape(&all(&[task_todo, text("milk")])),
            [
                serde_json::json!(["- [ ] buy milk", null]),
                serde_json::json!(["- [ ] call Ana", true]),
                serde_json::json!(["milk here", null]),
            ]
        );
        let path = r#"{"kind":"path","text":"Meeting","fold":true}"#;
        assert_eq!(shape(path), [serde_json::json!(["- [ ] buy milk", true])]);
        let long = format!("{} beta\n", "x".repeat(400));
        let hits = matcher(&text("beta")).hits(&note(&long), 10);
        assert!(!hits.first().expect("a hit").bare);
    }
    #[test]
    fn a_row_counts_marks_and_lines_the_way_the_app_does() {
        let hits = matcher(&text("gamma")).hits(&note(NOTE), 10);
        assert_eq!(hits.first().map(|hit| hit.line), Some(8));
        let many = "beta\n".repeat(20);
        assert_eq!(matcher(&text("beta")).hits(&note(&many), 3).len(), 3);
        let hits = matcher(&text("beta")).hits(&note("\u{1f600} beta\n"), 10);
        let first = hits.first().expect("a hit");
        assert_eq!(first.ranges.first().map(|range| range.from), Some(3));
        assert_eq!(line_starts("a\nbb\n\nc"), vec![0, 2, 5, 6]);
        let starts = line_starts("a\nbb\n\nc");
        assert_eq!(line_at(&starts, 0), 0);
        assert_eq!(line_at(&starts, 1), 0);
        assert_eq!(line_at(&starts, 2), 1);
        assert_eq!(line_at(&starts, 4), 1);
        assert_eq!(line_at(&starts, 5), 2);
        assert_eq!(line_at(&starts, 6), 3);
    }
}
