use serde_json::{json, Value};

const ALT: u8 = 1;
const CONTROL: u8 = 2;
const META: u8 = 4;
const SHIFT: u8 = 8;
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Key {
    pub name: String,
    pub code: String,
    pub windows_code: u32,
    pub text: Option<String>,
    pub modifiers: u8,
}
impl Key {
    pub fn events(&self) -> [Value; 2] {
        let up = json!({
            "type": "keyUp",
            "modifiers": self.modifiers,
            "key": self.name,
            "code": self.code,
            "windowsVirtualKeyCode": self.windows_code,
            "nativeVirtualKeyCode": self.windows_code,
        });
        let mut down = up.clone();
        down["type"] = json!(if self.text.is_some() { "keyDown" } else { "rawKeyDown" });
        for text in ["text", "unmodifiedText"] {
            down[text] = json!(self.text.as_deref().unwrap_or_default());
        }
        [down, up]
    }
    pub fn opens_a_picker(&self) -> bool {
        matches!(self.name.as_str(), " " | "Enter" | "F4")
            || (matches!(self.name.as_str(), "ArrowDown" | "ArrowUp") && self.modifiers & ALT != 0)
    }
    pub fn changes_words(&self) -> bool {
        self.text.is_some()
            || matches!(self.name.as_str(), "Backspace" | "Delete")
            || (self.modifiers & (CONTROL | META) != 0
                && matches!(self.name.to_ascii_lowercase().as_str(), "v" | "x"))
    }
    pub fn submits(&self) -> bool {
        self.name == "Enter" && self.modifiers & (CONTROL | ALT | META) == 0
    }
    pub fn judged_by_the_page(&self) -> bool {
        self.changes_words() || self.sends() || self.submits() || self.presses()
    }
    pub fn presses(&self) -> bool {
        matches!(self.name.as_str(), " " | "Enter")
    }
    pub fn sends(&self) -> bool {
        self.name == "Enter" && self.modifiers & (ALT | SHIFT) == 0
    }
}
pub fn chord(said: &str) -> Result<Key, String> {
    let said = said.trim();
    if said.is_empty() {
        return Err("say which key".into());
    }
    let (held, last) = match said.strip_suffix("++") {
        Some(front) => (front, "+"),
        None => match said.rsplit_once('+') {
            Some((front, last)) if !last.is_empty() => (front, last),
            _ => ("", said),
        },
    };
    let mut modifiers = 0u8;
    for one in held.split('+').filter(|one| !one.is_empty()) {
        modifiers |= match one.to_ascii_lowercase().as_str() {
            "alt" | "option" => ALT,
            "control" | "ctrl" | "controlormeta" => CONTROL,
            "meta" | "command" | "cmd" | "win" | "super" => META,
            "shift" => SHIFT,
            _ => return Err(format!("{one} is not a modifier: Alt, Control, Meta or Shift")),
        };
    }
    let mut key = named(last).ok_or_else(|| format!("{last} is not a key name"))?;
    key.modifiers = modifiers;
    if modifiers & (CONTROL | ALT | META) != 0 {
        key.text = None;
    } else if modifiers & SHIFT != 0 {
        key.text = key.text.map(|text| text.to_uppercase());
        if key.name.chars().count() == 1 {
            key.name = key.name.to_uppercase();
        }
    }
    Ok(key)
}
fn plain(name: &str, code: &str, windows_code: u32, text: Option<&str>) -> Key {
    let text = text.map(str::to_owned);
    Key { name: name.to_owned(), code: code.to_owned(), windows_code, text, modifiers: 0 }
}
fn named(name: &str) -> Option<Key> {
    let lower = name.to_ascii_lowercase();
    Some(match lower.as_str() {
        "enter" | "return" => plain("Enter", "Enter", 13, Some("\r")),
        "tab" => plain("Tab", "Tab", 9, None),
        "escape" | "esc" => plain("Escape", "Escape", 27, None),
        "backspace" => plain("Backspace", "Backspace", 8, None),
        "delete" | "del" => plain("Delete", "Delete", 46, None),
        "insert" => plain("Insert", "Insert", 45, None),
        "space" | " " => plain(" ", "Space", 32, Some(" ")),
        "arrowup" | "up" => plain("ArrowUp", "ArrowUp", 38, None),
        "arrowdown" | "down" => plain("ArrowDown", "ArrowDown", 40, None),
        "arrowleft" | "left" => plain("ArrowLeft", "ArrowLeft", 37, None),
        "arrowright" | "right" => plain("ArrowRight", "ArrowRight", 39, None),
        "home" => plain("Home", "Home", 36, None),
        "end" => plain("End", "End", 35, None),
        "pageup" => plain("PageUp", "PageUp", 33, None),
        "pagedown" => plain("PageDown", "PageDown", 34, None),
        _ => return function_key(&lower).or_else(|| character(name)),
    })
}
fn function_key(lower: &str) -> Option<Key> {
    let number: u32 = lower.strip_prefix('f')?.parse().ok()?;
    let name = format!("F{number}");
    (1..=12).contains(&number).then(|| plain(&name, &name, 111 + number, None))
}
fn character(name: &str) -> Option<Key> {
    let mut chars = name.chars();
    let one = chars.next()?.to_ascii_lowercase();
    if chars.next().is_some() {
        return None;
    }
    let upper = one.to_ascii_uppercase();
    let lettered = format!("Key{upper}");
    let numbered = format!("Digit{one}");
    let (code, windows_code) = match one {
        'a'..='z' => (lettered.as_str(), u32::from(upper)),
        '0'..='9' => (numbered.as_str(), u32::from(one)),
        '+' | '=' => ("Equal", 187),
        '-' => ("Minus", 189),
        ',' => ("Comma", 188),
        '.' => ("Period", 190),
        '/' => ("Slash", 191),
        ';' => ("Semicolon", 186),
        '\'' => ("Quote", 222),
        '[' => ("BracketLeft", 219),
        ']' => ("BracketRight", 221),
        '\\' => ("Backslash", 220),
        '`' => ("Backquote", 192),
        _ => ("", 0),
    };
    let one = one.to_string();
    Some(plain(&one, code, windows_code, Some(&one)))
}
#[cfg(test)]
mod tests {
    use super::*;

    fn only(does: fn(&Key) -> bool, these: &[&str], not: &[&str]) {
        for said in these.iter().chain(not) {
            assert_eq!(does(&chord(said).expect(said)), these.contains(said), "{said}");
        }
    }
    #[test]
    fn what_a_key_does_to_a_page_is_told_from_its_name_and_what_is_held() {
        only(
            Key::changes_words,
            &["a", "Shift+B", "Enter", "Backspace", "Delete", "Control+V", "Meta+x"],
            &["Tab", "Shift+Tab", "Escape", "ArrowDown", "Control+A", "Control+C"],
        );
        only(
            Key::judged_by_the_page,
            &["Control+Space", "Alt+Space", "Meta+Space", "Space", "Enter", "a"],
            &["Tab", "Escape", "ArrowDown"],
        );
        only(
            Key::presses,
            &["Space", "Enter", "Shift+Enter", "Control+Enter", "Control+Space"],
            &["Tab", "a", "Escape", "ArrowDown"],
        );
        only(Key::opens_a_picker, &["Space", "Alt+ArrowDown"], &["ArrowDown"]);
        only(Key::submits, &["Enter", "Shift+Enter"], &["Control+Enter", "a"]);
        let new_line = ["Shift+Enter", "Alt+Enter", "a"];
        only(Key::sends, &["Enter", "Control+Enter", "Meta+Enter"], &new_line);
    }
    #[test]
    fn enter_types_a_return() {
        let key = chord("Enter").expect("key");
        assert_eq!(key.windows_code, 13);
        assert_eq!(key.text.as_deref(), Some("\r"));
        let [down, up] = key.events();
        assert_eq!(down["type"], "keyDown");
        assert_eq!(up["type"], "keyUp");
    }
    #[test]
    fn a_chord_holds_its_modifiers_and_types_nothing() {
        let key = chord("Control+A").expect("key");
        assert_eq!(key.name, "a");
        assert_eq!(key.code, "KeyA");
        assert_eq!(key.windows_code, 65);
        assert_eq!(key.modifiers, CONTROL);
        assert_eq!(key.text, None);
        assert_eq!(key.events()[0]["type"], "rawKeyDown");
        let shifted = chord("Shift+Tab").expect("key");
        assert_eq!(shifted.modifiers, SHIFT);
        assert_eq!(chord("Shift+a").expect("key").text.as_deref(), Some("A"));
        assert_eq!(chord("Control++").expect("key").name, "+");
        assert_eq!(chord("Control+Shift+R").expect("key").modifiers, CONTROL | SHIFT);
    }
    #[test]
    fn a_name_that_is_not_a_key_is_refused() {
        assert!(chord("").is_err());
        assert!(chord("Hyper+A").is_err());
        assert!(chord("Banana").is_err());
        assert_eq!(chord("F5").expect("key").windows_code, 116);
        assert!(chord("F13").is_err());
    }
}
