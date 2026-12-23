use orden_base::kept::Word;
use std::path::Path;
use std::sync::OnceLock;

pub static CHOICE: Word = Word::new("pages-inside");
static AT_LAUNCH: OnceLock<bool> = OnceLock::new();
pub fn wanted(config: &Path) -> bool {
    *AT_LAUNCH.get_or_init(|| CHOICE.is(config, "1"))
}
