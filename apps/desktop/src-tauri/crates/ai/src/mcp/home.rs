use std::path::PathBuf;
use std::sync::OnceLock;

pub struct Named {
    pub identifier: &'static str,
    pub version: &'static str,
}
static NAMED: OnceLock<Named> = OnceLock::new();
pub fn name(named: Named) {
    let _ = NAMED.set(named);
}
pub fn version() -> &'static str {
    NAMED.get().map_or("", |named| named.version)
}
pub fn config_dir() -> Option<PathBuf> {
    let identifier = NAMED.get()?.identifier;
    dirs::config_dir().map(|base| base.join(identifier))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_folder_is_named_after_the_identifier() {
        name(Named { identifier: "so.orden.Test", version: "1.0.0" });
        assert_eq!(version(), "1.0.0");
        if let Some(dir) = config_dir() {
            assert!(dir.ends_with("so.orden.Test"));
        }
    }
}
