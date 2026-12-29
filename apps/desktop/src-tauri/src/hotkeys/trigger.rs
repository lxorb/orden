pub struct Key {
    name: String,
    pub keysym: u32,
    pub place: Option<u8>,
}
pub struct Combination {
    pub held: [bool; 4],
    pub key: Key,
}
const MODIFIERS: [(&str, &str); 4] =
    [("Control", "CTRL"), ("Super", "LOGO"), ("Alt", "ALT"), ("Shift", "SHIFT")];
pub fn read(accelerator: &str) -> Option<Combination> {
    let mut parts = accelerator.split('+');
    let key = key(parts.next_back()?)?;
    let mut held = [false; 4];
    for part in parts {
        held[MODIFIERS.iter().position(|(said, _)| *said == part)?] = true;
    }
    Some(Combination { held, key })
}
pub fn preferred(accelerator: &str) -> Option<String> {
    let Combination { held, key } = read(accelerator)?;
    let modifiers =
        MODIFIERS.iter().zip(held).filter(|(_, held)| *held).map(|((_, name), _)| *name);
    Some(modifiers.chain([key.name.as_str()]).collect::<Vec<_>>().join("+"))
}
const ROWS: [(u8, &str); 4] =
    [(2, "1234567890-="), (16, "QWERTYUIOP[]"), (30, "ASDFGHJKL;'`"), (43, r"\ZXCVBNM,./")];
const NAMED: [(&str, &str, u32); 29] = [
    ("Space", "space", 0x20),
    ("Quote", "apostrophe", 0x27),
    ("Comma", "comma", 0x2c),
    ("Minus", "minus", 0x2d),
    ("Period", "period", 0x2e),
    ("Slash", "slash", 0x2f),
    ("Semicolon", "semicolon", 0x3b),
    ("Equal", "equal", 0x3d),
    ("BracketLeft", "bracketleft", 0x5b),
    ("Backslash", "backslash", 0x5c),
    ("BracketRight", "bracketright", 0x5d),
    ("Backquote", "grave", 0x60),
    ("Backspace", "BackSpace", 0xff08),
    ("Tab", "Tab", 0xff09),
    ("Enter", "Return", 0xff0d),
    ("Pause", "Pause", 0xff13),
    ("ScrollLock", "Scroll_Lock", 0xff14),
    ("Escape", "Escape", 0xff1b),
    ("Home", "Home", 0xff50),
    ("ArrowLeft", "Left", 0xff51),
    ("ArrowUp", "Up", 0xff52),
    ("ArrowRight", "Right", 0xff53),
    ("ArrowDown", "Down", 0xff54),
    ("PageUp", "Page_Up", 0xff55),
    ("PageDown", "Page_Down", 0xff56),
    ("End", "End", 0xff57),
    ("PrintScreen", "Print", 0xff61),
    ("Insert", "Insert", 0xff63),
    ("Delete", "Delete", 0xffff),
];
const F1: u32 = 0xffbe;
fn key(said: &str) -> Option<Key> {
    let number =
        || said.strip_prefix('F')?.parse::<u32>().ok().filter(|one| (1..=24).contains(one));
    let (name, keysym) = if let [one] = said.strip_prefix("Digit").unwrap_or(said).as_bytes() {
        let one = Some(*one).filter(u8::is_ascii_alphanumeric)?;
        (char::from(one.to_ascii_lowercase()).to_string(), u32::from(one.to_ascii_uppercase()))
    } else if let Some(number) = number() {
        (said.to_owned(), F1 + number - 1)
    } else {
        let (_, name, keysym) = NAMED.into_iter().find(|(one, ..)| *one == said)?;
        (name.to_owned(), keysym)
    };
    Some(Key { name, keysym, place: place(keysym) })
}
fn place(keysym: u32) -> Option<u8> {
    ROWS.into_iter().find_map(|(first, row)| {
        let at = row.bytes().position(|one| u32::from(one) == keysym)?;
        Some(first + u8::try_from(at).ok()?)
    })
}
#[cfg(test)]
mod tests {
    use super::preferred;

    #[test]
    fn modifiers_go_by_their_capitals_and_the_key_by_its_xkb_name() {
        assert_eq!(preferred("Control+Alt+Space").as_deref(), Some("CTRL+ALT+space"));
        assert_eq!(
            preferred("Control+Super+Alt+Shift+K").as_deref(),
            Some("CTRL+LOGO+ALT+SHIFT+k")
        );
        assert_eq!(preferred("Alt+Digit1").as_deref(), Some("ALT+1"));
        assert_eq!(preferred("F5").as_deref(), Some("F5"));
        assert_eq!(preferred("Control+PageDown").as_deref(), Some("CTRL+Page_Down"));
        assert_eq!(preferred("Control+Quote").as_deref(), Some("CTRL+apostrophe"));
    }
    #[test]
    fn the_keys_above_the_arrows_go_by_their_xkb_names() {
        assert_eq!(preferred("Control+Insert").as_deref(), Some("CTRL+Insert"));
        assert_eq!(preferred("Alt+Pause").as_deref(), Some("ALT+Pause"));
        assert_eq!(preferred("Alt+ScrollLock").as_deref(), Some("ALT+Scroll_Lock"));
        assert_eq!(preferred("Control+PrintScreen").as_deref(), Some("CTRL+Print"));
    }
    #[test]
    fn a_key_it_has_no_name_for_is_no_preference() {
        assert_eq!(preferred("Control+Hyper+K"), None);
        assert_eq!(preferred("Control+Numpad7"), None);
        assert_eq!(preferred(""), None);
    }
}
