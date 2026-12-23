use std::fmt::Write as _;

pub fn is_id(word: &str, most: usize) -> bool {
    (1..=most).contains(&word.len())
        && word.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}
pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut out, byte| {
        let _ = write!(out, "{byte:02x}");
        out
    })
}
pub fn uuid(mut random: [u8; 16]) -> String {
    random[6] = (random[6] & 0x0f) | 0x40;
    random[8] = (random[8] & 0x3f) | 0x80;
    let groups = [&random[..4], &random[4..6], &random[6..8], &random[8..10], &random[10..]];
    groups.map(hex).join("-")
}
pub fn percent_decoded(text: &str) -> Vec<u8> {
    percent_encoding::percent_decode_str(text).collect()
}
#[cfg(test)]
mod tests {
    use super::{hex, is_id, percent_decoded, uuid};

    #[test]
    fn an_id_is_never_a_way_to_another_file() {
        for good in ["a", "5f0c1d7e-2b8a-4c1e-9d3f-0a1b2c3d4e5f", "codex_2", &"x".repeat(64)] {
            assert!(is_id(good, 64), "{good}");
        }
        for bad in ["", "..", "../x", "a/b", "a\\b", "C:", "name.db", "\u{e9}", &"x".repeat(65)] {
            assert!(!is_id(bad, 64), "{bad}");
        }
    }
    #[test]
    fn bytes_are_said_as_two_letters_each() {
        assert_eq!(hex(&[0, 0x0f, 0xff]), "000fff");
        assert_eq!(uuid([0xff; 16]), "ffffffff-ffff-4fff-bfff-ffffffffffff");
    }
    #[test]
    fn a_percent_that_names_no_byte_is_text() {
        assert_eq!(percent_decoded("a%20b%zz 100%"), b"a b%zz 100%");
    }
}
