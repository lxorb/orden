use crate::code_blocks::{code_spans, heading, CodeBlocks, CodeLine};
use crate::{front_matter, written, Written};
use icu_properties::props::{ExtendedPictographic, GeneralCategory, GeneralCategoryGroup};
use icu_properties::{CodePointMapData, CodePointSetData};

#[must_use]
pub fn tags_in(body: &str) -> Vec<String> {
    let mut found = Vec::new();
    let (front, close) = front_matter::block(body).map_or((0, 0), |one| (one.end, one.close));
    read_front(body, front, close, &mut found);
    read_inline(body, front, &mut found);
    found
}
fn read_front(body: &str, front: usize, close: usize, found: &mut Vec<String>) {
    if front == 0 {
        return;
    }
    let mut at = body.find('\n').map_or(front, |one| one + 1);
    while at < front {
        let line = line_at(body, at, front);
        let end = at + line.len();
        if let Some(rest) = key_value(line) {
            let value = end - rest.len();
            if let Some(closes) = front_matter::value_closes_at(body, value, close) {
                for one in body.get(value..closes).unwrap_or_default().lines() {
                    read_values(without_comment(one), found);
                }
                at = closes + 1;
                continue;
            }
            read_values(without_comment(rest), found);
            at = read_items(body, end + 1, front, found);
            continue;
        }
        if end >= front {
            break;
        }
        at = end + 1;
    }
}
fn line_at(body: &str, at: usize, stop: usize) -> &str {
    body.get(at..stop).and_then(|rest| rest.split('\n').next()).unwrap_or_default()
}
fn without_comment(line: &str) -> &str {
    line.match_indices("# ")
        .filter_map(|(at, _)| line.get(..at))
        .find(|before| before.chars().next_back().is_none_or(char::is_whitespace))
        .unwrap_or(line)
}
fn key_value(line: &str) -> Option<&str> {
    ["tags:", "tag:"].into_iter().find_map(|key| {
        let (name, said) = line.split_at_checked(key.len())?;
        name.eq_ignore_ascii_case(key).then_some(said)
    })
}
fn read_items(body: &str, from: usize, front: usize, found: &mut Vec<String>) -> usize {
    let mut at = from;
    while at < front {
        let line = line_at(body, at, front);
        let end = at + line.len();
        if line.trim().is_empty() || line.trim_start().starts_with('#') {
            if end >= front {
                return front;
            }
            at = end + 1;
            continue;
        }
        let Some(item) = line.trim_start().strip_prefix('-') else {
            return at;
        };
        read_values(without_comment(item), found);
        if end >= front {
            return front;
        }
        at = end + 1;
    }
    at
}
fn read_values(text: &str, found: &mut Vec<String>) {
    for piece in text.split(|one: char| one.is_whitespace() || ",[]'\"".contains(one)) {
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
            let line = ahead.rsplit('\n').next().unwrap_or_default().trim_start();
            line.is_empty() || line.starts_with('|')
        }
        _ => one.is_whitespace(),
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
        let blank = line.trim_start().is_empty();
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
#[cfg(test)]
mod tests {
    use super::tags_in;

    #[test]
    fn a_tag_starts_a_word_and_holds_what_a_name_may() {
        assert_eq!(tags_in("# Heading\n#tag here"), vec!["#tag"]);
        assert_eq!(tags_in("## Also a heading"), Vec::<String>::new());
        assert_eq!(tags_in("a#b"), Vec::<String>::new());
        assert_eq!(tags_in("(#nested)"), vec!["#nested"]);
        assert_eq!(tags_in("issue #42"), Vec::<String>::new());
        assert_eq!(tags_in("#work/2026 #a-b #c_d"), vec!["#work/2026", "#a-b", "#c_d"]);
        assert_eq!(
            tags_in("#हिन्दी #cafe\u{301} #tag👍 #2024-review #2024"),
            vec!["#हिन्दी", "#cafe\u{301}", "#tag👍", "#2024-review"]
        );
        assert_eq!(
            tags_in("#work/orden/canvas/deep/deeper"),
            vec!["#work/orden/canvas/deep/deeper"]
        );
        assert_eq!(tags_in("#a #a #b").len(), 3);
    }
    #[test]
    fn code_inline_or_fenced_holds_no_tag() {
        assert_eq!(tags_in("```\n#notatag\n```\n#real"), vec!["#real"]);
        assert_eq!(
            tags_in("run `a #no` and #yes, `#not` ``x `#b` y`` #also"),
            vec!["#yes", "#also"]
        );
        assert_eq!(tags_in("`a\nb` #x `c`"), vec!["#x"]);
        assert_eq!(tags_in("`a\n#b\nc`"), Vec::<String>::new());
        assert_eq!(tags_in("a `b\n\nc` #t"), vec!["#t"]);
        assert_eq!(tags_in("- a `x\n- b` #t"), vec!["#t"]);
        assert_eq!(tags_in("# A `x\nb` #t"), vec!["#t"]);
        assert_eq!(tags_in("\\` #yes ` #too"), vec!["#yes", "#too"]);
        assert_eq!(
            tags_in("> [!example] Button\n> ```css\n> .button { color: #fff; }\n> ```\n> #after\n"),
            vec!["#after"]
        );
        assert_eq!(tags_in("> ```\n> #no\n\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("- item\n\n  ```\n  #no\n  ```\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("Notes\n\n    #include <stdio.h>\n\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("- item\n\n      #define X\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("> words\n>\n>     #no"), Vec::<String>::new());
        assert_eq!(tags_in("words\n    #yes"), vec!["#yes"]);
        assert_eq!(tags_in("````md\n```\n#todo\n```\n````\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("```\n~~~\n#no\n```\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("```\n``` ts\n#no\n```\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("   ```\n#no\n```\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("words\n    ```\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("```a`a\n#yes"), vec!["#yes"]);
        assert_eq!(tags_in("> ```\n> #no\n#yes"), vec!["#yes"]);
    }
    #[test]
    fn the_front_matter_lists_tags_on_its_key_in_any_shape() {
        assert_eq!(
            tags_in("---\ntags: work/orden, other\n---\n\nwords\n"),
            vec!["#work/orden", "#other"]
        );
        assert_eq!(
            tags_in("---\ntags: [work/orden, other]\n---\n\nwords\n"),
            vec!["#work/orden", "#other"]
        );
        assert_eq!(
            tags_in("---\ntags:\n  - work/orden\n  - other\n---\n\nwords\n"),
            vec!["#work/orden", "#other"]
        );
        assert_eq!(tags_in("---\ntags:\n  - a\n\n  - b\n---\n"), vec!["#a", "#b"]);
        assert_eq!(tags_in("---\ntags:\n  - a\n  # c\n  - b\nother: x\n---\n"), vec!["#a", "#b"]);
        assert_eq!(tags_in("---\r\ntags:\r\n  - a\r\n\r\n  - b\r\n---\r\n"), vec!["#a", "#b"]);
        let note = "---\ntags: [\n  work, # mine\n  # a comment\n  \"b\",\n]\nz: 1\n---\nrest\n";
        assert_eq!(tags_in(note), vec!["#work", "#b"]);
        assert_eq!(tags_in("---\ntags: [a\nz: b\n---\n"), vec!["#a"]);
        assert_eq!(tags_in("---\ntags: [\n  a# b,\n]\n---\n"), vec!["#b"]);
        assert_eq!(tags_in("---\ntags: [a, b]\nz: 1\n---\n"), vec!["#a", "#b"]);
        assert_eq!(tags_in("---\ntags: [#work/orden]\n---\n\nwords\n"), vec!["#work/orden"]);
        assert_eq!(tags_in("---\ntag: work/orden\n---\n\nwords\n"), vec!["#work/orden"]);
        assert_eq!(
            tags_in("---\nstatus: done\nproject: Orden\n---\n\nwords\n"),
            Vec::<String>::new()
        );
        assert_eq!(tags_in("---\nstatus: done # not a tag\n---\n\nwords\n"), Vec::<String>::new());
        assert_eq!(tags_in("---\ntags:\n  - project # active\n---\n\nwords\n"), vec!["#project"]);
        assert_eq!(tags_in("---\ntags: [a] # old\n---\n\nwords\n"), vec!["#a"]);
        assert_eq!(tags_in("---\ntags: a # old\n---\n"), vec!["#a"]);
        assert_eq!(tags_in("---\ntags: [work]\n---\n\nwords #orden\n"), vec!["#work", "#orden"]);
        assert_eq!(tags_in("---\r\ntags: [work]\r\n---\r\nx\r\n"), vec!["#work"]);
        assert_eq!(
            tags_in("---\r\ntags:\r\n  - work\r\n---\r\nx #orden\r\n"),
            vec!["#work", "#orden"]
        );
    }
    #[test]
    fn a_tag_in_emphasis_counts_and_a_link_to_a_heading_does_not() {
        assert_eq!(
            tags_in("## Setup\n\nSee [setup](#setup) and ![x](#y). Real #setup.\n"),
            vec!["#setup"]
        );
        assert_eq!(tags_in("**#a** *#b* ~~#d~~ ==#e== call\n"), vec!["#a", "#b", "#d", "#e"]);
        assert_eq!(tags_in("| x | y |\n| - | - |\n|#f|#g|\n"), vec!["#f", "#g"]);
    }
    #[test]
    fn reads_the_parity_rows() {
        let rows: [(&str, &[&str]); 11] = [
            ("see https://x.test/?q=#x", &[]),
            ("[link](https://x.test/?q=#x)", &[]),
            ("<https://x.test/#a> <https://x.test/?a=#b>", &[]),
            ("plain a|#b text", &[]),
            ("code-ish a=#b prose and color=#ff8800", &[]),
            ("snake_#x 3*#y a~#z", &[]),
            ("[[Note|#alias]]", &[]),
            ("[s](#setup) ![i](#img) and [s](#open", &[]),
            ("**#a** ~~#d~~ ==#e== x **#f**", &["#a", "#d", "#e", "#f"]),
            ("_#u_ and __#todo__ and _#snake_case_", &["#u", "#todo", "#snake_case"]),
            ("| x | y |\n| - | - |\n|#f|#g|", &["#f", "#g"]),
        ];
        for (source, tags) in rows {
            assert_eq!(tags_in(&format!("{source}\n")), tags, "{source}");
        }
    }
}
