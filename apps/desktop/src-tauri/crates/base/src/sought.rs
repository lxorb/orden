use std::borrow::Cow;
use std::sync::LazyLock;

use icu_normalizer::ComposingNormalizerBorrowed;

static READ: LazyLock<Vec<(char, char)>> = LazyLock::new(|| {
    let table = include_str!("../../../../../../packages/markdown/src/alike.json");
    let rows: Vec<(String, char)> = serde_json::from_str(table).unwrap_or_default();
    let mut read: Vec<_> =
        rows.iter().flat_map(|(written, read)| written.chars().map(|one| (one, *read))).collect();
    read.sort_unstable();
    read
});
#[must_use]
pub fn composed(text: &str) -> Cow<'_, str> {
    ComposingNormalizerBorrowed::new_nfc().normalize(text)
}
#[must_use]
pub fn fold_char(one: char) -> char {
    if one.is_ascii() {
        return one.to_ascii_lowercase();
    }
    if let Some((_, read)) =
        READ.binary_search_by_key(&one, |(written, _)| *written).ok().and_then(|at| READ.get(at))
    {
        return *read;
    }
    let mut lower = one.to_lowercase();
    match (lower.next(), lower.next()) {
        (Some(only), None) => only,
        _ => one,
    }
}
#[must_use]
pub fn fold(text: &str) -> String {
    text.chars().map(fold_char).collect()
}
#[must_use]
pub fn sought(text: &str) -> String {
    fold(&composed(text))
}
#[cfg(test)]
mod tests {
    #[test]
    fn words_are_sought_by_the_one_table() {
        let table = include_str!("../../../../../../packages/markdown/src/sought-table.json");
        let rows: Vec<(String, String)> = serde_json::from_str(table).expect("the table parses");
        for (written, read) in rows {
            assert_eq!(super::sought(&written), read, "{written}");
        }
    }
}
