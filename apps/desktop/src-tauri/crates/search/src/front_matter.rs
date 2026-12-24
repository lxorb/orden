use crate::{blank, lines, pieces, written, Written};
use std::borrow::Cow;

const BLANKS: [char; 2] = [' ', '\t'];
const OPENS: [char; 4] = ['"', '\'', '[', '{'];
pub struct Block {
    pub from: usize,
    pub close: usize,
    pub end: usize,
    pub indent: usize,
}
pub fn block(body: &str) -> Option<Block> {
    let (first, _) = body.split_once('\n')?;
    let opening = first.strip_prefix('\u{feff}').unwrap_or(first);
    if !is_fence(opening.strip_suffix('\r').unwrap_or(opening)) {
        return None;
    }
    let from = first.len() + 1;
    let (close, indent) = closing_fence(body, from)?;
    let end = body.get(close..)?.find('\n').map_or(body.len(), |one| close + one);
    Some(Block { from, close, end, indent })
}
fn is_fence(line: &str) -> bool {
    line.strip_prefix("---").is_some_and(|rest| rest.bytes().all(is_blank))
}
const fn is_blank(one: u8) -> bool {
    one == b' ' || one == b'\t'
}
const MOST_KEY_WORDS: usize = 6;
const MOST_KEY_CHARACTERS: usize = 80;
const SENTENCE_KEY_WORDS: usize = 3;
const SENTENCE_VALUE_WORDS: usize = 3;
const MOST_KEY_LENGTH: usize = 1024;
fn not_the_first_key(text: &str) -> bool {
    static OTHER: Written =
        Written::new(|| written(r"^(?:[-+][ \t]|<[A-Za-z/!?]|[0-9]+[.)][ \t])"));
    OTHER.is_match(text)
}
fn is_tight_key(text: &str) -> bool {
    static TIGHT: Written =
        Written::new(|| written(r"^[A-Za-z_][A-Za-z0-9_.$-]*:(?:[^\s:/]|/(?:[^/]|$))"));
    TIGHT.is_match(text)
}
fn is_key_line(text: &str) -> bool {
    let Some(past) = past_key(text.as_bytes(), 0) else {
        return is_tight_key(text);
    };
    if not_the_first_key(text) || past == 1 {
        return false;
    }
    if text.starts_with('"') || text.starts_with('\'') {
        return true;
    }
    let Some((key, value)) = text.split_at_checked(past) else {
        return false;
    };
    let key = key.strip_suffix(':').unwrap_or(key).trim_end_matches(blank);
    if key.contains("://") || key.chars().count() > MOST_KEY_CHARACTERS {
        return false;
    }
    let words = pieces(key).count();
    if words > MOST_KEY_WORDS {
        return false;
    }
    let value = value.trim_matches(blank);
    !(words >= SENTENCE_KEY_WORDS
        && pieces(value).count() >= SENTENCE_VALUE_WORDS
        && value.ends_with(['.', '!', '?', '…']))
}
fn past_quote(line: &[u8], at: usize) -> Option<usize> {
    quote_end(line, at + 1, *line.get(at)?)
}
fn quote_end(line: &[u8], from: usize, quote: u8) -> Option<usize> {
    let mut over = from;
    while let Some(&one) = line.get(over) {
        if quote == b'"' && one == b'\\' {
            over += 1;
        } else if one == quote {
            if quote == b'\'' && line.get(over + 1) == Some(&b'\'') {
                over += 1;
            } else {
                return Some(over + 1);
            }
        }
        over += 1;
    }
    None
}
fn past_key(line: &[u8], at: usize) -> Option<usize> {
    let first = *line.get(at)?;
    if b"#*>|[]{}!&%@`,".contains(&first) {
        return None;
    }
    let mut from = at;
    if first == b'"' || first == b'\'' {
        from = past_quote(line, at)?;
        while line.get(from).copied().is_some_and(is_blank) {
            from += 1;
        }
        if line.get(from) != Some(&b':') {
            return None;
        }
    }
    for (over, &one) in line.iter().enumerate().skip(from) {
        if one == b':' {
            if over - at > MOST_KEY_LENGTH {
                return None;
            }
            if line.get(over + 1).is_none_or(|&next| is_blank(next)) {
                return Some(over + 1);
            }
        }
    }
    None
}
#[derive(Default, Clone, Copy)]
struct Open {
    quote: u8,
    depth: i32,
}
fn stays_open(line: &[u8], open: &mut Open) -> bool {
    let mut starts = true;
    let mut at = 0;
    let after_blank = |at: usize| {
        at.checked_sub(1).and_then(|before| line.get(before)).is_none_or(|&one| is_blank(one))
    };
    loop {
        if open.quote != 0 {
            let Some(past) = quote_end(line, at, open.quote) else {
                return true;
            };
            open.quote = 0;
            if open.depth == 0 {
                return false;
            }
            at = past;
            starts = false;
        }
        let Some(&one) = line.get(at) else {
            return true;
        };
        match one {
            b'#' if after_blank(at) => return true,
            b'"' | b'\'' if starts => open.quote = one,
            b'[' | b'{' => {
                open.depth += 1;
                starts = true;
            }
            b']' | b'}' => {
                open.depth -= 1;
                if open.depth <= 0 {
                    return false;
                }
                starts = false;
            }
            b',' | b':' => starts = true,
            _ if is_blank(one) => {}
            _ => starts = false,
        }
        at += 1;
    }
}
fn value_end(rest: &str) -> Option<usize> {
    let mut open = Open::default();
    let mut past = 0;
    for whole in rest.split_inclusive('\n') {
        let line = whole.strip_suffix('\n').unwrap_or(whole);
        let mut said = line.strip_suffix('\r').unwrap_or(line);
        if past == 0 {
            said = without_properties(said.trim_start_matches(BLANKS));
        }
        if (past == 0 && !said.starts_with(OPENS)) || !stays_open(said.as_bytes(), &mut open) {
            return Some(past + line.len());
        }
        past += whole.len();
    }
    None
}
fn is_block_scalar(said: &str) -> bool {
    static SCALAR: Written = Written::new(|| written(r"^[|>][-+0-9]*[ \t]*(?:#|$)"));
    SCALAR.is_match(said)
}
fn without_properties(said: &str) -> &str {
    static PROPERTIES: Written = Written::new(|| written(r"^(?:[&!][^ \t]*[ \t]*)+"));
    PROPERTIES.find(said).and_then(|one| said.get(one.end()..)).unwrap_or(said)
}
#[allow(clippy::too_many_lines)]
fn closing_fence(body: &str, from: usize) -> Option<(usize, usize)> {
    static DASHES: Written = Written::new(|| written(r"^[ \t]*(?:(-)(?:[ \t]+|$))*"));
    let mut base: Option<usize> = None;
    let mut comment = false;
    let mut list = false;
    let mut gap = false;
    let mut scalar: Option<usize> = None;
    let mut open: Option<Open> = None;
    let mut whole = false;
    let mut opens = true;
    let mut reread = 0;
    let mut at = from;
    while let Some(ahead) = body.get(at..) {
        let text = ahead.split_once('\n').map_or(ahead, |(line, _)| line);
        let next = at + text.len() + 1;
        let text = text.strip_suffix('\r').unwrap_or(text);
        let line = text.as_bytes();
        if is_fence(text) {
            if open.is_none() {
                return (base.is_some() || !comment).then_some((at, base.unwrap_or(0)));
            }
            open = None;
            opens = false;
            at = reread;
            continue;
        }
        if let Some(state) = open.as_mut() {
            if !stays_open(line, state) {
                open = None;
            }
        } else {
            let rest = text.trim_start_matches(BLANKS);
            let indent = text.len() - rest.len();
            if rest.is_empty() {
                gap = true;
            } else if scalar.is_none_or(|past| indent <= past) {
                scalar = None;
                if rest.starts_with('#') {
                    comment = true;
                } else if whole {
                    return None;
                } else {
                    let first = base.is_none();
                    if first {
                        let complex =
                            rest == "?" || rest.starts_with("? ") || rest.starts_with("?\t");
                        if !is_key_line(rest) && !complex && !rest.starts_with('{') {
                            return None;
                        }
                        base = Some(indent);
                    }
                    let mapping = base.unwrap_or(indent);
                    let dashes = DASHES.captures(text)?;
                    let (col, dash) = (dashes[0].len(), dashes.get(1).map(|one| one.start()));
                    let own = indent == mapping;
                    let complex = matches!(line.get(col), Some(b'?' | b':'))
                        && line.get(col + 1).is_none_or(|&next| is_blank(next));
                    let past = if complex { Some(col + 1) } else { past_key(line, col) };
                    let keyed = past.is_some() || text.get(col..).is_some_and(is_tight_key);
                    let continues = indent > mapping || (dash.is_some() && list);
                    if gap && !keyed && !continues {
                        return None;
                    }
                    gap = false;
                    let said = text.get(past.unwrap_or(col)..).unwrap_or_default();
                    let said = without_properties(said.trim_start_matches(BLANKS));
                    let empty = said.is_empty() || said.starts_with('#');
                    if own && dash.is_none() {
                        list = empty;
                    }
                    whole = first && said.starts_with('{') && past.is_none();
                    let as_value = past.is_some() || dash.is_some() || indent > mapping || whole;
                    if is_block_scalar(said) {
                        scalar = Some(if past.is_some() { col } else { dash.unwrap_or(indent) });
                    } else if opens && as_value && said.starts_with(OPENS) {
                        let mut opening = Open::default();
                        if stays_open(said.as_bytes(), &mut opening) {
                            open = Some(opening);
                            reread = next;
                        }
                    } else if !empty {
                        scalar = if past.is_some() {
                            Some(col)
                        } else {
                            dash.or_else(|| indent.checked_sub(1))
                        };
                    }
                }
            }
        }
        at = next;
    }
    None
}
pub fn value(body: &str, block: &Block, key: &str) -> Option<String> {
    unquoted(uncommented(key_line(body, block, key)?.said))
}
pub fn list(body: &str, block: &Block, key: &str) -> Vec<String> {
    key_line(body, block, key).map(|line| line.items()).unwrap_or_default()
}
pub struct KeyLine<'a> {
    pub name: String,
    said: &'a str,
    pub whole: &'a str,
    pub under: &'a str,
}
impl KeyLine<'_> {
    pub fn items(&self) -> Vec<String> {
        if self.whole.contains('\n') {
            let joined: Vec<&str> =
                lines(self.whole).map(|one| uncommented(one.trim_matches(blank))).collect();
            flow_items(&joined.join(" "))
        } else if uncommented(self.said.trim_matches(blank)).is_empty() {
            dash_items(lines(self.under))
        } else {
            flow_items(self.said)
        }
    }
}
const MOST_UNCLOSED: usize = 50;
pub fn key_lines<'a>(body: &'a str, block: &Block) -> impl Iterator<Item = KeyLine<'a>> {
    let mut rest = body.get(block.from..block.close).unwrap_or_default();
    let mut unclosed = 0;
    let indent = block.indent;
    std::iter::from_fn(move || loop {
        let line = rest.split_inclusive('\n').next()?;
        let key = line.trim_start_matches(BLANKS);
        let deeper = line.len() - key.len() > indent;
        let read = if deeper { None } else { key_of(key.trim_end_matches(['\r', '\n'])) };
        let Some((name, said)) = read else {
            rest = rest.get(line.len()..)?;
            continue;
        };
        let from = said.as_ptr() as usize - line.as_ptr() as usize;
        let value = rest.get(from..)?;
        let ends = if unclosed < MOST_UNCLOSED { value_end(value) } else { Some(said.len()) };
        unclosed += usize::from(ends.is_none());
        let (whole, after) = value.split_at_checked(ends.unwrap_or(said.len()))?;
        rest = after.split_once('\n').map_or("", |(_, under)| under);
        return Some(KeyLine { name, said, whole, under: rest });
    })
}
fn key_line<'a>(body: &'a str, block: &Block, key: &str) -> Option<KeyLine<'a>> {
    let mut other = None;
    for line in key_lines(body, block) {
        if line.name == key {
            return Some(line);
        }
        if other.is_none() && line.name.to_lowercase() == key.to_lowercase() {
            other = Some(line);
        }
    }
    other
}
fn key_of(line: &str) -> Option<(String, &str)> {
    let (name, rest) = match line.chars().next()? {
        '"' | '\'' => {
            let (quoted, rest) = line.split_at_checked(past_quote(line.as_bytes(), 0)?)?;
            (unquoted(quoted).unwrap_or_default(), rest)
        }
        first if blank(first) || first == '#' || first == '-' => return None,
        _ => {
            let (name, said) = line
                .match_indices(':')
                .filter_map(|(at, _)| Some((line.get(..at)?, line.get(at + 1..)?)))
                .find(|(_, said)| said_after(said))?;
            return Some((name.trim_end_matches(BLANKS).to_string(), said));
        }
    };
    let said = rest.trim_start_matches(BLANKS).strip_prefix(':')?;
    said_after(said).then_some((name, said))
}
fn said_after(rest: &str) -> bool {
    rest.chars().next().is_none_or(blank)
}
fn uncommented(value: &str) -> &str {
    let mut past = 0;
    for (at, one) in value.match_indices(['"', '\'', '#']) {
        let before = value.get(..at).unwrap_or_default();
        if at < past {
            continue;
        }
        if one != "#" {
            if opens_quote(before) {
                past = past_quote(value.as_bytes(), at).unwrap_or(value.len());
            }
        } else if before.bytes().next_back().is_none_or(|one| one.is_ascii_whitespace()) {
            return before.trim_end_matches(blank);
        }
    }
    value
}
fn opens_quote(before: &str) -> bool {
    let before = before.trim_end_matches(blank);
    before.is_empty() || before.ends_with('[') || before.ends_with(',')
}
fn opens_scalar(before: &str) -> bool {
    let trimmed = before.trim_end_matches(blank);
    if trimmed.ends_with([':', '[', ',']) {
        return true;
    }
    let lead = trimmed.trim_start_matches(blank);
    lead.is_empty() || (lead == "-" && trimmed.len() < before.len())
}
pub fn read_in_quotes(line: &str) -> String {
    static ESCAPED: Written = Written::new(|| written(r#"\\(["\\/])"#));
    let part = |from: usize, to: usize| line.get(from..to).unwrap_or_default();
    let mut text = String::with_capacity(line.len());
    let mut done = 0;
    for (at, one) in line.match_indices(['"', '\'', '#']) {
        let before = part(0, at);
        if at < done {
            continue;
        }
        if one == "#" {
            if before.chars().next_back().is_none_or(blank) {
                break;
            }
        } else if opens_scalar(before) {
            let Some(close) = past_quote(line.as_bytes(), at) else {
                break;
            };
            let inside = part(at + 1, close - 1);
            let inside = if one == "'" {
                Cow::Owned(inside.replace("''", "'"))
            } else {
                ESCAPED.replace_all(inside, "$1")
            };
            text.extend([part(done, at + 1), &inside, one]);
            done = close;
        }
    }
    text + part(done, line.len())
}
fn flow_items(value: &str) -> Vec<String> {
    let value = uncommented(value);
    if let Some(list) =
        value.trim_matches(blank).strip_prefix('[').and_then(|one| one.strip_suffix(']'))
    {
        return members(list)
            .into_iter()
            .filter_map(|one| unquoted(one.trim_matches(blank)))
            .collect();
    }
    unquoted(value).into_iter().collect()
}
fn members(inside: &str) -> Vec<&str> {
    let part = |from: usize, to: usize| inside.get(from..to).unwrap_or_default();
    let mut out = Vec::new();
    let (mut start, mut done) = (0, 0);
    for (at, one) in inside.match_indices(['"', '\'', ',']) {
        if at < done {
            continue;
        }
        if one == "," {
            out.push(part(start, at));
            start = at + 1;
        } else if part(start, at).trim_matches(blank).is_empty() {
            done = past_quote(inside.as_bytes(), at).unwrap_or(inside.len());
        }
    }
    let last = part(start, inside.len());
    if out.is_empty() || !last.trim_matches(blank).is_empty() {
        out.push(last);
    }
    out
}
fn dash_items<'a>(lines: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut out = Vec::new();
    for line in lines {
        let line = line.trim_matches(blank);
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some(item) = line.strip_prefix('-') else {
            break;
        };
        if !said_after(item) {
            break;
        }
        if let Some(said) = unquoted(uncommented(item.trim_matches(blank))) {
            out.push(said);
        }
    }
    out
}
fn unquoted(value: &str) -> Option<String> {
    let value = value.trim_matches(blank);
    let bare = if let Some(inside) = within(value, '\'') {
        inside.replace("''", "'")
    } else if let Some(inside) = within(value, '"') {
        serde_json::from_str::<String>(value).unwrap_or_else(|_| inside.to_string())
    } else {
        value.to_string()
    };
    (!bare.is_empty()).then_some(bare)
}
fn within(value: &str, quote: char) -> Option<&str> {
    value.strip_prefix(quote).and_then(|one| one.strip_suffix(quote))
}
#[cfg(test)]
mod tests {
    use super::{block, list, value};

    fn icon(body: &str) -> Option<String> {
        value(body, &block(body)?, "icon")
    }
    fn aliases(body: &str) -> Vec<String> {
        block(body).map_or_else(Vec::new, |one| list(body, &one, "aliases"))
    }
    #[test]
    fn a_list_reads_past_a_comment_on_its_key_and_a_space_at_the_end_of_its_first_line() {
        let read = |text: &str, key: &str| {
            let block = super::block(text);
            block.map(|block| super::list(text, &block, key)).unwrap_or_default()
        };
        assert_eq!(
            read("---\naliases: # other names\n  - a\n  - b\n---\n", "aliases"),
            vec!["a", "b"]
        );
        assert_eq!(
            read("---\naliases: [Alpha, \n  Beta]\n---\n", "aliases"),
            vec!["Alpha", "Beta"]
        );
        assert_eq!(
            read("---\r\naliases: [Alpha, \r\n  Beta]\r\n---\r\n", "aliases"),
            vec!["Alpha", "Beta"]
        );
        assert_eq!(read("---\ntitle: \"one \n  two\"\n---\n", "title"), vec!["one two"]);
    }
    #[test]
    fn the_block_is_the_lines_between_two_fences() {
        let note = "---\nicon: rocket\n---\n\n# Plan\n";
        let found = block(note).expect("a block");
        assert_eq!(note.get(found.from..found.close), Some("icon: rocket\n"));
        assert_eq!(note.get(found.end..), Some("\n\n# Plan\n"));
        let found = block("---\n---\n").expect("a block");
        assert_eq!(found.from, found.close);
        assert_eq!(found.end, 7);
        assert!(block("# Plan\n\nwords").is_none());
        assert!(block("").is_none());
        assert!(block("---").is_none());
        assert!(block("---\nicon: rocket\n\n# Plan").is_none());
    }
    #[test]
    fn what_counts_as_front_matter_is_the_table_both_read() {
        let table: Vec<(String, bool)> = serde_json::from_str(include_str!(
            "../../../../../../packages/markdown/src/front-matter-table.json"
        ))
        .expect("the table parses");
        for (note, expected) in table {
            assert_eq!(block(&note).is_some(), expected, "{note:?}");
        }
    }
    #[test]
    fn the_properties_of_a_note_are_the_table_both_read() {
        let table: Vec<(String, serde_json::Value)> = serde_json::from_str(include_str!(
            "../../../../../../packages/markdown/src/front-matter-keys-table.json"
        ))
        .expect("the table parses");
        for (note, expected) in table {
            let block = block(&note).expect("a block");
            let read: Vec<_> = super::key_lines(&note, &block)
                .map(|line| (line.name.clone(), line.items()))
                .collect();
            assert_eq!(serde_json::json!(read), expected, "{note:?}");
        }
    }
    #[test]
    fn a_byte_order_mark_in_front_of_the_fence() {
        let note = "\u{feff}---\naliases: [Proj]\nicon: star\n---\nbody\n";
        let found = block(note).expect("a block");
        assert_eq!(note.get(found.from..found.close), Some("aliases: [Proj]\nicon: star\n"));
        assert_eq!(note.get(found.end..), Some("\nbody\n"));
        assert_eq!(icon(note).as_deref(), Some("star"));
        assert_eq!(aliases(note), vec!["Proj"]);
    }
    #[test]
    fn an_indented_opening_fence_opens_nothing() {
        assert!(block("  ---\nicon: rocket\n---\n").is_none());
        assert!(block("\t---\nicon: rocket\n---\n").is_none());
        assert_eq!(icon("  ---\nicon: rocket\n---\n"), None);
        assert_eq!(icon("---  \nicon: rocket\n---\n").as_deref(), Some("rocket"));
    }
    #[test]
    fn reads_a_key_from_the_front_matter() {
        assert_eq!(icon("---\nicon: rocket\n---\n\n# Plan").as_deref(), Some("rocket"));
        assert_eq!(icon("---\ntitle: Plan\nicon: file-text\n---\n").as_deref(), Some("file-text"));
        assert_eq!(icon("---\nICON: rocket\n---\n").as_deref(), Some("rocket"));
        assert_eq!(icon("---\nicon: \"rocket\"\n---\n").as_deref(), Some("rocket"));
        assert_eq!(icon("---\nicon: 'rocket'\n---\n").as_deref(), Some("rocket"));
        assert_eq!(icon("---\nicon: 🚀\n---\n").as_deref(), Some("🚀"));
        assert_eq!(icon("# Plan\n\nwords"), None);
        assert_eq!(icon("---\ntitle: Plan\n---\n"), None);
        assert_eq!(icon("---\nicon:\n---\n"), None);
        assert_eq!(icon("---\nicon: rocket\n\n# Plan"), None);
        assert_eq!(icon("---\ntitle: Plan\n---\n\nicon: rocket\n"), None);
        assert_eq!(icon("---\nexport:\n  icon: rocket\n---\n"), None);
        assert_eq!(icon("---\r\nicon: rocket\r\n---\r\n").as_deref(), Some("rocket"));
    }
    #[test]
    fn reads_a_list_however_it_is_written() {
        assert_eq!(
            aliases("---\naliases: [\n  One, # first\n  # a note\n  \"Two\",\n]\nz: 1\n---\n"),
            vec!["One", "Two"]
        );
        assert_eq!(aliases("---\r\naliases: [\r\n  One,\r\n]\r\nz: 1\r\n---\r\n"), vec!["One"]);
        assert_eq!(aliases("---\naliases: [One\nz: 1\n---\n"), vec!["[One"]);
        assert_eq!(
            aliases("---\naliases: [One, Two]\n---\n"),
            vec!["One".to_string(), "Two".to_string()]
        );
        assert_eq!(
            aliases("---\naliases:\n  - One\n  - Two\n---\n"),
            vec!["One".to_string(), "Two".to_string()]
        );
        assert_eq!(aliases("---\naliases:\n- One\n---\n"), vec!["One".to_string()]);
        assert_eq!(aliases("---\naliases: One\n---\n"), vec!["One".to_string()]);
        assert_eq!(
            aliases("---\naliases: [\"One\", 'Two']\n---\n"),
            vec!["One".to_string(), "Two".to_string()]
        );
        assert_eq!(aliases("---\naliases:\n  - \"One two\"\n---\n"), vec!["One two".to_string()]);
        assert_eq!(
            aliases("---\naliases:\n  - One\ntitle: Not an alias\n---\n"),
            vec!["One".to_string()]
        );
        assert!(aliases("Words.\n").is_empty());
        assert!(aliases("---\ntitle: A note\n---\n").is_empty());
        assert!(aliases("---\naliases:\n---\n").is_empty());
        assert!(aliases("---\naliases: []\n---\n").is_empty());
        assert!(aliases("---\nexport:\n  aliases: [One]\n---\n").is_empty());
        assert_eq!(aliases("---\naliases:\n  -\n  - Foo\n---\n"), vec!["Foo"]);
    }
    #[test]
    fn a_flow_list_member_keeps_a_comma_inside_its_quotes() {
        assert_eq!(
            aliases("---\naliases: ['Doe, Jane', Other]\n---\n"),
            vec!["Doe, Jane", "Other"]
        );
        assert_eq!(
            aliases("---\naliases: [\"Doe, Jane\", Other]\n---\n"),
            vec!["Doe, Jane", "Other"]
        );
        assert_eq!(
            aliases("---\naliases: ['Doe, Jane',\n  Other]\n---\n"),
            vec!["Doe, Jane", "Other"]
        );
    }
    #[test]
    fn a_quoted_value_reads_as_the_words_its_quotes_spell() {
        assert_eq!(aliases("---\naliases: ['Rock ''n'' Roll']\n---\n"), vec!["Rock 'n' Roll"]);
        assert_eq!(aliases("---\naliases: \"Say \\\"hi\\\"\"\n---\n"), vec!["Say \"hi\""]);
        assert_eq!(aliases("---\naliases:\n  - 'it''s'\n---\n"), vec!["it's"]);
        assert_eq!(icon("---\nicon: \"a\\\\b\"\n---\n").as_deref(), Some("a\\b"));
    }
    #[test]
    fn a_key_is_spelled_as_written_up_to_its_colon_and_comment() {
        assert_eq!(aliases("---\n\"aliases\": [A]\n---\n"), vec!["A"]);
        assert_eq!(icon("---\n'icon': rocket\n---\n").as_deref(), Some("rocket"));
        assert_eq!(icon("---\nicon: rocket # was star\n---\n").as_deref(), Some("rocket"));
        assert_eq!(icon("---\nicon: 'a # b'\n---\n").as_deref(), Some("a # b"));
        assert_eq!(icon("---\nicon:rocket\n---\n"), None);
        assert_eq!(icon("---\nicon:\n---\n"), None);
        assert_eq!(aliases("---\nAliases: [X]\naliases: [Y]\n---\n"), vec!["Y"]);
        assert_eq!(aliases("---\nAliases: [X]\n---\n"), vec!["X"]);
    }
}
