use crate::front_matter::block;
use crate::{blank, Written};
use std::borrow::Cow;
use std::collections::{HashMap, VecDeque};
use std::ops::Range;

#[derive(Clone, Copy, PartialEq, Eq)]
enum CodeLine {
    Words,
    Code,
    Opens,
}
#[derive(Clone, Copy)]
enum Container {
    Quote,
    Item(usize),
}
#[derive(Clone, Default, PartialEq, Eq)]
enum Leaf {
    #[default]
    Nothing,
    Paragraph,
    Indented,
    Fence(String),
}
#[derive(Clone)]
struct Apart {
    closer: String,
    after: Box<CodeBlocks>,
}
#[derive(Clone, Default)]
struct CodeBlocks {
    containers: Vec<Container>,
    leaf: Leaf,
    apart: Option<Apart>,
    named: Option<String>,
}
impl CodeBlocks {
    fn line(&mut self, raw: &str) -> CodeLine {
        let Some(apart) = self.apart.take() else {
            let opened = closer_of(raw).map(|closer| (closer, Box::new(self.clone())));
            let kind = self.read(raw);
            self.apart = opened.filter(|_| kind == CodeLine::Words).map(|(closer, mut after)| {
                after.read("");
                Apart { closer, after }
            });
            return kind;
        };
        let kind = self.read(raw);
        if closes_apart(raw, &apart.closer) {
            self.containers = apart.after.containers;
            self.leaf = apart.after.leaf;
        } else {
            self.apart = Some(apart);
        }
        kind
    }
    fn read(&mut self, raw: &str) -> CodeLine {
        self.named = None;
        let line = expanded(raw);
        let line = line.as_ref();
        let mut at = 0;
        let mut matched = 0;
        for container in &self.containers {
            let indent = spaces_at(line, at);
            match *container {
                Container::Quote => {
                    if indent > 3 || line.as_bytes().get(at + indent) != Some(&b'>') {
                        break;
                    }
                    at += indent + 1;
                    if line.as_bytes().get(at) == Some(&b' ') {
                        at += 1;
                    }
                }
                Container::Item(width) => {
                    if line.get(at..).is_none_or(|rest| rest.trim_matches(blank).is_empty()) {
                        at = line.len();
                    } else if indent >= width {
                        at += width;
                    } else {
                        break;
                    }
                }
            }
            matched += 1;
        }
        let rest = line.get(at..).unwrap_or_default();
        if matched < self.containers.len() {
            if self.leaf == Leaf::Paragraph
                && !rest.trim_matches(blank).is_empty()
                && !opens_block(rest)
            {
                return CodeLine::Words;
            }
            self.containers.truncate(matched);
            self.leaf = Leaf::Nothing;
        }
        if let Leaf::Fence(marks) = &self.leaf {
            static CLOSES: Written = Written::new(
                &["```", "~~~"],
                r"^ {0,3}(`{3,}|~{3,})[ \t]*(?:[ \t]\^([A-Za-z0-9-]+)[ \t]*)?$",
            );
            if let Some(found) = CLOSES.captures(rest).filter(|one| one[1].starts_with(marks)) {
                self.leaf = Leaf::Nothing;
                self.named = found.get(2).map(|one| one.as_str().to_string());
            }
            return CodeLine::Code;
        }
        if self.leaf == Leaf::Indented {
            if rest.trim_matches(blank).is_empty() || spaces_at(rest, 0) >= 4 {
                return CodeLine::Code;
            }
            self.leaf = Leaf::Nothing;
        }
        self.open(rest)
    }
    fn open(&mut self, start: &str) -> CodeLine {
        let mut rest = start;
        loop {
            let indent = spaces_at(rest, 0);
            if indent > 3 {
                break;
            }
            let text = rest.trim_start_matches(' ');
            if let Some(inside) = text.strip_prefix('>') {
                self.containers.push(Container::Quote);
                self.leaf = Leaf::Nothing;
                rest = inside.strip_prefix(' ').unwrap_or(inside);
                continue;
            }
            if thematic_break(rest) {
                break;
            }
            let Some(width) = marker(text, self.leaf == Leaf::Paragraph) else {
                break;
            };
            self.containers.push(Container::Item(indent + width));
            self.leaf = Leaf::Nothing;
            rest = text.get(width..).unwrap_or("");
        }
        if rest.trim_matches(blank).is_empty() {
            self.leaf = Leaf::Nothing;
            return CodeLine::Words;
        }
        if spaces_at(rest, 0) >= 4 {
            if self.leaf == Leaf::Paragraph {
                return CodeLine::Words;
            }
            self.leaf = Leaf::Indented;
            return CodeLine::Code;
        }
        if let Some(marks) = fence(rest) {
            self.leaf = Leaf::Fence(marks.to_string());
            return CodeLine::Opens;
        }
        self.leaf =
            if heading(rest) || thematic_break(rest) { Leaf::Nothing } else { Leaf::Paragraph };
        CodeLine::Words
    }
}
fn closer_of(line: &str) -> Option<String> {
    static OPENS: Written =
        Written::new(&["$$", "<"], r"^\s*(?:(\$\$)\s*$|<((?i:pre|script|style|textarea))\b)");
    let found = OPENS.captures(line)?;
    let Some(tag) = found.get(2) else {
        return Some("$$".to_string());
    };
    let closer = format!("</{}>", tag.as_str().to_ascii_lowercase());
    (!closes_apart(line, &closer)).then_some(closer)
}
fn closes_apart(line: &str, closer: &str) -> bool {
    static MATHS: Written = Written::new(&["$$"], r"^\s*\$\$\s*(?:\^[\w-]+\s*)?$");
    if closer == "$$" {
        MATHS.is_match(line)
    } else {
        line.to_ascii_lowercase().contains(closer)
    }
}
type ClosedBelow<'a> = &'a dyn Fn(&str) -> bool;
#[derive(Default)]
struct NoteLines {
    code: CodeBlocks,
    within: Option<CodeBlocks>,
    inside: Option<&'static str>,
    block: bool,
    quoted: String,
}
impl NoteLines {
    fn reader(&self) -> &CodeBlocks {
        self.within.as_ref().unwrap_or(&self.code)
    }
    fn line<'a>(&mut self, line: &'a str, closed_below: ClosedBelow) -> (CodeLine, Cow<'a, str>) {
        static LEAD: Written = Written::new(&[">"], r"^(?:[ \t]*>)+");
        let lead = || LEAD.find(line).map_or("", |one| one.as_str());
        if let Some(within) = self.within.as_mut() {
            let kind = within.line(line);
            let mut shown = without_comments(line, &mut self.inside, closed_below);
            let marks = |one: &str| one.replace([' ', '\t'], "");
            if !self.quoted.is_empty()
                && !shown.starts_with(&self.quoted)
                && marks(lead()) == marks(&self.quoted)
            {
                shown.insert_str(0, lead());
            }
            self.code.line(&shown);
            if self.inside.is_none() {
                self.within = None;
                self.block = false;
            }
            return (kind, Cow::Owned(shown));
        }
        if !line.contains("<!--") && !line.contains("%%") {
            return (self.code.line(line), Cow::Borrowed(line));
        }
        let before = self.code.clone();
        let kind = self.code.line(line);
        if kind != CodeLine::Words {
            return (kind, Cow::Borrowed(line));
        }
        let shown = without_comments(line, &mut self.inside, closed_below);
        let raw = std::mem::replace(&mut self.code, before);
        let drawn = self.code.line(&shown);
        if self.inside.is_none() {
            return (drawn, Cow::Owned(shown));
        }
        self.within = Some(raw);
        self.block = line.trim_start_matches(blank).starts_with("<!--");
        self.quoted = lead().to_string();
        (kind, Cow::Owned(shown))
    }
}
pub(crate) fn without_comments(
    line: &str,
    inside: &mut Option<&'static str>,
    closed_below: ClosedBelow,
) -> String {
    static HOLDERS: Written = Written::new(
        &[""],
        concat!(
            r"^(?:[ \t]*(?:>|(?:[-*+]|[0-9]{1,9}[.)])(?:[ \t]+|$)",
            r"(?:\[[ xX]\][ \t]+)?))*[ \t]*",
        ),
    );
    let mut shown = String::new();
    let mut rest = line;
    loop {
        if let Some(close) = *inside {
            let Some((_, after)) = rest.split_once(close) else {
                return shown;
            };
            *inside = None;
            rest = after;
        }
        let Some((before, mark, after)) = next_mark(rest) else {
            return shown + rest;
        };
        let at = line.len() - rest.len() + before.len();
        shown.push_str(before);
        rest = after;
        match mark {
            "<!--" | "%%" => {
                let close = if mark == "%%" { "%%" } else { "-->" };
                let starts = || HOLDERS.find(line).is_some_and(|one| one.end() == at);
                if after.contains(close) || starts() || closed_below(close) {
                    *inside = Some(close);
                } else {
                    shown.push_str(mark);
                }
            }
            _ if mark.starts_with('\\') => shown.push_str(mark),
            _ => {
                let (code, words) =
                    after.split_at_checked(code_end(mark, after)).unwrap_or_default();
                shown.extend([mark, code]);
                rest = words;
            }
        }
    }
}
fn next_mark(line: &str) -> Option<(&str, &str, &str)> {
    line.match_indices(['\\', '`', '<', '%']).find_map(|(at, begins)| {
        let (before, rest) = line.split_at_checked(at)?;
        let long = match begins {
            "\\" => 1 + rest.chars().nth(1)?.len_utf8(),
            "`" => ticks(rest, 0),
            other => {
                let mark = if other == "<" { "<!--" } else { "%%" };
                rest.starts_with(mark).then_some(mark.len())?
            }
        };
        rest.split_at_checked(long).map(|(mark, after)| (before, mark, after))
    })
}
fn code_end(mark: &str, after: &str) -> usize {
    tick_runs(after).find(|run| run.len() == mark.len()).map_or(0, |run| run.end)
}
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Matter,
    Code,
    Words,
}
pub(crate) struct Row<'a> {
    pub from: usize,
    pub text: &'a str,
    pub shown: Cow<'a, str>,
    pub kind: Kind,
    pub name: Option<String>,
    pub hidden: bool,
    pub held: bool,
}
impl Row<'_> {
    pub fn heading(&self) -> bool {
        let words = self.text.trim_start_matches(' ').trim_start_matches('#');
        self.kind == Kind::Words
            && !self.hidden
            && !self.held
            && heading(self.text)
            && !words.is_empty()
    }
}
pub(crate) fn rows(body: &str) -> Vec<Row<'_>> {
    let words_at = block(body).map_or(0, |one| one.close + 1);
    let last = [body.rfind("%%"), body.rfind("-->")];
    let mut reader = NoteLines::default();
    let mut rows: Vec<Row> = Vec::new();
    let mut holding: Option<usize> = None;
    let mut next = 0;
    for whole in body.split_inclusive('\n') {
        let from = next;
        next += whole.len();
        let text = whole.strip_suffix('\n').unwrap_or(whole);
        let text = text.strip_suffix('\r').unwrap_or(text);
        if from < words_at {
            let shown = Cow::Borrowed(text);
            let kind = Kind::Matter;
            rows.push(Row { from, text, shown, kind, name: None, hidden: false, held: false });
            continue;
        }
        let within = reader.within.is_some();
        let (kind, shown) = reader.line(text, &|close| {
            let at = if close == "%%" { last[0] } else { last[1] };
            at.is_some_and(|at| at >= next)
        });
        let empty = |one: &str| one.trim_matches(blank).is_empty();
        rows.push(Row {
            from,
            text,
            kind: if kind == CodeLine::Words { Kind::Words } else { Kind::Code },
            name: reader.reader().named.clone(),
            hidden: within || (empty(&shown) && !empty(text)),
            held: false,
            shown,
        });
        if reader.block || reader.reader().apart.is_some() {
            holding = holding.or(Some(rows.len() - 1));
        } else if let Some(first) = holding.take() {
            rows.iter_mut().skip(first).for_each(|row| row.held = true);
        }
    }
    rows
}
fn opens_block(rest: &str) -> bool {
    let indent = spaces_at(rest, 0);
    if indent > 3 {
        return false;
    }
    let text = rest.trim_start_matches(' ');
    text.starts_with('>')
        || fence(rest).is_some()
        || heading(rest)
        || thematic_break(rest)
        || marker(text, false).is_some()
}
fn marker(text: &str, interrupting: bool) -> Option<usize> {
    let bytes = text.as_bytes();
    let (mark, number) = if matches!(bytes.first(), Some(b'-' | b'*' | b'+')) {
        (1, None)
    } else {
        let digits = bytes.iter().take_while(|one| one.is_ascii_digit()).count();
        if !(1..=9).contains(&digits) || !matches!(bytes.get(digits), Some(b'.' | b')')) {
            return None;
        }
        (digits + 1, text.get(..digits))
    };
    let spaces = spaces_at(text, mark);
    let words = bytes.get(mark + spaces).is_some();
    if spaces == 0 && words {
        return None;
    }
    if interrupting && (!words || number.is_some_and(|number| number.parse() != Ok(1_u32))) {
        return None;
    }
    Some(if !words || spaces > 4 { mark + 1 } else { mark + spaces })
}
fn fence(line: &str) -> Option<&str> {
    static OPENS: Written = Written::new(&["```", "~~~"], r"^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$");
    Some(OPENS.captures(line)?.iter().flatten().nth(1)?.as_str())
}
pub(crate) fn thematic_break(line: &str) -> bool {
    static BREAK: Written = Written::new(
        &["-", "*", "_"],
        r"^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$",
    );
    BREAK.is_match(line)
}
pub(crate) fn heading(line: &str) -> bool {
    static HEADING: Written = Written::new(&["#"], r"^ {0,3}#{1,6}(?:[ \t]|$)");
    HEADING.is_match(line)
}
fn tick_runs(text: &str) -> impl Iterator<Item = Range<usize>> + '_ {
    let mut at = 0;
    std::iter::from_fn(move || {
        let start = at + text.get(at..)?.find('`')?;
        at = start + ticks(text, start);
        Some(start..at)
    })
}
fn ticks(text: &str, at: usize) -> usize {
    text.as_bytes().get(at..).map_or(0, |rest| rest.iter().take_while(|&&one| one == b'`').count())
}
pub(crate) fn code_spans(text: &str) -> Vec<Range<usize>> {
    let mut runs: HashMap<usize, VecDeque<usize>> = HashMap::new();
    for run in tick_runs(text) {
        runs.entry(run.len()).or_default().push_back(run.end);
    }
    let mut spans = Vec::new();
    let mut at = 0;
    while let Some(next) = text.get(at..).and_then(|rest| rest.find(['\\', '`'])) {
        let start = at + next;
        let long = ticks(text, start);
        if long == 0 {
            let escaped = text.as_bytes().get(start + 1);
            at = start + 1 + usize::from(matches!(escaped, Some(b'\\' | b'`')));
            continue;
        }
        at = start + long;
        while let Some(end) = runs.get_mut(&long).and_then(VecDeque::pop_front) {
            if end > start + long {
                at = end;
                spans.push(start..at);
                break;
            }
        }
    }
    spans
}
fn spaces_at(line: &str, at: usize) -> usize {
    line.as_bytes().get(at..).map_or(0, |rest| rest.iter().take_while(|&&one| one == b' ').count())
}
fn expanded(line: &str) -> Cow<'_, str> {
    if !line.contains('\t') {
        return Cow::Borrowed(line);
    }
    let mut out = String::with_capacity(line.len() + 8);
    let mut column = 0;
    for one in line.chars() {
        if one == '\t' {
            let stop = 4 - column % 4;
            out.extend(std::iter::repeat_n(' ', stop));
            column += stop;
        } else {
            out.push(one);
            column += one.len_utf16();
        }
    }
    Cow::Owned(out)
}
#[cfg(test)]
mod tests {
    use super::{code_spans, rows, without_comments, CodeLine, Kind, NoteLines};

    #[test]
    fn a_code_span_closes_at_the_next_run_as_long_as_the_one_that_opened_it() {
        let spans = |text: &str| -> Vec<(usize, usize)> {
            code_spans(text).into_iter().map(|span| (span.start, span.end)).collect()
        };
        assert_eq!(spans("a `b` ``c ` d`` `e"), [(2, 5), (6, 15)]);
        assert_eq!(spans(r"\`a` b` ```"), [(3, 7)]);
        assert_eq!(spans(r"\``\`` `a`"), [(2, 8)]);
        assert_eq!(spans("`a ``b ``` c"), []);
    }
    #[test]
    fn a_letter_escaped_in_a_line_opens_no_code_that_would_keep_a_comment() {
        for (line, shown) in [
            (r"\* a %%[[Hidden]]%% ``c``", r"\* a  ``c``"),
            (r"\é %%b%% ```c```", r"\é  ```c```"),
            (r"\` <!-- b --> `c`", r"\`  `c`"),
            ("`` %%b%% ``", "`` %%b%% ``"),
        ] {
            assert_eq!(without_comments(line, &mut None, &|_| false), shown, "{line}");
        }
    }
    #[test]
    fn every_parser_of_a_fence_reads_the_one_table() {
        let table: Vec<(String, String, Vec<String>)> = serde_json::from_str(include_str!(
            "../../../../../../packages/markdown/src/fence-table.json"
        ))
        .expect("the table parses");
        for (note, shape, ids) in table {
            let rows = rows(&note);
            let kinds = rows.iter().map(|row| if row.kind == Kind::Words { 'w' } else { 'c' });
            assert_eq!(kinds.collect::<String>(), shape.replace('o', "c"), "{note:?}");
            let found: Vec<String> = rows.into_iter().filter_map(|row| row.name).collect();
            assert_eq!(found, ids, "{note:?}");
        }
    }
    fn walk(note: &str) -> String {
        let mut code = NoteLines::default();
        note.split('\n')
            .map(|line| match code.line(line.strip_suffix('\r').unwrap_or(line), &|_| false).0 {
                CodeLine::Words => 'w',
                CodeLine::Code => 'c',
                CodeLine::Opens => 'o',
            })
            .collect()
    }
    #[test]
    fn reads_a_fence_at_the_margin_in_a_quote_or_a_list_and_indented_code() {
        assert_eq!(walk("a\n```\n#x\n```\nb"), "woccw");
        assert_eq!(walk("> ```css\n> #fff\n> ```\n> b"), "occw");
        assert_eq!(walk("> ```\n> #no\n#yes"), "ocw");
        assert_eq!(walk("- item\n\n  ```\n  #no\n  ```\n#yes"), "wwoccw");
        assert_eq!(walk("Notes\n\n    #include\n\n#yes"), "wwccw");
        assert_eq!(walk("words\n    #yes"), "ww");
        assert_eq!(walk("- item\n\n      #define X\n#yes"), "wwcw");
        assert_eq!(walk("> words\n>\n>     #no"), "wwc");
        assert_eq!(walk("```\r\n#x\r\n```\r\nb"), "occw");
    }
    #[test]
    fn a_fence_opens_and_closes_only_on_its_own_marks() {
        assert_eq!(walk("````\n```\n#x\n```\n````\nb"), "occccw");
        assert_eq!(walk("```\n~~~\n```\nb"), "occw");
        assert_eq!(walk("```\n``` ts\n```\nb"), "occw");
        assert_eq!(walk("   ```\nx\n```\nb"), "occw");
        assert_eq!(walk("words\n    ```\nb"), "www");
        assert_eq!(walk("```a`a\n#yes"), "ww");
        assert_eq!(walk("\t#include"), "c");
        assert_eq!(walk(">\t#include"), "w");
        assert_eq!(walk(">\t\t#include"), "c");
    }
}
