use std::borrow::Cow;
use std::str::from_utf8;

const MARK: char = '\u{feff}';
const HEAD: usize = 8192;
const NAMED: [char; 32] = [
    '€', '\u{81}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{8d}', 'Ž', '\u{8f}',
    '\u{90}', '‘', '’', '“', '”', '•', '–', '\u{2014}', '˜', '™', 'š', '›', 'œ', '\u{9d}', 'ž',
    'Ÿ',
];
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Encoding {
    Utf8,
    Utf16Le,
    Utf16Be,
    Windows1252,
}
pub fn words_in(bytes: &[u8]) -> Option<String> {
    let (words, _) = decoded(bytes)?;
    Some(match words.strip_prefix(MARK) {
        Some(rest) => rest.to_owned(),
        None => words.into_owned(),
    })
}
pub fn rewritten(read: &[u8], content: &str) -> Option<Vec<u8>> {
    let (words, encoding) = decoded(read)?;
    let next = shaped(crlf_in(words.as_bytes()), words.starts_with(MARK), content);
    if encoding == Encoding::Utf8 {
        return Some(next.into_bytes());
    }
    let bytes = encoded(&next, encoding)?;
    decoded(&bytes).is_some_and(|(back, _)| back == next).then_some(bytes)
}
pub fn text_in(bytes: &[u8], cut: bool) -> Option<String> {
    let bytes = if cut { &bytes[..last_whole(bytes)] } else { bytes };
    let words = match wide_mark(bytes) {
        [0xff, _] => wide(bytes, u16::from_le_bytes)?,
        [0xfe, _] => wide(bytes, u16::from_be_bytes)?,
        _ => from_utf8(bytes).ok()?.to_owned(),
    };
    Some(words.replace('\0', ""))
}
fn last_whole(bytes: &[u8]) -> usize {
    let unit = match wide_mark(bytes) {
        [0xff, _] => u16::from_le_bytes,
        [0xfe, _] => u16::from_be_bytes,
        _ => {
            return from_utf8(bytes)
                .err()
                .filter(|why| why.error_len().is_none())
                .map_or(bytes.len(), |why| why.valid_up_to())
        }
    };
    let (pairs, _) = bytes.as_chunks();
    let half = pairs.last().is_some_and(|last| (0xd800..0xdc00).contains(&unit(*last)));
    (pairs.len() - usize::from(half)) * 2
}
pub fn wide_mark(bytes: &[u8]) -> &[u8] {
    if matches!(bytes, [0xff, 0xfe, ..] | [0xfe, 0xff, ..]) {
        &bytes[..2]
    } else {
        &[]
    }
}
pub fn like(before: &[u8], words: &str) -> Vec<u8> {
    let words_only = words.strip_prefix(MARK).unwrap_or(words);
    match wide_mark(before) {
        [0xff, _] => words_only.encode_utf16().flat_map(u16::to_le_bytes).collect(),
        [0xfe, _] => words_only.encode_utf16().flat_map(u16::to_be_bytes).collect(),
        _ => words.as_bytes().to_vec(),
    }
}
fn decoded(bytes: &[u8]) -> Option<(Cow<'_, str>, Encoding)> {
    if let Ok(words) = from_utf8(bytes) {
        return Some((words.into(), Encoding::Utf8));
    }
    let (words, encoding) = match bytes {
        [0xff, 0xfe, ..] => (wide(bytes, u16::from_le_bytes)?, Encoding::Utf16Le),
        [0xfe, 0xff, ..] => (wide(bytes, u16::from_be_bytes)?, Encoding::Utf16Be),
        _ if western(bytes) => {
            (bytes.iter().map(|byte| letter(*byte)).collect(), Encoding::Windows1252)
        }
        _ => return None,
    };
    let text = |one: char| !one.is_control() || matches!(one, '\t' | '\n' | '\r' | '\u{c}');
    words.chars().all(text).then_some((words.into(), encoding))
}
fn encoded(words: &str, encoding: Encoding) -> Option<Vec<u8>> {
    match encoding {
        Encoding::Utf8 => Some(words.as_bytes().to_vec()),
        Encoding::Utf16Le => Some(words.encode_utf16().flat_map(u16::to_le_bytes).collect()),
        Encoding::Utf16Be => Some(words.encode_utf16().flat_map(u16::to_be_bytes).collect()),
        Encoding::Windows1252 => words.chars().map(byte).collect(),
    }
}
fn wide(bytes: &[u8], unit: fn([u8; 2]) -> u16) -> Option<String> {
    let (pairs, rest) = bytes.as_chunks();
    let units: Vec<u16> = pairs.iter().map(|pair| unit(*pair)).collect();
    String::from_utf16(&units).ok().filter(|_| rest.is_empty())
}
fn western(bytes: &[u8]) -> bool {
    let (mut alone, mut joined) = (0, 0);
    for piece in bytes.utf8_chunks() {
        alone += piece.invalid().len();
        joined += piece.valid().chars().filter(|one| !one.is_ascii()).count();
    }
    alone > joined
        && bytes.iter().filter(|byte| byte.is_ascii_alphabetic()).count() > alone + joined
}
fn letter(byte: u8) -> char {
    match byte {
        0x80..=0x9f => NAMED[usize::from(byte - 0x80)],
        _ => char::from(byte),
    }
}
fn byte(letter: char) -> Option<u8> {
    let same = |byte: &u8| self::letter(*byte) == letter;
    u8::try_from(letter).ok().filter(same).or_else(|| (0x80..=0x9f).find(same))
}
fn shaped(crlf: bool, marked: bool, content: &str) -> String {
    let body =
        if crlf { content.replace("\r\n", "\n").replace('\n', "\r\n") } else { content.to_owned() };
    if marked && !body.starts_with(MARK) {
        format!("{MARK}{body}")
    } else {
        body
    }
}
fn crlf_in(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(HEAD)];
    head.iter().position(|byte| *byte == b'\n').is_some_and(|at| at > 0 && head[at - 1] == b'\r')
}

#[cfg(test)]
mod tests {
    use super::{byte, decoded, encoded, letter, like, rewritten, text_in, words_in};

    #[test]
    fn whatever_reads_as_words_goes_back_to_the_same_bytes() {
        let same = |bytes: &[u8]| {
            let Some((words, encoding)) = decoded(bytes) else {
                return false;
            };
            assert_eq!(encoded(&words, encoding).as_deref(), Some(bytes), "{encoding:?}");
            true
        };
        for one in 0..=u8::MAX {
            assert_eq!(byte(letter(one)), Some(one));
            assert!(same(&[b"plain ", &[one][..], b" words"].concat()) || one >= 0x80);
        }
        for unit in 0..=u16::MAX {
            let pair = (0xd800..0xe000).contains(&unit);
            let control = char::from_u32(unit.into())
                .is_some_and(|one| one.is_control() && !"\t\n\r\u{c}".contains(one));
            for (mark, bytes) in
                [([0xff, 0xfe], unit.to_le_bytes()), ([0xfe, 0xff], unit.to_be_bytes())]
            {
                assert_eq!(same(&[mark, bytes].concat()), !pair && !control, "{unit:x}");
            }
        }
        assert!(same(b"\xff\xfe\x3d\xd8\x00\xde"));
        assert!(same(b"\xef\xbb\xbfmarked"));
    }
    #[test]
    fn bytes_whose_encoding_is_not_sure_are_not_words() {
        for bytes in [
            &b"\xff\xfea"[..],
            b"\xff\xfe\0\0a\0\0\0",
            b"cut in the middle: \xc3\xa9 \xc3\xa8 \xc3",
            b"a \x81 no code page names",
            b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR",
            b"\xcf\xf0\xe8\xe2\xe5\xf2 md",
        ] {
            assert_eq!(words_in(bytes), None, "{bytes:?}");
        }
        assert_eq!(
            words_in(b"\xe0 la carte \x96 5 \x80").as_deref(),
            Some("\u{e0} la carte \u{2013} 5 \u{20ac}")
        );
    }
    #[test]
    fn a_text_is_a_text_wherever_it_is_cut() {
        let words = "\u{feff}\u{1b}[1mcaf\u{e9} \u{4f60}\u{1f426} end";
        for before in [&b""[..], b"\xff\xfe", b"\xfe\xff"] {
            let bytes = [before, &like(before, words)].concat();
            assert_eq!(text_in(&bytes, false).as_deref(), Some(words));
            for end in 2..=bytes.len() {
                let part = text_in(&bytes[..end], true);
                assert!(part.is_some_and(|part| words.starts_with(&part)), "{before:?} {end}");
            }
        }
        for bytes in [&b"\xef\xbb\xbfa\0b"[..], b"\xff\xfea\0\0\0b\0"] {
            assert_eq!(text_in(bytes, false).as_deref(), Some("\u{feff}ab"));
        }
        for bytes in [&b"\x89PNG\r\n"[..], b"broken \xe9 inside", b"d\xe9j\xe0 vu"] {
            assert_eq!((text_in(bytes, true), text_in(bytes, false)), (None, None), "{bytes:?}");
        }
    }
    #[test]
    fn words_go_back_as_they_were_kept_or_not_at_all() {
        let wide =
            |words: &str| -> Vec<u8> { words.encode_utf16().flat_map(u16::to_le_bytes).collect() };
        assert_eq!(rewritten(&wide("\u{feff}a\r\n"), "b\n"), Some(wide("\u{feff}b\r\n")));
        assert_eq!(words_in(&wide("\u{feff}a")).as_deref(), Some("a"));
        let french = b"d\xe9j\xe0 vu";
        assert_eq!(rewritten(french, "vu").as_deref(), Some(&b"vu"[..]));
        assert_eq!(rewritten(french, "\u{4f60}"), None);
        assert_eq!(rewritten(french, "the words \u{c9}\u{bb}"), None);
        let long = format!("{}\r\nafter\r\n", "x".repeat(super::HEAD * 2));
        assert_eq!(rewritten(long.as_bytes(), "a\nb"), Some(b"a\nb".to_vec()));
    }
}
