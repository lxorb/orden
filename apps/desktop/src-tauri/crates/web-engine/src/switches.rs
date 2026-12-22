pub type Switch = (String, Option<String>);
pub const ENGINE_SWIPE: (&str, &str, &str) =
    ("TouchpadOverscrollHistoryNavigation", "overscroll-history-navigation", "0");
pub const POINTER_HIDING: &str = "HideCursorWhileTyping";
#[must_use]
pub fn draws_out_of_the_way() -> Option<Switch> {
    cfg!(target_os = "linux").then(|| ("--disable-backgrounding-occluded-windows".to_owned(), None))
}
#[must_use]
pub fn overlay_scrollbars() -> Option<&'static str> {
    (cfg!(target_os = "linux") || cfg!(windows)).then_some("OverlayScrollbar:mode/overlay")
}
#[must_use]
pub fn switches(written: &str) -> Vec<Switch> {
    written
        .split(',')
        .map(str::trim)
        .filter(|one| !one.is_empty())
        .map(|one| match one.split_once('=') {
            Some((key, value)) => (key.to_owned(), Some(value.to_owned())),
            None => (format!("--{}", one.trim_start_matches('-')), None),
        })
        .collect()
}
#[must_use]
pub fn from_run(drive: bool, name: &str) -> Option<String> {
    drive.then(|| std::env::var(name).ok()).flatten()
}
