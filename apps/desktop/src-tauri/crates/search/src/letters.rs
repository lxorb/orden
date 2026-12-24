use std::collections::HashMap;
use std::sync::LazyLock;

use icu_properties::props::{GeneralCategory, GeneralCategoryGroup, Script};
use icu_properties::script::ScriptWithExtensions;
use icu_properties::{CodePointMapData, CodePointSetData, PropertyParser};

pub(crate) type Set = Vec<(char, char)>;
pub(crate) const DIGIT: [(char, char); 1] = [('0', '9')];
pub(crate) const WORD: [(char, char); 4] = [('0', '9'), ('A', 'Z'), ('_', '_'), ('a', 'z')];
pub(crate) const SPACE: [(char, char); 10] = [
    ('\t', '\r'),
    (' ', ' '),
    ('\u{a0}', '\u{a0}'),
    ('\u{1680}', '\u{1680}'),
    ('\u{2000}', '\u{200a}'),
    ('\u{2028}', '\u{2029}'),
    ('\u{202f}', '\u{202f}'),
    ('\u{205f}', '\u{205f}'),
    ('\u{3000}', '\u{3000}'),
    ('\u{feff}', '\u{feff}'),
];
pub(crate) const ENDS_A_LINE: [(char, char); 3] =
    [('\n', '\n'), ('\r', '\r'), ('\u{2028}', '\u{2029}')];
const LAST_WITH_CASE: char = '\u{1ffff}';
static CASES: LazyLock<HashMap<char, Set>> = LazyLock::new(|| {
    let mut alike = HashMap::<char, Set>::new();
    for one in '\0'..=LAST_WITH_CASE {
        let into = folds(one);
        if into != one {
            alike.entry(into).or_insert_with(|| vec![(into, into)]).push((one, one));
        }
    }
    alike
});

fn alone(mut said: impl Iterator<Item = char>, or: char) -> char {
    said.next().filter(|_| said.next().is_none()).unwrap_or(or)
}
fn upper(one: char) -> char {
    alone(one.to_uppercase(), one)
}
fn lower(one: char) -> char {
    alone(one.to_lowercase(), one)
}
fn folds(one: char) -> char {
    if one == '\u{131}' {
        one
    } else {
        lower(upper(one))
    }
}
fn after(one: char) -> Option<char> {
    (one..=char::MAX).nth(1)
}
fn before(one: char) -> Option<char> {
    ('\0'..=one).nth_back(1)
}
pub(crate) fn merged(mut set: Set) -> Set {
    set.sort_unstable();
    set.dedup_by(|next, held| {
        let joins = next.0 <= held.1 || after(held.1) == Some(next.0);
        if joins {
            held.1 = held.1.max(next.1);
        }
        joins
    });
    set
}
pub(crate) fn not(set: Set) -> Set {
    let mut others = Set::new();
    let mut from = Some('\0');
    for (first, last) in merged(set) {
        if let (Some(from), Some(to)) = (from, before(first)) {
            if from <= to {
                others.push((from, to));
            }
        }
        from = after(last);
    }
    others.extend(from.map(|from| (from, char::MAX)));
    others
}
pub(crate) fn folded(set: Set) -> Set {
    let mut set = merged(set);
    let held = |(one, _): &(char, char)| holds(&set, *one);
    let more: Set = match *set {
        [(one, last)] if one == last => CASES.get(&folds(one)).cloned().unwrap_or_default(),
        _ => CASES.values().filter(|alike| alike.iter().any(held)).flatten().copied().collect(),
    };
    set.extend(more);
    merged(set)
}
pub(crate) fn holds(set: &[(char, char)], one: char) -> bool {
    let after = set.partition_point(|(_, last)| *last < one);
    set.get(after).is_some_and(|(first, _)| *first <= one)
}
pub(crate) fn named(said: &str) -> Option<Set> {
    let category = |name: &str| {
        let group = PropertyParser::<GeneralCategoryGroup>::new().get_strict(name)?;
        Some(set_of(CodePointMapData::<GeneralCategory>::new().iter_ranges_for_group(group)))
    };
    let script = |name: &str| PropertyParser::<Script>::new().get_strict(name);
    match said.split_once('=') {
        Some(("General_Category" | "gc", name)) => category(name),
        Some(("Script" | "sc", name)) => {
            Some(set_of(CodePointMapData::<Script>::new().iter_ranges_for_value(script(name)?)))
        }
        Some(("Script_Extensions" | "scx", name)) => {
            Some(set_of(ScriptWithExtensions::new().get_script_extensions_ranges(script(name)?)))
        }
        Some(_) => None,
        None if said == "Any" => Some(vec![('\0', char::MAX)]),
        None if said == "ASCII" => Some(vec![('\0', '\x7f')]),
        None if said == "Assigned" => category("Cn").map(not),
        None => category(said).or_else(|| {
            let set = CodePointSetData::new_for_ecma262(said.as_bytes())?;
            Some(set_of(set.iter_ranges()))
        }),
    }
}
fn set_of(ranges: impl Iterator<Item = std::ops::RangeInclusive<u32>>) -> Set {
    let near = |one: u32, or: char| char::from_u32(one).unwrap_or(or);
    ranges
        .map(|one| (near(*one.start(), '\u{e000}'), near(*one.end(), '\u{d7ff}')))
        .filter(|(first, last)| first <= last)
        .collect()
}
#[cfg(test)]
mod tests {
    use super::{holds, SPACE};
    use crate::blank;

    #[test]
    fn a_space_is_the_same_letter_to_a_pattern_and_to_a_line() {
        assert_eq!(('\0'..=char::MAX).find(|one| blank(*one) != holds(&SPACE, *one)), None);
    }
}
