pub type Switch = (String, Option<String>);
pub const DISABLED_FEATURES: [&str; 5] = [
    "AdTagging",
    "TouchpadOverscrollHistoryNavigation",
    "HideCursorWhileTyping",
    "OmniboxOnDeviceHeadProviderIncognito",
    "OmniboxOnDeviceHeadProviderNonIncognito",
];
pub const ENABLED_FEATURES: &[&str] =
    if cfg!(any(target_os = "linux", windows)) { &["OverlayScrollbar:mode/overlay"] } else { &[] };
pub const OWN: &str = if cfg!(target_os = "linux") {
    concat!(
        "overscroll-history-navigation=0,noerrdialogs,disable-backgrounding-occluded-windows,",
        "--force-device-scale-factor=1",
    )
} else {
    "overscroll-history-navigation=0,noerrdialogs"
};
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
#[must_use]
pub fn debug_port(asked: Option<&str>) -> Option<u16> {
    asked.and_then(|port| port.parse::<u16>().ok()).filter(|port| *port >= 1024)
}
