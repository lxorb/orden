mod bin;
pub mod changes;
pub mod jobs;
pub mod kinds;
pub mod listing;
pub mod reach;
pub mod watch;

pub fn lent(app: &tauri::AppHandle, path: &str) -> Result<std::path::PathBuf, String> {
    listing::lent(app, path)
}
#[cfg(test)]
mod tests {
    const SOURCES: [(&str, &str); 6] = [
        ("bin.rs", include_str!("explorer/bin.rs")),
        ("changes.rs", include_str!("explorer/changes.rs")),
        ("jobs.rs", include_str!("explorer/jobs.rs")),
        ("listing.rs", include_str!("explorer/listing.rs")),
        ("reach.rs", include_str!("explorer/reach.rs")),
        ("watch.rs", include_str!("explorer/watch.rs")),
    ];
    const WRITES: [(&str, &str); 8] = [
        ("explorer_make", "touches(&app)"),
        ("explorer_write", "touches(&app)"),
        ("explorer_rename", "touches(&app)"),
        ("explorer_transfer", "touches(&app)"),
        ("explorer_put", "Use::Change"),
        ("explorer_trash", "Use::Change"),
        ("explorer_untrash", "Use::Change"),
        ("explorer_delete", "Use::Change"),
    ];
    const READS: [&str; 12] = [
        "explorer_watch",
        "explorer_unwatch",
        "explorer_list",
        "explorer_places",
        "explorer_facts",
        "explorer_peek",
        "explorer_open",
        "explorer_icon",
        "explorer_cancel",
        "explorer_clashes",
        "explorer_count",
        "explorer_search",
    ];
    #[test]
    fn every_file_explorer_command_leaves_the_runtime_and_asks_the_fence_about_what_it_writes() {
        let mut found = Vec::new();
        for (file, source) in SOURCES {
            for rest in source.split("#[tauri::command").skip(1) {
                let (_, named) = rest.split_once("fn ").expect("a command is a fn");
                let name = named.split(['(', '<']).next().unwrap_or_default();
                found.push((file, name, rest.split("\n}\n").next().unwrap_or_default()));
            }
        }
        let mut named: Vec<&str> = found.iter().map(|(_, name, _)| *name).collect();
        let mut listed: Vec<&str> = WRITES.iter().map(|(name, _)| *name).chain(READS).collect();
        named.sort_unstable();
        listed.sort_unstable();
        assert_eq!(named, listed, "say of each command whether it writes");
        for (file, name, body) in &found {
            assert!(
                *name == "explorer_cancel" || body.contains("off_the_runtime("),
                "{file} {name}: a disk can take minutes to answer; make it an async fn that hands its work off_the_runtime"
            );
        }
        let unasked: Vec<String> = found
            .iter()
            .filter(|(_, name, body)| {
                WRITES.iter().any(|(one, fence)| one == name && !body.contains(fence))
            })
            .map(|(file, name, _)| format!("{file} {name}"))
            .collect();
        assert!(unasked.is_empty(), "writes a path the fence was not asked about: {unasked:#?}");
    }
}
