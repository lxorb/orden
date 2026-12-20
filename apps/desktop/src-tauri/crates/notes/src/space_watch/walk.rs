use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use super::identity::{device, identity};
use crate::tree::MAX_ENTRIES;
use orden_base::clock;
use orden_base::paths::MAX_DEPTH;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Found {
    pub rel: PathBuf,
    pub dir: bool,
    pub size: u64,
    pub mtime: u64,
    pub mark: Option<String>,
    pub id: Option<String>,
    pub unlisted: bool,
}
const SETTLED: Duration = Duration::from_secs(3);
#[cfg(not(any(test, feature = "testing")))]
fn now() -> SystemTime {
    SystemTime::now()
}
#[cfg(any(test, feature = "testing"))]
fn now() -> SystemTime {
    SystemTime::now() + SETTLED
}
pub fn mark_of(meta: &fs::Metadata) -> Option<String> {
    mark_at(meta, now())
}
fn mark_at(meta: &fs::Metadata, now: SystemTime) -> Option<String> {
    let modified = meta.modified().ok()?;
    let mark =
        format!("{:x}:{:x}", meta.len(), modified.duration_since(UNIX_EPOCH).ok()?.as_nanos());
    #[cfg(unix)]
    let (mark, last) = {
        use std::os::unix::fs::MetadataExt;
        let secs = u64::try_from(meta.ctime()).ok()?;
        let changed = UNIX_EPOCH + Duration::new(secs, u32::try_from(meta.ctime_nsec()).ok()?);
        (format!("{mark}:{:x}.{:x}", meta.ctime(), meta.ctime_nsec()), changed.max(modified))
    };
    #[cfg(not(unix))]
    let last = modified;
    (now.duration_since(last).ok()? >= SETTLED).then_some(mark)
}
pub fn ignored(name: &str) -> bool {
    name.starts_with('.')
        || name.starts_with("~$")
        || name.eq_ignore_ascii_case("thumbs.db")
        || name.eq_ignore_ascii_case("desktop.ini")
        || name == "Icon\r"
}
const CARRIED: &str = ".Inbox.md";
fn carried(rel: &Path) -> bool {
    rel.as_os_str() == CARRIED
}
pub fn ignored_path(rel: &Path) -> bool {
    if carried(rel) {
        return false;
    }
    rel.components().any(|part| part.as_os_str().to_str().is_none_or(ignored))
}
pub fn found(root: &Path, rel: &Path) -> Option<Found> {
    looked(root, rel).ok().flatten().map(|one| identified(root, one))
}
pub fn found_hidden(root: &Path, rel: &Path) -> Option<Found> {
    measured(root, rel).ok().flatten().map(|one| identified(root, one))
}
fn identified(root: &Path, mut one: Found) -> Found {
    one.id = identity(&root.join(&one.rel));
    one
}
fn looked(root: &Path, rel: &Path) -> std::io::Result<Option<Found>> {
    if ignored_path(rel) {
        return Ok(None);
    }
    measured(root, rel)
}
fn measured(root: &Path, rel: &Path) -> std::io::Result<Option<Found>> {
    if rel.as_os_str().is_empty() {
        return Ok(None);
    }
    let path = root.join(rel);
    let meta = match fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(error) if says_gone(&error) => return Ok(None),
        Err(error) => return Err(error),
    };
    if meta.file_type().is_symlink() {
        return Ok(None);
    }
    Ok(Some(Found {
        rel: rel.to_path_buf(),
        dir: meta.is_dir(),
        size: if meta.is_dir() { 0 } else { meta.len() },
        mtime: clock::of(meta.modified().ok()),
        mark: if meta.is_dir() { None } else { mark_of(&meta) },
        id: None,
        unlisted: false,
    }))
}
pub fn says_gone(error: &std::io::Error) -> bool {
    matches!(
        error.kind(),
        std::io::ErrorKind::NotFound
            | std::io::ErrorKind::NotADirectory
            | std::io::ErrorKind::InvalidFilename
    )
}
type DeviceOf<'a> = &'a dyn Fn(&Path) -> Option<String>;
pub fn folder_there(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|meta| meta.is_dir())
}
pub fn mount_point(path: &Path) -> Option<bool> {
    mount_point_by(path, &device)
}
fn mount_point_by(path: &Path, device: DeviceOf<'_>) -> Option<bool> {
    let real = fs::canonicalize(path).ok()?;
    Some(device(&real)? != device(real.parent()?)?)
}
pub fn present(root: &Path, rel: &Path) -> bool {
    !rel.as_os_str().is_empty()
        && !ignored_path(rel)
        && match fs::symlink_metadata(root.join(rel)) {
            Ok(meta) => !meta.file_type().is_symlink(),
            Err(error) => !says_gone(&error),
        }
}
struct Listing {
    found: Vec<Found>,
    links: Vec<PathBuf>,
    whole: bool,
}
fn listed_in(root: &Path, rel: &Path) -> std::io::Result<Listing> {
    let mut names = Vec::new();
    let mut links = Vec::new();
    for entry in fs::read_dir(root.join(rel))? {
        let entry = entry?;
        if let Ok(name) = entry.file_name().into_string() {
            if ignored(&name) && !carried(&rel.join(&name)) {
                continue;
            }
            if entry.file_type().is_ok_and(|kind| kind.is_symlink()) {
                links.push(rel.join(name));
            } else {
                names.push(name);
            }
        }
    }
    names.sort_unstable();
    links.sort_unstable();
    let mut listing = Listing { found: Vec::with_capacity(names.len()), links, whole: true };
    for name in names {
        match looked(root, &rel.join(name)) {
            Ok(Some(one)) => listing.found.push(one),
            Ok(None) => {}
            Err(_) => listing.whole = false,
        }
    }
    Ok(listing)
}
pub fn walk(
    root: &Path,
    rel: &Path,
    left: &mut usize,
    visit: &mut dyn FnMut(Found),
) -> Result<(), String> {
    if rel.components().count() >= MAX_DEPTH {
        return Ok(());
    }
    let listing = listed(root, rel)?;
    let whole = listing.whole;
    walk_listing(root, listing, left, &mut |one| visit(identified(root, one)), &mut |_| {})?;
    if whole {
        Ok(())
    } else {
        Err(format!("{} would not list in full", root.join(rel).display()))
    }
}
fn listed(root: &Path, rel: &Path) -> Result<Listing, String> {
    listed_in(root, rel)
        .map_err(|error| format!("{} would not list: {error}", root.join(rel).display()))
}
#[derive(Debug)]
pub struct SpaceFiles {
    pub files: Vec<Found>,
    pub links: Vec<PathBuf>,
}
pub fn space_files(root: &Path) -> Result<SpaceFiles, String> {
    let (mut files, mut links) = (Vec::new(), Vec::new());
    let mut left = usize::MAX;
    walk_listing(
        root,
        listed(root, Path::new(""))?,
        &mut left,
        &mut |one| {
            if !one.dir && !carried(&one.rel) {
                files.push(one);
            }
        },
        &mut |rel| links.push(rel),
    )?;
    Ok(SpaceFiles { files, links })
}
fn walk_listing(
    root: &Path,
    listing: Listing,
    left: &mut usize,
    visit: &mut dyn FnMut(Found),
    linked: &mut dyn FnMut(PathBuf),
) -> Result<(), String> {
    for rel in listing.links {
        linked(rel);
    }
    for mut one in listing.found {
        *left = left
            .checked_sub(1)
            .ok_or_else(|| format!("this space holds more than {MAX_ENTRIES} files and folders"))?;
        let child = one.rel.clone();
        let inside =
            (one.dir && child.components().count() < MAX_DEPTH).then(|| listed_in(root, &child));
        one.unlisted = one.dir
            && match &inside {
                None => true,
                Some(Err(error)) => !says_gone(error),
                Some(Ok(listing)) => !listing.whole,
            };
        visit(one);
        if let Some(Ok(listing)) = inside {
            walk_listing(root, listing, left, visit, linked)?;
        }
    }
    Ok(())
}
#[cfg(test)]
pub fn everything(root: &Path) -> Result<Vec<Found>, String> {
    let mut all = Vec::new();
    let mut left = MAX_ENTRIES;
    walk(root, Path::new(""), &mut left, &mut |one| all.push(one))?;
    Ok(all)
}
#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use super::present;
    use super::{everything, ignored, walk};
    use orden_base::paths::link_to;
    use std::fs;
    use std::path::{Path, PathBuf};

    fn rels(root: &Path) -> Vec<PathBuf> {
        everything(root).expect("a walk").into_iter().map(|one| one.rel).collect()
    }
    #[test]
    fn a_space_is_every_file_in_it_but_what_sync_leaves_alone() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        fs::create_dir_all(root.join("Reading").join(".obsidian")).expect("folders");
        fs::create_dir_all(root.join(".git")).expect("a repository");
        fs::write(root.join(".git").join("HEAD"), "ref").expect("its head");
        fs::write(root.join("Plan.md"), "words").expect("a note");
        fs::write(root.join("shot.png"), [1, 2, 3]).expect("a picture");
        fs::write(root.join(".Plan.md.123-0.orden.tmp"), "half").expect("a temp file");
        fs::write(root.join("Thumbs.db"), "").expect("clutter");
        fs::write(root.join("~$Report.docx"), "").expect("an owner file");
        fs::write(root.join("Reading").join("Deep.md"), "").expect("a nested note");
        assert_eq!(
            rels(root),
            [
                PathBuf::from("Plan.md"),
                PathBuf::from("Reading"),
                Path::new("Reading").join("Deep.md"),
                PathBuf::from("shot.png"),
            ]
        );
        let all = everything(root).expect("a walk");
        let picture = all.iter().find(|one| one.rel == Path::new("shot.png")).expect("listed");
        assert_eq!(picture.size, 3);
        assert!(picture.mtime > 0);
        assert!(picture.id.is_some());
        assert!(all[1].dir && all[1].id.is_some());
    }
    #[test]
    fn a_link_is_not_followed_or_listed() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        let elsewhere = dir.path().join("Elsewhere");
        fs::create_dir_all(&root).expect("a space");
        fs::create_dir_all(&elsewhere).expect("somewhere else");
        fs::write(elsewhere.join("Other.md"), "").expect("a note elsewhere");
        fs::write(root.join("Plan.md"), "").expect("a note");
        if !link_to(&elsewhere, &root.join("out")) || !link_to(&root, &root.join("loop")) {
            return;
        }
        assert_eq!(rels(&root), [PathBuf::from("Plan.md")]);
        let walked = super::space_files(&root).expect("the files");
        assert_eq!(walked.links, [PathBuf::from("loop"), PathBuf::from("out")]);
        assert!(walked.files.iter().all(|one| one.id.is_none()), "no file is opened for its id");
    }
    #[test]
    fn a_file_written_within_the_settling_time_has_no_mark_and_one_left_alone_has_one() {
        use super::{mark_at, SETTLED};
        use std::time::SystemTime;
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        fs::write(&path, "words").expect("a note");
        let meta = fs::metadata(&path).expect("its times");
        assert_eq!(
            mark_at(&meta, SystemTime::now()),
            None,
            "a second write could fall in its tick"
        );
        assert!(mark_at(&meta, SystemTime::now() + SETTLED).is_some());
    }
    #[test]
    fn a_whole_second_left_alone_has_a_mark_and_a_write_inside_that_second_moves_it() {
        use super::{mark_at, SETTLED};
        use std::time::{Duration, SystemTime, UNIX_EPOCH};
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        fs::write(&path, "words").expect("a note");
        let file = fs::File::options().write(true).open(&path).expect("opened");
        let whole = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        let mark = |path: &Path| {
            mark_at(&fs::metadata(path).expect("its times"), SystemTime::now() + SETTLED)
        };
        file.set_modified(whole).expect("an unpacked file's time");
        let before = mark(&path).expect("a mark for a file left alone");
        file.set_modified(whole + Duration::from_micros(1)).expect("a microsecond later");
        assert_ne!(mark(&path).expect("a mark"), before, "the same size and the same second");
    }
    #[cfg(unix)]
    #[test]
    fn a_mark_carries_the_change_time_that_no_tool_can_put_back() {
        use std::os::unix::fs::MetadataExt;
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("Plan.md");
        fs::write(&path, "words").expect("a note");
        let meta = fs::metadata(&path).expect("its times");
        let mark = super::mark_of(&meta).expect("a mark once the test clock has moved on");
        assert!(mark.ends_with(&format!(":{:x}.{:x}", meta.ctime(), meta.ctime_nsec())), "{mark}");
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_that_will_not_list_leaves_the_rest_of_the_files() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        fs::create_dir_all(root.join("Shut")).expect("a folder");
        fs::write(root.join("Shut").join("Inside.md"), "words").expect("a note");
        fs::write(root.join("Open.md"), "words").expect("a note");
        let Some(_locked) = Locked::up(root.join("Shut")) else {
            return;
        };
        let walked = super::space_files(root).expect("what could be read");
        let files: Vec<PathBuf> = walked.files.into_iter().map(|one| one.rel).collect();
        assert_eq!(files, [PathBuf::from("Open.md")]);
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_whose_names_will_not_stat_leaves_the_rest_of_the_files() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        let half = root.join("Half");
        fs::create_dir_all(&half).expect("a folder");
        fs::write(half.join("Inside.md"), "words").expect("a note");
        fs::write(root.join("Open.md"), "words").expect("a note");
        fs::set_permissions(&half, fs::Permissions::from_mode(0o444)).expect("half shut");
        if fs::symlink_metadata(half.join("Inside.md")).is_ok() {
            fs::set_permissions(&half, fs::Permissions::from_mode(0o755)).expect("opened");
            return;
        }
        let walked = super::space_files(root);
        fs::set_permissions(&half, fs::Permissions::from_mode(0o755)).expect("opened");
        let files: Vec<PathBuf> =
            walked.expect("the rest").files.into_iter().map(|one| one.rel).collect();
        assert_eq!(files, [PathBuf::from("Open.md")]);
    }
    #[test]
    fn a_space_larger_than_the_walk_says_so() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        fs::write(root.join("a.md"), "").expect("a note");
        fs::write(root.join("b.md"), "").expect("a note");
        let mut left = 1;
        let refused = walk(root, Path::new(""), &mut left, &mut |_| {});
        assert!(refused.expect_err("too many").contains("files and folders"));
    }
    #[test]
    fn the_spaces_own_inbox_is_carried_and_no_other_hidden_file() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        fs::write(root.join(".Inbox.md"), "- [ ] milk").expect("the inbox");
        fs::write(root.join(".other.md"), "").expect("another hidden note");
        fs::create_dir_all(root.join("Work")).expect("a folder");
        fs::write(root.join("Work").join(".Inbox.md"), "").expect("not it");
        fs::write(root.join("Plan.md"), "").expect("a note");
        assert_eq!(
            rels(root),
            [PathBuf::from(".Inbox.md"), PathBuf::from("Plan.md"), PathBuf::from("Work"),]
        );
        let notes: Vec<PathBuf> = super::space_files(root)
            .expect("the files")
            .files
            .into_iter()
            .map(|one| one.rel)
            .collect();
        assert_eq!(notes, [PathBuf::from("Plan.md")], "the inbox is no note of the space");
        assert!(!super::ignored_path(Path::new(".Inbox.md")));
        assert!(super::ignored_path(Path::new(".other.md")));
        assert!(super::ignored_path(&Path::new("Work").join(".Inbox.md")));
    }
    #[test]
    fn clutter_is_named_as_such() {
        for name in [".DS_Store", "desktop.ini", "Thumbs.db", "~$Plan.docx", "Icon\r"] {
            assert!(ignored(name), "{name:?}");
        }
        for name in ["Plan.md", "Icon.png", "thumbs.md", "a~$b"] {
            assert!(!ignored(name), "{name:?}");
        }
    }
    #[cfg(unix)]
    struct Locked(PathBuf);
    #[cfg(unix)]
    impl Locked {
        fn up(folder: PathBuf) -> Option<Self> {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&folder, fs::Permissions::from_mode(0o000)).expect("locked");
            if fs::read_dir(&folder).is_ok() {
                fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).expect("opened");
                return None;
            }
            Some(Self(folder))
        }
    }
    #[cfg(unix)]
    impl Drop for Locked {
        fn drop(&mut self) {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o755));
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_that_will_not_list_says_so_and_the_walk_goes_on() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        fs::create_dir_all(root.join("Shut")).expect("a folder");
        fs::write(root.join("Shut").join("Inside.md"), "words").expect("a note");
        fs::write(root.join("Open.md"), "words").expect("a note");
        let Some(_locked) = Locked::up(root.join("Shut")) else {
            return;
        };
        let all = everything(root).expect("the rest of the space");
        let shut = all.iter().find(|one| one.rel == Path::new("Shut")).expect("the folder itself");
        assert!(shut.unlisted, "it is not empty, it is unread");
        assert!(all.iter().any(|one| one.rel == Path::new("Open.md")));
        assert!(!all.iter().any(|one| one.rel.ends_with("Inside.md")));
        assert!(present(root, Path::new("Shut/Inside.md")), "nobody could look: that is not gone");
        assert!(!present(root, Path::new("Open.md/Inside.md")));
        assert!(!present(root, Path::new("Never.md")));
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_whose_children_will_not_stat_is_unlisted_too() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        let half = root.join("Half");
        fs::create_dir_all(&half).expect("a folder");
        fs::write(half.join("Inside.md"), "words").expect("a note");
        fs::set_permissions(&half, fs::Permissions::from_mode(0o444)).expect("half shut");
        if fs::symlink_metadata(half.join("Inside.md")).is_ok() {
            fs::set_permissions(&half, fs::Permissions::from_mode(0o755)).expect("opened");
            return;
        }
        let all = everything(root).expect("a walk");
        fs::set_permissions(&half, fs::Permissions::from_mode(0o755)).expect("opened");
        let folder =
            all.iter().find(|one| one.rel == Path::new("Half")).expect("the folder itself");
        assert!(folder.unlisted);
        assert!(!all.iter().any(|one| one.rel.ends_with("Inside.md")));
    }
    #[cfg(unix)]
    #[test]
    fn a_space_that_will_not_list_is_an_error_not_an_empty_space() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(&root).expect("a space");
        let Some(_locked) = Locked::up(root.clone()) else {
            return;
        };
        assert!(everything(&root).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn a_space_whose_names_will_not_stat_is_an_error_not_an_empty_space() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Space");
        fs::create_dir_all(root.join("Trip")).expect("a space");
        fs::write(root.join("Plan.md"), "words").expect("a note");
        fs::set_permissions(&root, fs::Permissions::from_mode(0o644)).expect("chmod 644");
        if fs::read_dir(&root).is_err() || fs::symlink_metadata(root.join("Plan.md")).is_ok() {
            fs::set_permissions(&root, fs::Permissions::from_mode(0o755)).expect("opened");
            return;
        }
        let walked = everything(&root);
        fs::set_permissions(&root, fs::Permissions::from_mode(0o755)).expect("opened");
        assert!(walked.is_err(), "unread, not empty: {walked:?}");
    }
    #[test]
    fn a_space_that_is_not_there_is_an_error_not_an_empty_space() {
        let dir = tempfile::tempdir().expect("a folder");
        fs::write(dir.path().join("Plan.md"), "words").expect("a note");
        assert!(everything(&dir.path().join("Gone")).is_err());
        assert!(everything(&dir.path().join("Plan.md")).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn a_root_is_there_only_as_a_folder_reached_through_its_link() {
        let dir = tempfile::tempdir().expect("a folder");
        let stick = dir.path().join("Stick");
        let linked = dir.path().join("Linked");
        fs::create_dir_all(&stick).expect("the folder on a stick");
        fs::write(dir.path().join("Plan.md"), "words").expect("a note");
        std::os::unix::fs::symlink(&stick, &linked).expect("a linked space");
        assert!(super::folder_there(&linked));
        fs::remove_dir(&stick).expect("the stick pulled out");
        assert!(fs::symlink_metadata(&linked).is_ok(), "the link itself stays");
        assert!(!super::folder_there(&linked));
        assert!(!super::folder_there(&dir.path().join("Plan.md")));
        assert!(!super::folder_there(&dir.path().join("Gone")));
    }
    #[test]
    fn a_root_is_a_mount_point_when_its_device_is_not_its_parents() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().join("Vault");
        fs::create_dir_all(&root).expect("a mount point");
        let real = fs::canonicalize(&root).expect("its real path");
        let mounted = |path: &Path| Some(if path == real { "fuse" } else { "disk" }.to_owned());
        let bare = |_: &Path| Some("disk".to_owned());
        let unknown = |_: &Path| -> Option<String> { None };
        assert_eq!(super::mount_point_by(&root, &mounted), Some(true));
        assert_eq!(super::mount_point_by(&root, &bare), Some(false));
        assert_eq!(super::mount_point_by(&root, &unknown), None, "not known is not no");
        assert_eq!(super::mount_point(&root), Some(false), "a folder on its parent's volume");
        assert_eq!(super::mount_point(&dir.path().join("Gone")), None);
    }
    #[test]
    fn an_empty_folder_is_listed_and_one_past_the_limit_is_not() {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path();
        fs::create_dir(root.join("Empty")).expect("a folder");
        let deep = (0..orden_base::paths::MAX_DEPTH).fold(PathBuf::new(), |at, _| at.join("d"));
        fs::create_dir_all(root.join(&deep)).expect("deep folders");
        let all = everything(root).expect("a walk");
        let of = |rel: &Path| all.iter().find(|one| one.rel == rel).expect("listed").unlisted;
        assert!(!of(Path::new("Empty")));
        assert!(of(&deep));
    }
}
