use std::cell::Cell;
use std::ops::Range;
use std::sync::Arc;
use std::time::{Duration, Instant};

use regex_syntax::hir::{Class, HirKind};

use crate::steps::{Letters, Machine};

const PATIENCE: Duration = Duration::from_secs(2);
const LEAST_BUDGET: usize = 250_000;
const STEPS_PER_BYTE: usize = 200;
const MOST_BUDGET: usize = 100_000_000;
const LONGEST_SOURCE: usize = 4096;
const LARGEST_PROGRAM: usize = 4 << 20;
const DEEPEST: usize = 64;
const WORD: &str = "0-9A-Za-z_";
const SPACE: &str =
    "\t-\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}";
const WITHIN_A_LINE: &str = "[^\n\r\u{2028}\u{2029}]";
const LOOKS: [(&str, bool, bool); 4] =
    [("?=", false, false), ("?!", false, true), ("?<=", true, false), ("?<!", true, true)];

pub(crate) enum Pattern {
    Linear(regex::Regex),
    Backtracking(Machine),
}
impl Pattern {
    pub(crate) fn compile(source: &str, fold: bool) -> Option<Pattern> {
        if source.len() > LONGEST_SOURCE {
            return None;
        }
        let mut from = Reader { left: source, fold, groups: Vec::new(), deep: 0 };
        let node = from.either()?;
        if !from.left.is_empty() {
            return None;
        }
        let Some(said) = node.linear() else {
            return Machine::of(&node, &from.groups, fold).map(Pattern::Backtracking);
        };
        let built = regex::RegexBuilder::new(&said)
            .case_insensitive(fold)
            .size_limit(LARGEST_PROGRAM)
            .build();
        built.ok().map(Pattern::Linear)
    }
    pub(crate) fn spans(&self, text: &str, budget: &Cell<usize>) -> Vec<Range<usize>> {
        match self {
            Pattern::Linear(one) => {
                let begun = Instant::now();
                let mut found = Vec::new();
                for hit in one.find_iter(text) {
                    found.push(hit.range());
                    if begun.elapsed() > PATIENCE {
                        budget.set(0);
                        break;
                    }
                }
                found
            }
            Pattern::Backtracking(machine) => machine.search(text, budget),
        }
    }
}
pub(crate) fn budget_for(text: usize) -> usize {
    text.saturating_mul(STEPS_PER_BYTE).saturating_add(LEAST_BUDGET).min(MOST_BUDGET)
}
pub(crate) enum Node<'a> {
    One(String, Arc<Letters>),
    Start,
    End,
    Border(bool),
    Called(usize),
    Named(&'a str),
    Either(Vec<Vec<Node<'a>>>),
    Group(usize, Box<Node<'a>>),
    Look {
        behind: bool,
        not: bool,
        within: Box<Node<'a>>,
    },
    Repeat {
        least: usize,
        most: Option<usize>,
        lazy: bool,
        inside: Range<usize>,
        within: Box<Node<'a>>,
    },
}
impl Node<'_> {
    fn linear(&self) -> Option<String> {
        Some(match self {
            Node::One(said, _) => said.clone(),
            Node::Start => r"\A".to_owned(),
            Node::End => r"\z".to_owned(),
            Node::Border(true) => r"(?-u:\b)".to_owned(),
            Node::Border(false) => r"(?-u:\B)".to_owned(),
            Node::Either(branches) => {
                let said = |branch: &Vec<Node>| branch.iter().map(Node::linear).collect();
                let all: Option<Vec<String>> = branches.iter().map(said).collect();
                format!("(?:{})", all?.join("|"))
            }
            Node::Group(_, within) => within.linear()?,
            Node::Repeat { least, most, lazy, within, .. } => {
                let most = most.map_or(String::new(), |most| most.to_string());
                let lazy = if *lazy { "?" } else { "" };
                format!("{}{{{least},{most}}}{lazy}", within.linear()?)
            }
            Node::Called(_) | Node::Named(_) | Node::Look { .. } => return None,
        })
    }
}
fn literal(c: char) -> String {
    if c.is_ascii() && !c.is_ascii_alphanumeric() {
        format!(r"\x{{{:X}}}", u32::from(c))
    } else {
        c.to_string()
    }
}
struct Reader<'a> {
    left: &'a str,
    fold: bool,
    groups: Vec<&'a str>,
    deep: usize,
}
impl<'a> Reader<'a> {
    fn either(&mut self) -> Option<Node<'a>> {
        let mut branches = Vec::new();
        let mut branch = Vec::new();
        while !self.left.is_empty() && !self.left.starts_with(')') {
            if self.eat("|") {
                branches.push(std::mem::take(&mut branch));
                continue;
            }
            let before = self.groups.len();
            let one = self.one()?;
            branch.push(self.repeated(one, before)?);
        }
        branches.push(branch);
        Some(Node::Either(branches))
    }
    fn one(&mut self) -> Option<Node<'a>> {
        if self.count().is_some() {
            return None;
        }
        let said = match self.letter()? {
            '*' | '+' | '?' => return None,
            '^' => return Some(Node::Start),
            '$' => return Some(Node::End),
            '(' => return self.group(),
            '\\' if self.eat("b") => return Some(Node::Border(true)),
            '\\' if self.eat("B") => return Some(Node::Border(false)),
            '\\' if self.eat("k<") => return self.name().map(Node::Named),
            '\\' if self.left.starts_with(|c: char| matches!(c, '1'..='9')) => {
                return self.digits().parse().ok().map(Node::Called);
            }
            '\\' => self.escaped()?,
            '.' => WITHIN_A_LINE.to_owned(),
            '[' => self.class()?,
            c => literal(c),
        };
        let letters = letters_of(&said, self.fold)?;
        Some(Node::One(said, letters))
    }
    fn group(&mut self) -> Option<Node<'a>> {
        let look = LOOKS.into_iter().find(|(said, ..)| self.eat(said));
        let mut group = None;
        if look.is_none() && !self.eat("?:") {
            let name = if self.eat("?<") {
                self.name().filter(|name| !self.groups.contains(name))?
            } else if self.left.starts_with('?') {
                return None;
            } else {
                ""
            };
            self.groups.push(name);
            group = Some(self.groups.len());
        }
        self.deep += 1;
        if self.deep > DEEPEST {
            return None;
        }
        let within = self.either()?;
        self.deep -= 1;
        if !self.eat(")") {
            return None;
        }
        Some(match (look, group) {
            (Some((_, behind, not)), _) => Node::Look { behind, not, within: Box::new(within) },
            (None, Some(group)) => Node::Group(group, Box::new(within)),
            (None, None) => within,
        })
    }
    fn repeated(&mut self, one: Node<'a>, before: usize) -> Option<Node<'a>> {
        let (least, most) = if self.eat("*") {
            (0, None)
        } else if self.eat("+") {
            (1, None)
        } else if self.eat("?") {
            (0, Some(1))
        } else if let Some(count) = self.count() {
            count
        } else {
            return Some(one);
        };
        let fixed = matches!(one, Node::Start | Node::End | Node::Border(_) | Node::Look { .. });
        if fixed || most.is_some_and(|most| most < least) {
            return None;
        }
        let inside = before..self.groups.len();
        Some(Node::Repeat { least, most, lazy: self.eat("?"), inside, within: Box::new(one) })
    }
    fn count(&mut self) -> Option<(usize, Option<usize>)> {
        let (said, rest) = self.left.strip_prefix('{')?.split_once('}')?;
        let (least, most) = said.split_once(',').unwrap_or((said, said));
        let digits = |one: &str| one.bytes().all(|b| b.is_ascii_digit());
        if least.is_empty() || !digits(least) || !digits(most) {
            return None;
        }
        self.left = rest;
        let number = |one: &str| one.parse().unwrap_or(usize::MAX);
        Some((number(least), (!most.is_empty()).then(|| number(most))))
    }
    fn letter(&mut self) -> Option<char> {
        let mut letters = self.left.chars();
        let letter = letters.next()?;
        self.left = letters.as_str();
        Some(letter)
    }
    fn eat(&mut self, said: &str) -> bool {
        let rest = self.left.strip_prefix(said);
        self.left = rest.unwrap_or(self.left);
        rest.is_some()
    }
    fn until(&mut self, end: char) -> Option<&'a str> {
        let (said, rest) = self.left.split_once(end)?;
        self.left = rest;
        Some(said)
    }
    fn digits(&mut self) -> &'a str {
        let rest = self.left.trim_start_matches(|c: char| c.is_ascii_digit());
        let said = self.left.strip_suffix(rest).unwrap_or_default();
        self.left = rest;
        said
    }
    fn name(&mut self) -> Option<&'a str> {
        let name = self.until('>')?;
        let fits = |c: char| c.is_alphanumeric() || matches!(c, '_' | '$');
        let begins = name.starts_with(|c: char| fits(c) && !c.is_numeric());
        (begins && name.chars().all(fits)).then_some(name)
    }
    fn hex(digits: &str) -> Option<&str> {
        digits.bytes().all(|b| b.is_ascii_hexdigit()).then_some(digits)
    }
    fn unit(&mut self, length: usize) -> Option<u16> {
        let (digits, rest) = self.left.split_at_checked(length)?;
        self.left = rest;
        u16::from_str_radix(Self::hex(digits)?, 16).ok()
    }
    fn coded(&mut self) -> Option<char> {
        if self.eat("{") {
            let digits = Self::hex(self.until('}')?)?;
            return char::from_u32(u32::from_str_radix(digits, 16).ok()?);
        }
        let first = self.unit(4)?;
        let mut units = vec![first];
        if (0xd800..0xdc00).contains(&first) && self.eat(r"\u") {
            units.push(self.unit(4)?);
        }
        char::decode_utf16(units).next()?.ok()
    }
    fn escaped(&mut self) -> Option<String> {
        let c = self.letter()?;
        let set = match c.to_ascii_lowercase() {
            'd' => Some("0-9"),
            'w' => Some(WORD),
            's' => Some(SPACE),
            _ => None,
        };
        if let Some(set) = set {
            let not = if c.is_ascii_uppercase() { "^" } else { "" };
            return Some(format!("[{not}{set}]"));
        }
        let said = match c {
            'n' => '\n',
            't' => '\t',
            'r' => '\r',
            'f' => '\u{c}',
            'v' => '\u{b}',
            '0' if self.digits().is_empty() => '\0',
            'x' => char::from_u32(self.unit(2)?.into())?,
            'u' => self.coded()?,
            'c' => {
                char::from_u32(u32::from(self.letter().filter(char::is_ascii_alphabetic)?) % 32)?
            }
            _ if !c.is_alphanumeric() => c,
            _ => return None,
        };
        Some(literal(said))
    }
    fn member(&mut self) -> Option<String> {
        if self.eat(r"\b") {
            return Some(literal('\u{8}'));
        }
        match self.letter()? {
            '\\' => self.escaped(),
            c => Some(literal(c)),
        }
    }
    fn class(&mut self) -> Option<String> {
        let mut said = String::from(if self.eat("^") { "[^" } else { "[" });
        loop {
            let low = self.member()?;
            said.push_str(&low);
            if self.left.starts_with('-') && !self.left.starts_with("-]") {
                self.eat("-");
                let high = self.member()?;
                let a_set = low.starts_with('[') || high.starts_with('[');
                said.push_str(if a_set { r"\x{2D}" } else { "-" });
                said.push_str(&high);
            }
            if self.eat("]") {
                said.push(']');
                return Some(said);
            }
        }
    }
}
fn letters_of(said: &str, fold: bool) -> Option<Arc<Letters>> {
    let mut parser = regex_syntax::ParserBuilder::new().case_insensitive(fold).build();
    match parser.parse(said).ok()?.into_kind() {
        HirKind::Class(Class::Unicode(class)) => {
            Some(class.iter().map(|one| (one.start(), one.end())).collect())
        }
        HirKind::Class(Class::Bytes(none)) if none.ranges().is_empty() => Some(Arc::from([])),
        HirKind::Literal(one) => {
            Some(std::str::from_utf8(&one.0).ok()?.chars().map(|one| (one, one)).collect())
        }
        _ => None,
    }
}
#[cfg(test)]
mod tests {
    use super::{budget_for, Pattern, LONGEST_SOURCE};
    use std::cell::Cell;

    fn found<'a>(source: &str, fold: bool, text: &'a str) -> Vec<&'a str> {
        let pattern = Pattern::compile(source, fold);
        let pattern = pattern.unwrap_or_else(|| panic!("{source} should compile"));
        let found = pattern.spans(text, &Cell::new(budget_for(text.len())));
        found.into_iter().map(|hit| text.get(hit).expect("a piece of the text")).collect()
    }
    #[test]
    fn a_pattern_means_what_it_means_in_the_browser() {
        let cases: &[(&str, &str, &[&str])] = &[
            ("a+", "b aa aaa", &["aa", "aaa"]),
            ("a.", "aä a\n a\r a\u{2028}", &["aä"]),
            ("^b|a$", "a\nb", &[]),
            ("ab|a", "ab a", &["ab", "a"]),
            ("a|ab", "ab", &["a"]),
            ("<.*?>", "<a><b>", &["<a>", "<b>"]),
            ("a{2,3}", "aaaa", &["aaa"]),
            ("a{2}{", "aa{", &["aa{"]),
            (r"{{\w+}}", "say {{name}} here", &["{{name}}"]),
            ("a{,3}", "a{,3}", &["a{,3}"]),
            ("}", "a}", &["}"]),
            ("[a-]+", "-a-b", &["-a-"]),
            (r"[a-\d]+", "qb-5", &["-5"]),
            (r"[\w-]+", "! a-b", &["a-b"]),
            ("[[&&~~a-]+", "b[&~a-b", &["[&~a-"]),
            (r"[^\d\s]+", "12ab 3", &["ab"]),
            (r"[\b]", "a\u{8}b", &["\u{8}"]),
            (r"\d", "4\u{664}", &["4"]),
            (r"\w+", "a_1ä!", &["a_1"]),
            (r"\s", "\u{85}\u{a0}\u{feff}", &["\u{a0}", "\u{feff}"]),
            (r"\bfoo\b", "a foo foobar äfoo", &["foo", "foo"]),
            (r"\Bar", "ar bar", &["ar"]),
            (r"\(\)\[\]\{\}\+\*\?\|\$\^\/\<\>\-", "()[]{}+*?|$^/<>-", &["()[]{}+*?|$^/<>-"]),
            (r"\t\r\n\f\v\0", "\t\r\n\u{c}\u{b}\0", &["\t\r\n\u{c}\u{b}\0"]),
            (r"\x41\u0042\u{1F600}\uD83D\uDE00\cJ", "AB😀😀\n", &["AB😀😀\n"]),
            (r"[\x41-\x43]+", "ABCD", &["ABC"]),
            ("foo(?!bar)", "foobar foobaz", &["foo"]),
            ("foo(?=baz).", "foobar foobaz", &["foob"]),
            (r"(?<=\$)\d+", "a 12 $34", &["34"]),
            (r"(?<!\$)\b\d+", "$12 34", &["34"]),
            (r"(?<=status:\s*)\w+", "status:   open", &["open"]),
            (r"(?<=(\w)\1)c", "abc", &["c"]),
            (r"(?!x)\Boo", "oo foo", &["oo"]),
            (r"(?!x)(?:a|ab){1,2}?c", "abac", &["abac"]),
            (r"(\w)\1", "abccd", &["cc"]),
            (r"(?<y>\d{4})-\k<y>", "2024-2025 2024-2024", &["2024-2024"]),
            (r"\k<y>(?<y>a)", "ba", &["a"]),
            (r"(a)|b\1", "b", &["b"]),
            (r"(?:(a)|b)*\1c", "abc", &["abc"]),
            (r"(?=(a*))(?:\1b|)*$", "aab", &["aab", ""]),
        ];
        for &(source, text, hits) in cases {
            assert_eq!(found(source, false, text), hits, "{source} in {text:?}");
        }
    }
    #[test]
    fn folding_matches_either_case_on_both_sides() {
        let cases: &[(&str, &str, &[&str])] = &[
            ("ÖTEST", "ötest Ötest", &["ötest", "Ötest"]),
            ("[a-z]+", "ABC", &["ABC"]),
            ("[^a]", "A", &[]),
            (r"(a)\1(?!b)", "aA", &["aA"]),
            (r"\x41", "a", &["a"]),
        ];
        for &(source, text, hits) in cases {
            assert_eq!(found(source, true, text), hits, "{source} in {text:?}");
        }
        assert!(found("HELLO", false, "hello").is_empty());
    }
    #[test]
    fn a_pattern_the_browser_refuses_does_not_compile() {
        let brackets = "( ) (a a) [ [a [a- [z-a] (?i)a (?>a) (?#a) (?<x>a)(?<x>b) (?<1x>a)";
        let counts = r"a{2,1} *a {2}a (*a) a|* a** a++ a*?? a{1}{2} ^* \b{2} (?=a)*";
        let escapes = r"\1 (a)\2 [\1] \k<x> \p{L} \a \A \01 \x4 \u{110000} \uD83D a\";
        for source in [brackets, counts, escapes].into_iter().flat_map(|all| all.split(' ')) {
            assert!(Pattern::compile(source, false).is_none(), "{source} should not compile");
        }
    }
    #[test]
    fn a_pattern_longer_than_a_search_field_does_not_compile() {
        assert!(Pattern::compile(&"a".repeat(LONGEST_SOURCE), false).is_some());
        assert!(Pattern::compile(&"a".repeat(LONGEST_SOURCE + 1), false).is_none());
        assert!(Pattern::compile("(((a{999}){999}){999})", false).is_none());
        assert!(Pattern::compile("(?!b)(((){999}){999}){999}", false).is_none());
    }
    #[test]
    fn a_pattern_that_cannot_finish_gives_up_and_leaves_no_budget() {
        let prose = "the quick brown fox foo\n".repeat(1_250);
        let line = prose.replace('\n', " ");
        for (source, text) in [
            ("(a|b|ab)*(?!d)c", "ab".repeat(28).as_str()),
            (r"(?=[\s\S]*zzz)foo", &prose),
            (r"(?:\w+ (?!.*zzz))*Q", &line),
        ] {
            let pattern = Pattern::compile(source, false).expect("a fine pattern");
            let budget = Cell::new(budget_for(text.len()));
            assert!(pattern.spans(text, &budget).is_empty(), "{source}");
            assert_eq!(budget.get(), 0, "{source}");
            assert!(pattern.spans("abc foo zzz", &budget).is_empty(), "{source}");
        }
        assert_eq!(budget_for(usize::MAX), 100_000_000);
    }
    #[test]
    fn a_word_after_a_long_line_with_none_is_found() {
        let text = format!("{}\nabc9Q!", "aB3xY9+k".repeat(40_000));
        assert_eq!(found(r"[a-z]+\d(?!x)Q!", false, &text), ["abc9Q!"]);
    }
}
