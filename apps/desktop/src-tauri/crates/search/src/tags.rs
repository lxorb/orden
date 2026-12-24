use crate::code_blocks::{code_spans, heading, CodeBlocks, CodeLine};
use crate::{blank, front_matter, lines, written, Written};
use icu_properties::props::{ExtendedPictographic, GeneralCategory, GeneralCategoryGroup};
use icu_properties::{CodePointMapData, CodePointSetData};

#[must_use]
pub fn tags_in(body: &str) -> Vec<String> {
    let mut found = Vec::new();
    let block = front_matter::block(body);
    if let Some(block) = &block {
        read_front(body, block, &mut found);
    }
    let front = block.map_or(0, |one| one.end);
    read_inline(body, front, &mut found);
    found
}
fn read_front(body: &str, block: &front_matter::Block, found: &mut Vec<String>) {
    for line in front_matter::key_lines(body, block) {
        if !["tags", "tag"].iter().any(|key| line.name.eq_ignore_ascii_case(key)) {
            continue;
        }
        for one in lines(line.whole) {
            read_values(without_comment(one), found);
        }
        if !line.whole.contains('\n') {
            read_items(line.under, found);
        }
    }
}
fn without_comment(line: &str) -> &str {
    line.match_indices('#')
        .filter_map(|(at, _)| line.split_at_checked(at))
        .find(|(before, mark)| {
            before.chars().next_back().is_none_or(blank) && mark.chars().nth(1).is_none_or(blank)
        })
        .map_or(line, |(before, _)| before)
}
fn read_items(under: &str, found: &mut Vec<String>) {
    for line in lines(under).map(|one| one.trim_start_matches(blank)) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some(item) = line.strip_prefix('-') else {
            return;
        };
        read_values(without_comment(item), found);
    }
}
fn read_values(text: &str, found: &mut Vec<String>) {
    for piece in text.split(|one: char| blank(one) || ",[]'\"".contains(one)) {
        let name = piece.strip_prefix('#').unwrap_or(piece);
        if named(name) {
            found.push(format!("#{name}"));
        }
    }
}
fn named(name: &str) -> bool {
    let mut letters = name.chars();
    let Some(first) = letters.next() else {
        return false;
    };
    name_start(first) && letters.all(name_char) && !name.chars().all(char::is_numeric)
}
fn name_start(one: char) -> bool {
    let category = CodePointMapData::<GeneralCategory>::new().get(one);
    GeneralCategoryGroup::Letter.contains(category)
        || GeneralCategoryGroup::Mark.contains(category)
        || GeneralCategoryGroup::Number.contains(category)
        || CodePointSetData::new::<ExtendedPictographic>().contains(one)
}
fn name_char(one: char) -> bool {
    name_start(one) || "-_/".contains(one)
}
fn read_inline(body: &str, front: usize, found: &mut Vec<String>) {
    for block in blocks(body.get(front..).unwrap_or_default()) {
        if !block.contains('#') {
            continue;
        }
        let mut code = code_spans(block).into_iter().peekable();
        let mut past = 0;
        for (start, _) in block.match_indices('#') {
            if start < past {
                continue;
            }
            let (before, rest) = block.split_at_checked(start).unwrap_or_default();
            while code.next_if(|span| span.end <= start).is_some() {}
            let opens = opens_tag(before) && code.peek().is_none_or(|span| start < span.start);
            let rest = rest.strip_prefix('#').unwrap_or_default();
            let name = closed_by(
                rest.split(|one: char| !name_char(one)).next().unwrap_or_default(),
                before.len() - before.trim_end_matches('_').len(),
            );
            if opens && named(name) {
                found.push(format!("#{name}"));
            }
            past = start + 1 + name.len();
        }
    }
}
const MARKS: &[char] = &['*', '_', '~', '='];
fn opens_tag(before: &str) -> bool {
    let mut ahead = before.trim_end_matches(MARKS).chars();
    let Some(one) = ahead.next_back() else {
        return true;
    };
    let ahead = ahead.as_str();
    match one {
        '(' => !ahead.ends_with(']'),
        '|' => {
            let line = ahead.rsplit('\n').next().unwrap_or_default().trim_start_matches(blank);
            line.is_empty() || line.starts_with('|')
        }
        _ => blank(one),
    }
}
fn closed_by(name: &str, underscores: usize) -> &str {
    let ends = name.len().checked_sub(underscores).and_then(|at| name.split_at_checked(at));
    match ends {
        Some((cut, marks)) if !marks.is_empty() && marks.bytes().all(|one| one == b'_') => {
            if named(cut) {
                cut
            } else {
                ""
            }
        }
        _ => name,
    }
}
fn blocks(words: &str) -> Vec<&str> {
    let part = |from: usize, to: usize| {
        words.get(from..to).unwrap_or_default().trim_end_matches(['\n', '\r'])
    };
    let mut out = Vec::new();
    let mut code = CodeBlocks::default();
    let mut start: Option<usize> = None;
    let mut at = 0;
    for whole in words.split_inclusive('\n') {
        let line = whole.trim_end_matches(['\n', '\r']);
        let words_line = code.line(line) == CodeLine::Words;
        let blank = line.trim_start_matches(blank).is_empty();
        if !words_line || blank || opens_block(line) {
            if let Some(from) = start.take() {
                out.push(part(from, at));
            }
        }
        if words_line && !blank {
            let from = *start.get_or_insert(at);
            if heading(line) {
                out.push(part(from, at + line.len()));
                start = None;
            }
        }
        at += whole.len();
    }
    if let Some(from) = start {
        out.push(part(from, words.len()));
    }
    out
}
fn opens_block(line: &str) -> bool {
    static OPENS: Written =
        Written::new(|| written(r"^ {0,3}(?:>|(?:[-*+]|[0-9]{1,9}[.)])(?:[ \t]|$))"));
    OPENS.is_match(line) || heading(line)
}
