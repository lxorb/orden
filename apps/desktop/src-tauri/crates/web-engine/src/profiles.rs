use std::path::Path;

pub const ROOT: &str = "chromium";
pub const APP_PROFILE: &str = "app";
pub const STORE_PROFILE: &str = "store-";
pub const LONGEST_STORE_NAME: usize = 160;
const STORE_PREFIXES: [&str; 3] = ["note_", "space_", "site_"];
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct StoreName(String);
impl StoreName {
    pub fn parse(asked: Option<&str>) -> Result<Option<Self>, String> {
        let Some(name) = asked.filter(|one| !one.is_empty()) else {
            return Ok(None);
        };
        let fine = name.len() <= LONGEST_STORE_NAME
            && STORE_PREFIXES
                .iter()
                .any(|prefix| name.starts_with(prefix) && name.len() > prefix.len())
            && name.bytes().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'.' | b'-' | b'_')
            })
            && !name.ends_with('_');
        if fine {
            Ok(Some(Self(name.to_owned())))
        } else {
            Err("that is not a store a web tab can be in".to_owned())
        }
    }
    #[must_use]
    pub fn of_profile(profile: &Path) -> Option<Self> {
        let name = profile.file_name()?.to_str()?.strip_prefix(STORE_PROFILE)?;
        Self::parse(Some(name)).ok().flatten()
    }
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}
