use std::collections::HashMap;
use std::io::Read;

use flate2::read::{GzDecoder, ZlibDecoder};

const OBJECT: char = '\u{fffc}';
const SOFT: char = '\u{2028}';
const TITLE: i32 = 0;
const HEADING: i32 = 1;
const SUBHEADING: i32 = 2;
const CODE: i32 = 4;
const DOTTED: i32 = 100;
const DASHED: i32 = 101;
const NUMBERED: i32 = 102;
const CHECKBOX: i32 = 103;
const BOLD: i32 = 1;
const ITALIC: i32 = 2;
const BOLD_ITALIC: i32 = 3;
const SUPER: i32 = 1;
const SUB: i32 = -1;
const STEP: &str = "  ";
const DEEPEST: u32 = 32;
const MOST_BYTES: u64 = 64 * 1024 * 1024;
#[derive(Default, PartialEq)]
struct Marks {
    weight: i32,
    underlined: bool,
    struck: bool,
    baseline: i32,
    emphasis: bool,
    link: Option<String>,
}
#[derive(Default)]
struct Run {
    length: usize,
    style: Option<i32>,
    indent: usize,
    done: bool,
    quote: bool,
    marks: Marks,
    attachment: Option<(String, String)>,
}
impl Run {
    fn listed(&self) -> bool {
        matches!(self.style, Some(DOTTED | DASHED | NUMBERED | CHECKBOX))
    }
}
#[derive(Default)]
pub struct Body {
    text: Vec<u16>,
    runs: Vec<Run>,
}
pub trait Parts {
    fn attachment(&mut self, id: &str, uti: &str) -> Option<String>;
}
pub fn decode(data: &[u8]) -> Option<Body> {
    let bytes = inflate(data)?;
    let note = document(&bytes).or_else(|| held(&bytes, 3))?;
    Some(note_of(note))
}
pub fn title(body: &Body) -> Option<String> {
    let text = String::from_utf16_lossy(&body.text).replace(OBJECT, "");
    let first = text.split(['\n', SOFT]).map(str::trim).find(|said| !said.is_empty());
    first.map(String::from)
}
pub fn markdown(body: &Body, parts: &mut dyn Parts) -> String {
    let mut out = String::new();
    let mut fenced = false;
    let mut counts: Vec<u32> = Vec::new();
    let plain = Run::default();
    let fence = fence_for(&body.text);
    for line in lines_of(body) {
        let run = line.pieces.first().map(|(run, _)| *run);
        let code = run.map_or(fenced, |one| one.style == Some(CODE));
        let run = run.unwrap_or(&plain);
        if code != fenced {
            out.push_str(&fence);
            fenced = code;
        }
        if !line.soft {
            counts.resize(if run.listed() { run.indent + 1 } else { 0 }, 0);
            if let Some(count) = counts.last_mut() {
                *count = if run.style == Some(NUMBERED) { *count + 1 } else { 0 };
            }
        }
        let words = line.pieces.iter().map(|(run, said)| match &run.attachment {
            Some((id, uti)) => parts.attachment(id, uti).unwrap_or_default(),
            None if fenced => said.replace(OBJECT, ""),
            None => marked(&run.marks, said),
        });
        let words: String = words.collect();
        if fenced {
            out.push_str(&words);
        } else {
            out.push_str(&prefix(run, line.soft, counts.last().copied().unwrap_or(0)));
            let said = words.trim_start_matches(|one: char| one.is_whitespace() && one != '\n');
            let first = line.pieces.iter().find(|(run, said)| {
                run.attachment.is_some() || !said.replace(OBJECT, "").trim().is_empty()
            });
            let worded = first.is_some_and(|(run, _)| run.attachment.is_none());
            out.push_str(&if worded { opened(said) } else { said.to_string() });
        }
        out.push('\n');
    }
    if fenced {
        out.push_str(&fence);
    }
    tidy(&out)
}
fn fence_for(text: &[u16]) -> String {
    let ticks = text.split(|one| *one != u16::from(b'`')).map(<[u16]>::len);
    format!("{}\n", "`".repeat(ticks.max().unwrap_or(0).max(2) + 1))
}
#[derive(Default)]
struct Line<'a> {
    pieces: Vec<(&'a Run, String)>,
    soft: bool,
}
fn lines_of(body: &Body) -> Vec<Line<'_>> {
    let mut lines = Vec::new();
    let mut line = Line::default();
    let mut rest = body.text.as_slice();
    for run in &body.runs {
        let (said, after) = rest.split_at(run.length.min(rest.len()));
        rest = after;
        for part in String::from_utf16_lossy(said).split_inclusive(['\n', SOFT]) {
            let words = part.trim_end_matches(['\n', SOFT]);
            match line.pieces.last_mut() {
                Some((held, said))
                    if held.attachment.is_none()
                        && run.attachment.is_none()
                        && held.marks == run.marks =>
                {
                    said.push_str(words);
                }
                _ if words.is_empty() => {}
                _ => line.pieces.push((run, words.to_string())),
            }
            if words.len() < part.len() {
                let next = Line { pieces: Vec::new(), soft: part.ends_with(SOFT) };
                lines.push(std::mem::replace(&mut line, next));
            }
        }
    }
    if !line.pieces.is_empty() {
        lines.push(line);
    }
    lines
}
fn prefix(run: &Run, soft: bool, counted: u32) -> String {
    let pad = STEP.repeat(run.indent);
    let quote = if run.quote { "> " } else { "" };
    match run.style {
        _ if soft => format!("{quote}{pad}{}", if run.listed() { STEP } else { "" }),
        Some(TITLE) => format!("{quote}# "),
        Some(HEADING) => format!("{quote}## "),
        Some(SUBHEADING) => format!("{quote}### "),
        Some(DOTTED | DASHED) => format!("{quote}{pad}- "),
        Some(NUMBERED) => format!("{quote}{pad}{counted}. "),
        Some(CHECKBOX) => format!("{quote}{pad}- [{}] ", if run.done { 'x' } else { ' ' }),
        _ => format!("{quote}{pad}"),
    }
}
fn marked(marks: &Marks, said: &str) -> String {
    let said = said.replace(OBJECT, "");
    let words = said.trim();
    if words.is_empty() {
        return said;
    }
    let (before, after) = said.split_once(words).unwrap_or_default();
    let weight = match marks.weight {
        BOLD => "**",
        ITALIC => "*",
        BOLD_ITALIC => "***",
        _ => "",
    };
    let struck = if marks.struck { "~~" } else { "" };
    let (under, end) = if marks.underlined { ("<u>", "</u>") } else { ("", "") };
    let raised = match marks.baseline {
        SUPER => "^",
        SUB => "~",
        _ => "",
    };
    let lit = if marks.emphasis { "==" } else { "" };
    let words = escaped(words);
    let mut words = format!("{raised}{under}{struck}{weight}{words}{weight}{struck}{end}{raised}");
    if let Some(link) = marks.link.as_ref().filter(|link| **link != words) {
        words = format!("[{words}]({})", destination(link));
    }
    format!("{before}{lit}{words}{lit}{after}")
}
fn escaped(words: &str) -> String {
    let word = |side: Option<char>| side.is_some_and(char::is_alphanumeric);
    let blank = |side: Option<char>| side.is_some_and(char::is_whitespace);
    let mut out = String::with_capacity(words.len());
    let mut before = None;
    let mut chars = words.chars();
    while let Some(one) = chars.next() {
        let after = chars.clone().next();
        let escape = match one {
            '\\' => after.is_none_or(|next| next.is_ascii_punctuation()),
            '_' => !(word(before) && word(after)),
            '*' | '$' => !(blank(before) && blank(after)),
            '=' => before == Some(one) || after == Some(one),
            '%' => before == Some(one),
            '~' | '^' => !blank(after),
            '<' => opens_tag(after),
            '&' => {
                let name = |next: char| next.is_ascii_alphanumeric() || next == '#';
                after.is_some_and(name) && chars.as_str().trim_start_matches(name).starts_with(';')
            }
            '[' | ']' | '`' => true,
            _ => false,
        };
        if escape {
            out.push('\\');
        }
        out.push(one);
        before = Some(one);
    }
    out
}
fn opened(words: &str) -> String {
    let ends = |rest: &str| rest.chars().next().is_none_or(char::is_whitespace);
    let title = words.trim_start_matches('#');
    let rest = words.trim_start_matches(|one: char| one.is_ascii_digit());
    let digits = words.strip_suffix(rest).unwrap_or_default();
    if !digits.is_empty() && rest.strip_prefix(['.', ')']).is_some_and(ends) {
        return format!("{digits}\\{rest}");
    }
    let block = ((1..=6).contains(&(words.len() - title.len())) && ends(title))
        || words.starts_with('>')
        || words.strip_prefix('-').is_some_and(|rest| ends(rest) || rest.starts_with('-'))
        || words.strip_prefix('+').is_some_and(ends);
    format!("{}{words}", if block { "\\" } else { "" })
}
pub fn opens_tag(next: Option<char>) -> bool {
    next.is_some_and(|next| next.is_ascii_alphabetic() || matches!(next, '/' | '!' | '?'))
}
pub fn as_words(words: &str) -> String {
    let mut out = String::with_capacity(words.len());
    let mut chars = words.chars().peekable();
    while let Some(one) = chars.next() {
        if one == '<' && opens_tag(chars.peek().copied()) {
            let slashes = out.len() - out.trim_end_matches('\\').len();
            out.extend(std::iter::repeat_n('\\', slashes + 1));
        }
        out.push(one);
    }
    out
}
pub fn destination(link: &str) -> String {
    if link.contains(|one: char| one.is_whitespace() || matches!(one, '(' | ')' | '<' | '>')) {
        let inside = link.replace('<', "%3C").replace('>', "%3E");
        return format!("<{inside}>");
    }
    link.to_string()
}
fn tidy(markdown: &str) -> String {
    let mut out = String::new();
    let mut blank = false;
    let mut fence: Option<usize> = None;
    for line in markdown.lines() {
        let ticks = line.len() - line.trim_start_matches('`').len();
        let ended = line.trim_end();
        let said = if fence.is_some() { line } else { ended };
        let empty = fence.is_none() && ended.is_empty();
        if !(blank && empty) {
            out.push_str(said);
            out.push('\n');
        }
        blank = empty;
        fence = match fence {
            Some(opened) if ticks >= opened && ended.len() == ticks => None,
            None if ticks >= 3 => Some(ticks),
            held => held,
        };
    }
    out.trim().to_string()
}
pub fn table(data: &[u8], parts: &mut dyn Parts) -> Option<String> {
    let bytes = inflate(data)?;
    let store = Store::of(&bytes)?;
    let mut maps = store.objects.iter().filter_map(|one| last(one, 13));
    let kind = |map: &[u8]| store.types.get(index(map, 1)?).copied();
    let root = maps.find(|map| kind(map) == Some(TABLE_TYPE))?;
    let (mut rows, mut columns, mut cells) = (None, None, None);
    for entry in blocks(root, 3) {
        let object = last(entry, 2).and_then(|id| store.object(id));
        match index(entry, 1).and_then(|at| store.keys.get(at)).copied() {
            Some(ROWS) => rows = object.and_then(|one| store.places(one)),
            Some(COLUMNS) => columns = object.and_then(|one| store.places(one)),
            Some(CELLS) => cells = object,
            _ => {}
        }
    }
    let ((rows, height), (columns, width)) = (rows?, columns?);
    if height == 0 || width == 0 {
        return None;
    }
    let mut grid = vec![vec![String::new(); width]; height];
    for (column, held) in pairs(last(cells?, 6)) {
        let across = store.target(column).and_then(|id| columns.get(id));
        let (Some(&across), Some(column)) = (across, store.object(held)) else {
            continue;
        };
        for (row, cell) in pairs(last(column, 6)) {
            let down = store.target(row).and_then(|id| rows.get(id));
            let body = store.object(cell).and_then(|one| last(one, 10));
            if let (Some(&down), Some(body)) = (down, body) {
                grid[down][across] = cell_words(&note_of(body), parts);
            }
        }
    }
    let mut lines: Vec<String> =
        grid.iter().map(|cells| format!("| {} |", cells.join(" | "))).collect();
    lines.insert(1, format!("|{}", " --- |".repeat(width)));
    Some(lines.join("\n"))
}
pub fn gallery(data: &[u8]) -> Vec<String> {
    let bytes = inflate(data).unwrap_or_default();
    let objects = blocks(document(&bytes).unwrap_or_default(), 3);
    let pages = objects.filter_map(|one| Some(text_of(last(first_id(one)?, 4)?)));
    pages.filter(|id| !id.is_empty()).collect()
}
const TABLE_TYPE: &[u8] = b"com.apple.notes.ICTable";
const ROWS: &[u8] = b"crRows";
const COLUMNS: &[u8] = b"crColumns";
const CELLS: &[u8] = b"cellColumns";
const MOST_CELLS: usize = 1024;
fn cell_words(body: &Body, parts: &mut dyn Parts) -> String {
    markdown(body, parts)
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("<br>")
        .replace('|', "\\|")
}
struct Store<'a> {
    objects: Vec<&'a [u8]>,
    keys: Vec<&'a [u8]>,
    types: Vec<&'a [u8]>,
    targets: Vec<Option<&'a [u8]>>,
}
impl<'a> Store<'a> {
    fn of(bytes: &'a [u8]) -> Option<Self> {
        let data = document(bytes)?;
        let [objects, keys, types, uuids] =
            [3, 4, 5, 6].map(|one| blocks(data, one).collect::<Vec<_>>());
        let target = |object: &&'a [u8]| uuids.get(index(first_id(object)?, 2)?).copied();
        let targets = objects.iter().map(target).collect();
        Some(Self { objects, keys, types, targets })
    }
    fn object(&self, id: &[u8]) -> Option<&'a [u8]> {
        self.objects.get(index(id, 6)?).copied()
    }
    fn target(&self, id: &[u8]) -> Option<&'a [u8]> {
        self.targets.get(index(id, 6)?).copied().flatten()
    }
    fn places(&self, object: &[u8]) -> Option<(HashMap<&'a [u8], usize>, usize)> {
        let orderings = || blocks(object, 16).filter_map(|one| held(one, 1));
        let arrays = orderings().filter_map(|one| held(one, 1));
        let order = arrays.flat_map(|one| blocks(one, 2)).filter_map(|one| held(one, 2));
        let order: Vec<&[u8]> = order.collect();
        if order.len() > MOST_CELLS {
            return None;
        }
        let places = pairs(orderings().filter_map(|one| held(one, 2)).last());
        let places = places.filter_map(|(key, value)| {
            let (key, value) = (self.target(key)?, self.target(value)?);
            Some((value, order.iter().position(|one| *one == key)?))
        });
        Some((places.collect(), order.len()))
    }
}
fn document(bytes: &[u8]) -> Option<&[u8]> {
    held(held(bytes, 2)?, 3)
}
fn first_id(object: &[u8]) -> Option<&[u8]> {
    last(held(last(object, 13)?, 3)?, 2)
}
fn pairs(elements: Option<&[u8]>) -> impl Iterator<Item = (&[u8], &[u8])> {
    let side = |element, number| last(element, number).unwrap_or_default();
    blocks(elements.unwrap_or_default(), 1).map(move |one| (side(one, 1), side(one, 2)))
}
fn held(bytes: &[u8], wanted: u32) -> Option<&[u8]> {
    blocks(bytes, wanted).next()
}
fn last(bytes: &[u8], wanted: u32) -> Option<&[u8]> {
    blocks(bytes, wanted).last()
}
fn index(bytes: &[u8], wanted: u32) -> Option<usize> {
    usize::try_from(numbers(bytes, wanted).last()?).ok()
}
fn blocks(bytes: &[u8], wanted: u32) -> impl Iterator<Item = &[u8]> {
    Fields(bytes).filter_map(move |one| match one {
        (number, Value::Bytes(said)) if number == wanted => Some(said),
        _ => None,
    })
}
fn numbers(bytes: &[u8], wanted: u32) -> impl Iterator<Item = u64> + '_ {
    Fields(bytes).filter_map(move |one| match one {
        (number, Value::Number(said)) if number == wanted => Some(said),
        _ => None,
    })
}
enum Value<'a> {
    Number(u64),
    Bytes(&'a [u8]),
}
struct Fields<'a>(&'a [u8]);
impl<'a> Fields<'a> {
    fn varint(&mut self) -> Option<u64> {
        let mut value = 0_u64;
        for shift in (0..64_u32).step_by(7) {
            let byte = self.take(1)?[0];
            value |= u64::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                return Some(value);
            }
        }
        None
    }
    fn take(&mut self, count: u64) -> Option<&'a [u8]> {
        let (taken, rest) = self.0.split_at_checked(usize::try_from(count).ok()?)?;
        self.0 = rest;
        Some(taken)
    }
}
impl<'a> Iterator for Fields<'a> {
    type Item = (u32, Value<'a>);
    fn next(&mut self) -> Option<Self::Item> {
        let tag = self.varint()?;
        let value = match tag & 7 {
            0 => Value::Number(self.varint()?),
            1 => Value::Number(number_of(self.take(8)?)),
            2 => {
                let count = self.varint()?;
                Value::Bytes(self.take(count)?)
            }
            5 => Value::Number(number_of(self.take(4)?)),
            _ => return None,
        };
        Some((u32::try_from(tag >> 3).ok()?, value))
    }
}
fn number_of(bytes: &[u8]) -> u64 {
    bytes.iter().rev().fold(0_u64, |value, byte| (value << 8) | u64::from(*byte))
}
fn signed(value: u64) -> i32 {
    u32::try_from(value & 0xffff_ffff).unwrap_or(0).cast_signed()
}
fn text_of(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}
fn note_of(bytes: &[u8]) -> Body {
    let text: Vec<u16> = text_of(last(bytes, 2).unwrap_or_default()).encode_utf16().collect();
    let mut runs: Vec<Run> = blocks(bytes, 5).map(run_of).collect();
    let covered = runs.iter().fold(0_usize, |sum, run| sum.saturating_add(run.length));
    if covered < text.len() {
        runs.push(Run { length: text.len() - covered, ..Run::default() });
    }
    Body { text, runs }
}
fn run_of(bytes: &[u8]) -> Run {
    let mut run = Run::default();
    for field in Fields(bytes) {
        match field {
            (1, Value::Number(said)) => run.length = usize::try_from(said).unwrap_or(0),
            (2, Value::Bytes(said)) => paragraph_of(said, &mut run),
            (5, Value::Number(said)) => run.marks.weight = signed(said),
            (6, Value::Number(said)) => run.marks.underlined = said != 0,
            (7, Value::Number(said)) => run.marks.struck = signed(said) != 0,
            (8, Value::Number(said)) => run.marks.baseline = signed(said),
            (9, Value::Bytes(said)) => run.marks.link = Some(text_of(said)),
            (12, Value::Bytes(said)) => run.attachment = attachment_of(said),
            (14, Value::Number(said)) => run.marks.emphasis = signed(said) != 0,
            _ => {}
        }
    }
    run
}
fn paragraph_of(bytes: &[u8], run: &mut Run) {
    for field in Fields(bytes) {
        match field {
            (1, Value::Number(said)) => run.style = Some(signed(said)),
            (4, Value::Number(said)) => {
                run.indent = u32::try_from(said).map_or(0, |deep| deep.min(DEEPEST) as usize);
            }
            (5, Value::Bytes(said)) => run.done = matches!(numbers(said, 2).next(), Some(1..)),
            (8, Value::Number(said)) => run.quote = said != 0,
            _ => {}
        }
    }
}
fn attachment_of(bytes: &[u8]) -> Option<(String, String)> {
    let id = last(bytes, 1).filter(|id| !id.is_empty())?;
    Some((text_of(id), text_of(last(bytes, 2).unwrap_or_default())))
}
fn inflate(data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let read = match data.first()? {
        0x1f => GzDecoder::new(data).take(MOST_BYTES).read_to_end(&mut out).ok()?,
        0x78 => ZlibDecoder::new(data).take(MOST_BYTES).read_to_end(&mut out).ok()?,
        _ => return None,
    };
    (u64::try_from(read).ok()? < MOST_BYTES).then_some(out)
}
#[cfg(test)]
pub(crate) mod tests {
    use super::{decode, markdown, tidy, title, Parts};

    struct Named;
    impl Parts for Named {
        fn attachment(&mut self, id: &str, uti: &str) -> Option<String> {
            if uti == "com.apple.notes.table" {
                return None;
            }
            Some(format!("![](assets/{id}.png)"))
        }
    }
    fn varint(mut value: u64) -> Vec<u8> {
        let mut out = Vec::new();
        loop {
            let byte = u8::try_from(value & 0x7f).unwrap_or(0);
            value >>= 7;
            if value == 0 {
                out.push(byte);
                return out;
            }
            out.push(byte | 0x80);
        }
    }
    fn number(field: u32, value: u64) -> Vec<u8> {
        let mut out = varint(u64::from(field) << 3);
        out.extend(varint(value));
        out
    }
    fn bytes(field: u32, value: &[u8]) -> Vec<u8> {
        let mut out = varint((u64::from(field) << 3) | 2);
        out.extend(varint(u64::try_from(value.len()).unwrap_or(0)));
        out.extend_from_slice(value);
        out
    }
    fn style(kind: u64, indent: u64, done: Option<bool>) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend(number(1, kind));
        if indent > 0 {
            out.extend(number(4, indent));
        }
        if let Some(ticked) = done {
            out.extend(bytes(5, &number(2, u64::from(ticked))));
        }
        out
    }
    fn run(length: u64, parts: &[Vec<u8>]) -> Vec<u8> {
        let mut body = number(1, length);
        for part in parts {
            body.extend_from_slice(part);
        }
        bytes(5, &body)
    }
    fn note(text: &str, runs: &[Vec<u8>]) -> Vec<u8> {
        let mut inner = bytes(2, text.as_bytes());
        for one in runs {
            inner.extend_from_slice(one);
        }
        zipped(&bytes(2, &bytes(3, &inner)))
    }
    fn zipped(said: &[u8]) -> Vec<u8> {
        let mut gzipped = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        std::io::Write::write_all(&mut gzipped, said).expect("gzip");
        gzipped.finish().expect("gzip")
    }
    fn as_markdown(text: &str, runs: &[Vec<u8>]) -> String {
        let body = decode(&note(text, runs)).expect("a note");
        markdown(&body, &mut Named)
    }
    const PLAIN_LINES: &str =
        include_str!("../../../../../../packages/markdown/src/fixtures/plain-lines.json");
    #[test]
    fn plain_words_come_over_as_the_words_and_nothing_else() {
        let lines: Vec<serde_json::Value> = serde_json::from_str(PLAIN_LINES).expect("the lines");
        assert!(!lines.is_empty());
        for line in lines {
            let words = line["words"].as_str().expect("words");
            let written = line["markdown"].as_str().expect("markdown");
            let text = format!("Note\n{words}\n");
            let rest = u64::try_from(words.encode_utf16().count() + 1).expect("a length");
            let said =
                as_markdown(&text, &[run(5, &[bytes(2, &style(0, 0, None))]), run(rest, &[])]);
            assert_eq!(said, format!("# Note\n{written}"), "{words}");
        }
    }
    #[test]
    fn a_title_and_a_paragraph() {
        let text = "Groceries\nMilk and eggs\n";
        let said = as_markdown(text, &[run(10, &[bytes(2, &style(0, 0, None))]), run(14, &[])]);
        assert_eq!(said, "# Groceries\nMilk and eggs");
    }
    #[test]
    fn the_title_is_the_first_line_rather_than_the_row() {
        let body = decode(&note("Groceries\nMilk\n", &[run(15, &[])])).expect("a note");
        assert_eq!(title(&body).as_deref(), Some("Groceries"));
    }
    #[test]
    fn boxes_come_over_in_the_state_they_were_left_in() {
        let text = "Packing\nPassport\nCharger\n";
        let said = as_markdown(
            text,
            &[
                run(8, &[bytes(2, &style(0, 0, None))]),
                run(9, &[bytes(2, &style(103, 0, Some(true)))]),
                run(8, &[bytes(2, &style(103, 0, Some(false)))]),
            ],
        );
        assert_eq!(said, "# Packing\n- [x] Passport\n- [ ] Charger");
    }
    #[test]
    fn a_numbered_list_counts_itself_and_a_nested_one_is_indented() {
        let text = "One\nTwo\nUnder\n";
        let said = as_markdown(
            text,
            &[
                run(4, &[bytes(2, &style(102, 0, None))]),
                run(4, &[bytes(2, &style(102, 0, None))]),
                run(6, &[bytes(2, &style(101, 1, None))]),
            ],
        );
        assert_eq!(said, "1. One\n2. Two\n  - Under");
    }
    #[test]
    fn marks_go_around_the_words_and_not_around_the_spaces() {
        let said = as_markdown("Bold words", &[run(5, &[number(5, 1)]), run(5, &[])]);
        assert_eq!(said, "**Bold** words");
    }
    #[test]
    fn a_highlight_is_ordens_own_mark_with_no_circle_in_front_of_it() {
        let said = as_markdown("Marked", &[run(6, &[number(14, 3)])]);
        assert_eq!(said, "==Marked==");
    }
    #[test]
    fn a_link_keeps_the_words_it_was_written_on() {
        let said = as_markdown("Orden", &[run(5, &[bytes(9, b"https://orden.so")])]);
        assert_eq!(said, "[Orden](https://orden.so)");
    }
    #[test]
    fn monospaced_paragraphs_become_one_block_of_code() {
        let text = "let a = 1\nlet b = 2\nafter\n";
        let said = as_markdown(
            text,
            &[
                run(10, &[bytes(2, &style(4, 0, None))]),
                run(10, &[bytes(2, &style(4, 0, None))]),
                run(6, &[]),
            ],
        );
        assert_eq!(said, "```\nlet a = 1\nlet b = 2\n```\nafter");
    }
    #[test]
    fn an_attachment_becomes_what_the_database_says_it_is() {
        let said = as_markdown(
            "Look \u{fffc}",
            &[run(5, &[]), run(1, &[bytes(12, &attachment("abc", "public.jpeg"))])],
        );
        assert_eq!(said, "Look ![](assets/abc.png)");
    }
    #[test]
    fn an_attachment_with_nothing_behind_it_leaves_no_words() {
        let said = as_markdown(
            "\u{fffc}",
            &[run(1, &[bytes(12, &attachment("t1", "com.apple.notes.table"))])],
        );
        assert_eq!(said, "");
    }
    #[test]
    fn a_return_held_with_shift_stays_in_the_same_item() {
        let text = "First\u{2028}second\n";
        let said = as_markdown(text, &[run(13, &[bytes(2, &style(101, 0, None))])]);
        assert_eq!(said, "- First\n  second");
    }
    #[test]
    fn an_emoji_is_two_units_long_the_way_notes_counts() {
        let said = as_markdown("Hi 🙂 there", &[run(5, &[number(5, 1)]), run(6, &[])]);
        assert_eq!(said, "**Hi 🙂** there");
    }
    #[test]
    fn bytes_that_are_not_a_note_are_not_read_as_one() {
        assert!(decode(b"not gzip at all").is_none());
    }
    #[test]
    fn a_note_is_found_through_the_wrapper_it_arrives_in() {
        let inner = bytes(2, "Words".as_bytes());
        let wrapped = decode(&zipped(&bytes(2, &bytes(3, &inner)))).expect("the row Notes writes");
        assert_eq!(title(&wrapped).as_deref(), Some("Words"));
        let bare = decode(&zipped(&bytes(3, &inner))).expect("a document on its own");
        assert_eq!(title(&bare).as_deref(), Some("Words"));
        assert!(decode(&zipped(&bytes(9, &inner))).is_none());
    }
    #[test]
    fn a_code_block_keeps_its_blank_lines_and_its_spaces() {
        assert_eq!(
            tidy("a\n\n\n\n```\nx  \n\n\n\ny\n```\n\n\nb  \n"),
            "a\n\n```\nx  \n\n\n\ny\n```\n\nb"
        );
    }
    #[test]
    fn a_blank_line_does_not_cut_a_block_of_code_in_two() {
        let said = as_markdown(
            "one\n\ntwo\n",
            &[
                run(4, &[bytes(2, &style(4, 0, None))]),
                run(1, &[]),
                run(4, &[bytes(2, &style(4, 0, None))]),
            ],
        );
        assert_eq!(said, "```\none\n\ntwo\n```");
    }
    #[test]
    fn a_return_held_with_shift_does_not_take_the_next_number() {
        let said = as_markdown(
            "One\u{2028}still one\nTwo\n",
            &[
                run(13, &[bytes(2, &style(102, 0, None))]),
                run(4, &[bytes(2, &style(102, 0, None))]),
            ],
        );
        assert_eq!(said, "1. One\n  still one\n2. Two");
    }
    #[test]
    fn a_depth_nobody_wrote_is_held_to_one_a_note_can_have() {
        let said =
            as_markdown("deep\n", &[run(5, &[bytes(2, &style(101, u64::from(u32::MAX), None))])]);
        assert!(said.len() < 200, "{} characters of indent", said.len());
        assert!(said.trim_start().starts_with("- "), "{said}");
    }
    #[test]
    fn code_with_a_fence_in_it_is_fenced_with_a_longer_one() {
        let said = as_markdown("```js\nx\n```\n", &[run(12, &[bytes(2, &style(4, 0, None))])]);
        assert_eq!(said, "````\n```js\nx\n```\n````");
    }
    #[test]
    fn a_nested_list_does_not_restart_the_count_around_it() {
        let said = as_markdown(
            "One\na\nb\nTwo\n",
            &[
                run(4, &[bytes(2, &style(102, 0, None))]),
                run(2, &[bytes(2, &style(102, 1, None))]),
                run(2, &[bytes(2, &style(102, 1, None))]),
                run(4, &[bytes(2, &style(102, 0, None))]),
            ],
        );
        assert_eq!(said, "1. One\n  1. a\n  2. b\n2. Two");
    }
    #[test]
    fn a_block_of_code_keeps_its_words_as_they_were_typed() {
        let said = as_markdown(
            "let a = b[0]\n",
            &[
                run(8, &[bytes(2, &style(4, 0, None))]),
                run(5, &[bytes(2, &style(4, 0, None)), number(5, 1)]),
            ],
        );
        assert_eq!(said, "```\nlet a = b[0]\n```");
    }
    #[test]
    fn runs_that_say_the_same_thing_are_marked_once() {
        let said = as_markdown(
            "Graphic designer",
            &[
                run(2, &[number(5, 1)]),
                run(5, &[number(5, 1), bytes(10, b"colour")]),
                run(9, &[number(5, 1)]),
            ],
        );
        assert_eq!(said, "**Graphic designer**");
    }
    #[test]
    fn words_past_the_last_run_are_kept() {
        let said = as_markdown("Title\nand the rest\n", &[run(6, &[bytes(2, &style(0, 0, None))])]);
        assert_eq!(said, "# Title\nand the rest");
        let bare = as_markdown("No runs at all", &[]);
        assert_eq!(bare, "No runs at all");
    }
    #[test]
    fn words_that_look_like_html_are_words() {
        let said = as_markdown("<script src=x> and 1 < 2", &[run(24, &[])]);
        assert_eq!(said, "\\<script src=x> and 1 < 2");
    }
    #[test]
    fn dollars_tildes_carets_and_percent_signs_are_words() {
        let words = "Tickets $5-$10, ~5 or ~10, %%d, x^2, a $ b ~ c";
        let said = as_markdown(words, &[run(words.len() as u64, &[])]);
        assert_eq!(said, "Tickets \\$5-\\$10, \\~5 or \\~10, %\\%d, x\\^2, a $ b ~ c");
    }
    #[test]
    fn a_backslash_in_front_of_html_does_not_let_it_through() {
        let said = as_markdown("\\<img src=x onerror=alert(1)>", &[run(29, &[])]);
        assert_eq!(said, "\\\\\\<img src=x onerror=alert(1)>");
    }
    #[test]
    fn where_a_link_goes_cannot_end_the_link() {
        assert_eq!(
            super::destination("https://x.test/a) <img src=x onerror=alert(1)>"),
            "<https://x.test/a) %3Cimg src=x onerror=alert(1)%3E>"
        );
        assert_eq!(super::destination("https://x.test/a"), "https://x.test/a");
    }
    #[test]
    fn a_link_with_a_space_in_it_is_still_a_link() {
        let said =
            as_markdown("Here", &[run(4, &[bytes(9, b"file:///Users/me/My Notes (1).pdf")])]);
        assert_eq!(said, "[Here](<file:///Users/me/My Notes (1).pdf>)");
    }
    fn object(at: u64) -> Vec<u8> {
        number(6, at)
    }
    fn element(key: u64, value: u64) -> Vec<u8> {
        let mut inner = bytes(1, &object(key));
        inner.extend(bytes(2, &object(value)));
        bytes(1, &inner)
    }
    fn map(kind: u64, entries: &[(u64, Vec<u8>)]) -> Vec<u8> {
        let mut inner = number(1, kind);
        for (key, id) in entries {
            let mut entry = number(1, *key);
            entry.extend(bytes(2, id));
            inner.extend(bytes(3, &entry));
        }
        bytes(13, &inner)
    }
    fn ordered(order: &[&[u8]], elements: &[(u64, u64)]) -> Vec<u8> {
        let mut array = Vec::new();
        for (at, uuid) in order.iter().enumerate() {
            let mut attachment = number(1, u64::try_from(at).unwrap_or(0));
            attachment.extend(bytes(2, uuid));
            array.extend(bytes(2, &attachment));
        }
        let mut contents = Vec::new();
        for (key, value) in elements {
            contents.extend(element(*key, *value));
        }
        let mut ordering = bytes(1, &array);
        ordering.extend(bytes(2, &contents));
        bytes(16, &bytes(1, &ordering))
    }
    fn dictionary(elements: &[(u64, u64)]) -> Vec<u8> {
        let mut inner = Vec::new();
        for (key, value) in elements {
            inner.extend(element(*key, *value));
        }
        bytes(6, &inner)
    }
    fn cell(text: &str, marks: &[Vec<u8>]) -> Vec<u8> {
        let length = u64::try_from(text.encode_utf16().count()).unwrap_or(0);
        let mut inner = bytes(2, text.as_bytes());
        inner.extend(run(length, marks));
        bytes(10, &inner)
    }
    fn merged(objects: &[Vec<u8>], keys: &[&str], types: &[&str], uuids: &[&[u8]]) -> Vec<u8> {
        let mut data = Vec::new();
        for one in objects {
            data.extend(bytes(3, one));
        }
        for one in keys {
            data.extend(bytes(4, one.as_bytes()));
        }
        for one in types {
            data.extend(bytes(5, one.as_bytes()));
        }
        for one in uuids {
            data.extend(bytes(6, one));
        }
        zipped(&bytes(2, &bytes(3, &data)))
    }
    fn shopping() -> Vec<u8> {
        let (r0, r1, c0, c1): (&[u8], &[u8], &[u8], &[u8]) =
            (b"row-0", b"row-1", b"col-0", b"col-1");
        let uuid = |at: u64| map(1, &[(3, number(2, at))]);
        let objects = vec![
            map(0, &[(0, object(1)), (1, object(2)), (2, object(3))]),
            ordered(&[r0, r1], &[(4, 4), (5, 5)]),
            ordered(&[c1, c0], &[(6, 6), (7, 7)]),
            dictionary(&[(6, 8), (7, 9)]),
            uuid(0),
            uuid(1),
            uuid(2),
            uuid(3),
            dictionary(&[(4, 10), (5, 11)]),
            dictionary(&[(4, 12), (5, 13)]),
            cell("Item", &[]),
            cell("Milk", &[number(5, 1)]),
            cell("How much", &[]),
            cell("2 | two\nlitres", &[]),
        ];
        merged(
            &objects,
            &["crRows", "crColumns", "cellColumns", "UUIDIndex"],
            &["com.apple.notes.ICTable", "com.apple.CRDT.NSUUID"],
            &[r0, r1, c0, c1],
        )
    }
    #[cfg(target_os = "macos")]
    pub(crate) fn a_table_that_holds(id: &str) -> Vec<u8> {
        let within = bytes(12, &attachment(id, "com.apple.notes.table"));
        let objects = [
            map(0, &[(0, object(1)), (1, object(2)), (2, object(3))]),
            ordered(&[b"row"], &[(4, 4)]),
            ordered(&[b"column"], &[(5, 5)]),
            dictionary(&[(5, 6)]),
            map(1, &[(3, number(2, 0))]),
            map(1, &[(3, number(2, 1))]),
            dictionary(&[(4, 7)]),
            cell("\u{fffc}", &[within]),
        ];
        let keys = ["crRows", "crColumns", "cellColumns"];
        merged(&objects, &keys, &["com.apple.notes.ICTable"], &[b"row", b"column"])
    }
    #[test]
    fn a_table_is_a_markdown_table_with_its_columns_where_they_are_drawn() {
        let said = super::table(&shopping(), &mut Named).expect("a table");
        assert_eq!(said, "| How much | Item |\n| --- | --- |\n| 2 \\| two<br>litres | **Milk** |");
    }
    #[test]
    fn a_table_in_a_note_stands_apart_from_the_lines_around_it() {
        struct Tabled;
        impl Parts for Tabled {
            fn attachment(&mut self, _id: &str, _uti: &str) -> Option<String> {
                Some("\n\n| a |\n| --- |\n| b |\n\n".to_string())
            }
        }
        let body = decode(&note(
            "Before\n\u{fffc}\nAfter",
            &[
                run(7, &[]),
                run(1, &[bytes(12, &attachment("t1", "com.apple.notes.table"))]),
                run(6, &[]),
            ],
        ))
        .expect("a note");
        assert_eq!(markdown(&body, &mut Tabled), "Before\n\n| a |\n| --- |\n| b |\n\nAfter");
    }
    #[test]
    fn bytes_that_are_not_a_table_are_no_table() {
        assert!(super::table(b"not gzip", &mut Named).is_none());
        let scan =
            merged(&[map(0, &[(0, Vec::new())])], &["self"], &["com.apple.notes.gallery"], &[]);
        assert!(super::table(&scan, &mut Named).is_none());
    }
    #[test]
    fn a_scan_names_its_pages_in_order() {
        let page = |id: &str| {
            let mut said = Vec::new();
            said.extend(bytes(4, id.as_bytes()));
            map(0, &[(0, said)])
        };
        let scan = merged(&[page("PAGE-1"), page("PAGE-2")], &["self"], &["gallery"], &[]);
        assert_eq!(super::gallery(&scan), vec!["PAGE-1", "PAGE-2"]);
        assert!(super::gallery(b"nothing").is_empty());
    }
    fn attachment(id: &str, uti: &str) -> Vec<u8> {
        let mut out = bytes(1, id.as_bytes());
        out.extend(bytes(2, uti.as_bytes()));
        out
    }
}
