use crate::{blank, written, Written};
use std::borrow::Cow;
use std::collections::{HashMap, VecDeque};
use std::ops::Range;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CodeLine {
    Words,
    Code,
    Opens,
}
#[derive(Clone, Copy)]
enum Container {
    Quote,
    Item(usize),
}
#[derive(Default, PartialEq, Eq)]
enum Leaf {
    #[default]
    Nothing,
    Paragraph,
    Indented,
    Fence(String),
}
#[derive(Default)]
pub struct CodeBlocks {
    containers: Vec<Container>,
    leaf: Leaf,
    named: Option<String>,
}
impl CodeBlocks {
    pub fn closed_name(&self) -> Option<&str> {
        self.named.as_deref()
    }
    pub fn line(&mut self, raw: &str) -> CodeLine {
        self.named = None;
        let line = expanded(raw.strip_suffix('\r').unwrap_or(raw));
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
            static CLOSES: Written = Written::new(|| {
                written(r"^ {0,3}(`{3,}|~{3,})[ \t]*(?:[ \t]\^([A-Za-z0-9-]+)[ \t]*)?$")
            });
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
    static OPENS: Written = Written::new(|| written(r"^ {0,3}(?:(`{3,})[^`]*|(~{3,}).*)$"));
    Some(OPENS.captures(line)?.iter().flatten().nth(1)?.as_str())
}
pub(crate) fn thematic_break(line: &str) -> bool {
    static BREAK: Written =
        Written::new(|| written(r"^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$"));
    BREAK.is_match(line)
}
pub(crate) fn heading(line: &str) -> bool {
    static HEADING: Written = Written::new(|| written(r"^ {0,3}#{1,6}(?:[ \t]|$)"));
    HEADING.is_match(line)
}
pub(crate) fn code_spans(text: &str) -> Vec<Range<usize>> {
    static OPENS: Written = Written::new(|| written(r"(?s)\\.|`+"));
    static TICKS: Written = Written::new(|| written("`+"));
    let mut runs: HashMap<&str, VecDeque<usize>> = HashMap::new();
    for run in TICKS.find_iter(text) {
        runs.entry(run.as_str()).or_default().push_back(run.end());
    }
    let mut spans = Vec::new();
    let mut at = 0;
    while let Some(open) = OPENS.find_at(text, at) {
        at = open.end();
        while let Some(end) = runs.get_mut(open.as_str()).and_then(VecDeque::pop_front) {
            if end > open.end() {
                at = end;
                spans.push(open.start()..at);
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
    use super::{code_spans, CodeBlocks, CodeLine};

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
    fn every_parser_of_a_fence_reads_the_one_table() {
        let table: Vec<(String, String, Vec<String>)> = serde_json::from_str(include_str!(
            "../../../../../../packages/markdown/src/fence-table.json"
        ))
        .expect("the table parses");
        for (note, shape, ids) in table {
            assert_eq!(walk(&note), shape, "{note:?}");
            let mut code = CodeBlocks::default();
            let found: Vec<String> = note
                .split('\n')
                .filter_map(|line| {
                    code.line(line);
                    code.closed_name().map(str::to_string)
                })
                .collect();
            assert_eq!(found, ids, "{note:?}");
        }
    }
    fn walk(note: &str) -> String {
        let mut code = CodeBlocks::default();
        note.split('\n')
            .map(|line| match code.line(line) {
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
