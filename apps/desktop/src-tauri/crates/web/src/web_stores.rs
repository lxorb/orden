use orden_web_engine::StoreName;

pub const STORES: &str = "web-stores";
pub fn named(asked: Option<&str>) -> Result<Option<&str>, String> {
    StoreName::parse(asked).map(|name| name.and(asked))
}
pub fn of_profile(profile: &std::path::Path) -> Option<String> {
    StoreName::of_profile(profile).map(|one| one.as_str().to_owned())
}
