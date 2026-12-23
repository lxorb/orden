use std::collections::{HashMap, VecDeque};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Manager as _};

use orden_base::paths::{folded, path_key, unnamed, Named, Place, Rooted};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Use {
    List,
    Look,
    Change,
    Into,
}
const MOST_EXPLORED: usize = 50_000;
#[derive(Default)]
struct Seen {
    last: HashMap<String, u64>,
    order: VecDeque<(u64, String)>,
    count: u64,
}
impl Seen {
    fn saw(&mut self, key: String, most: usize) {
        self.count += 1;
        self.last.insert(key.clone(), self.count);
        self.order.push_back((self.count, key));
        while self.last.len() > most {
            let Some((at, key)) = self.order.pop_front() else {
                break;
            };
            if self.last.get(&key) == Some(&at) {
                self.last.remove(&key);
            }
        }
        if self.order.len() > 2 * self.last.len() + 64 {
            let last = &self.last;
            self.order.retain(|(at, key)| last.get(key) == Some(at));
        }
    }
}
#[derive(Default)]
pub struct Explored(Mutex<Seen>);
impl Explored {
    pub fn saw(&self, folder: &Path) {
        self.saw_within(folder, MOST_EXPLORED);
    }
    fn saw_within(&self, folder: &Path, most: usize) {
        let key = path_key(folder);
        if let Ok(mut seen) = self.0.lock() {
            seen.saw(key, most);
        }
    }
    pub(crate) fn seen(&self, folder: &Path) -> bool {
        let key = path_key(folder);
        self.0.lock().is_ok_and(|seen| seen.last.contains_key(&key))
    }
}
pub(crate) struct Fences {
    pub spaces: Option<PathBuf>,
    pub own: Vec<PathBuf>,
    pub home: Option<PathBuf>,
}
impl Fences {
    pub fn of(app: &AppHandle) -> Self {
        Self {
            spaces: orden_base::paths::spaces_dir(app).ok(),
            own: orden_base::paths::own_folders(app),
            home: app.path().home_dir().ok(),
        }
    }
    pub fn in_own(&self, path: &Path, real: &impl Fn(&Path) -> PathBuf) -> bool {
        let path = Rooted::found(path, real(path));
        self.own.iter().any(|own| meets(own, &path, real, false))
    }
}
pub(crate) fn lent(
    fences: &Fences,
    seen: &impl Fn(&Path) -> bool,
    real: &impl Fn(&Path) -> PathBuf,
    asked: &str,
) -> Result<PathBuf, String> {
    let path = judge(fences, seen, real, asked, Use::Look)?;
    let meeting = |fence: &Path| meets(fence, &path, real, false);
    if !fences.spaces.as_deref().is_some_and(meeting) && fences.own.iter().any(|own| meeting(own)) {
        return Err(own_refusal(path.spelled()));
    }
    Ok(path.spelled().to_path_buf())
}
pub(crate) fn judged(
    fences: &Fences,
    seen: &impl Fn(&Path) -> bool,
    real: &impl Fn(&Path) -> PathBuf,
    asked: &str,
    using: Use,
) -> Result<PathBuf, String> {
    judge(fences, seen, real, asked, using).map(|path| path.spelled().to_path_buf())
}
fn judge(
    fences: &Fences,
    seen: &impl Fn(&Path) -> bool,
    real: &impl Fn(&Path) -> PathBuf,
    asked: &str,
    using: Use,
) -> Result<Rooted, String> {
    let path = folded(Path::new(asked));
    if !path.is_absolute() {
        return Err(format!("{asked} is not a full path"));
    }
    if let Some(why) = unnamed(&path) {
        return Err(format!("{asked} {why}"));
    }
    let shown = match using {
        Use::List => true,
        Use::Look => seen(&path) || path.parent().is_some_and(seen),
        Use::Change => path.parent().is_some_and(seen),
        Use::Into => seen(&path),
    };
    if !shown {
        return Err(unseen(&path));
    }
    let path = readable(real, &path)?;
    match using {
        Use::List | Use::Look => stored(fences, real, &path)?,
        Use::Change => changeable(fences, real, &path)?,
        Use::Into => {
            stored(fences, real, &path)?;
            fenced(fences, real, &path, false)?;
        }
    }
    Ok(path)
}
pub(crate) fn touched(
    fences: &Fences,
    real: &impl Fn(&Path) -> PathBuf,
    path: &Path,
) -> Result<(), String> {
    changeable(fences, real, &readable(real, path)?)
}
fn readable(real: &impl Fn(&Path) -> PathBuf, path: &Path) -> Result<Rooted, String> {
    let path = Rooted::found(path, real(path));
    match path.unread() {
        Some(why) => Err(format!("{} {why}", path.spelled().display())),
        None => Ok(path),
    }
}
fn changeable(
    fences: &Fences,
    real: &impl Fn(&Path) -> PathBuf,
    path: &Rooted,
) -> Result<(), String> {
    let spelled = path.spelled();
    let named = Named::of(spelled).map_err(|why| format!("{} {why}", spelled.display()))?;
    if fences.spaces.is_none() {
        return Err(format!("{}: the spaces folder is not decided yet", spelled.display()));
    }
    if is_top(fences, &named) {
        return Err(format!("{} is not something to change", spelled.display()));
    }
    stored(fences, real, path)?;
    fenced(fences, real, path, true)
}
#[cfg(test)]
pub(crate) fn fenced_tree(dir: &Path) -> (PathBuf, Fences) {
    let root = orden_base::real::plain(&std::fs::canonicalize(dir).expect("the folder"));
    let spaces = root.join("Documents").join("Orden");
    let own = root.join(".config").join("orden");
    std::fs::create_dir_all(spaces.join("Work")).expect("a space");
    std::fs::write(spaces.join("Work").join("plan.md"), "plan").expect("a note");
    std::fs::create_dir_all(&own).expect("orden's own folder");
    let fences = Fences { spaces: Some(spaces), own: vec![own], home: Some(root.clone()) };
    (root, fences)
}
#[derive(serde::Serialize, Debug, PartialEq, Eq)]
pub struct Refusal {
    pub path: String,
    pub said: String,
}
pub(crate) fn refusals(fences: &Fences, real: &impl Fn(&Path) -> PathBuf) -> Vec<Refusal> {
    let kept = fences.spaces.as_ref().map(|spaces| spaces.join(".orden"));
    kept.iter()
        .chain(&fences.own)
        .chain(&fences.spaces)
        .filter_map(|one| {
            let fence = Rooted::found(one, real(one));
            let said = stored(fences, real, &fence)
                .and_then(|()| fenced(fences, real, &fence, false))
                .err()?;
            Some(Refusal { path: one.display().to_string(), said })
        })
        .collect()
}
fn unseen(path: &Path) -> String {
    format!("{} is not in a folder a file explorer has shown", path.display())
}
fn stored(fences: &Fences, real: &impl Fn(&Path) -> PathBuf, path: &Rooted) -> Result<(), String> {
    let Some(spaces) = fences.spaces.as_deref() else {
        return Ok(());
    };
    let kept = spaces.join(".orden");
    let working = kept.join(".work");
    if meets(&kept, path, real, false) && !meets(&working, path, real, false) {
        return Err(format!(
            "{} is where Orden keeps your spaces: open them in the file list",
            path.spelled().display()
        ));
    }
    Ok(())
}
const SHALLOWEST: usize = if cfg!(windows) { 1 } else { 2 };
fn is_top(fences: &Fences, path: &Named) -> bool {
    let depth =
        path.path().components().filter(|part| matches!(part, Component::Normal(_))).count();
    depth < SHALLOWEST || fences.home.as_deref().is_some_and(|home| path.holds(home))
}
fn meets(fence: &Path, path: &Rooted, real: &impl Fn(&Path) -> PathBuf, whole: bool) -> bool {
    let fence = Rooted::found(fence, real(fence));
    path.within(&fence) != Place::Out || (whole && fence.within(path) != Place::Out)
}
fn own_refusal(path: &Path) -> String {
    format!(
        "{} is in Orden's own folder, with the agents' grants and the sites' cookies",
        path.display()
    )
}
fn fenced(
    fences: &Fences,
    real: &impl Fn(&Path) -> PathBuf,
    path: &Rooted,
    whole: bool,
) -> Result<(), String> {
    let spelled = path.spelled();
    if fences.spaces.as_deref().is_some_and(|spaces| meets(spaces, path, real, whole)) {
        return Err(format!(
            "{} is in your spaces: the file list changes those",
            spelled.display()
        ));
    }
    if fences.own.iter().any(|own| meets(own, path, real, whole)) {
        return Err(own_refusal(spelled));
    }
    Ok(())
}
#[cfg(all(test, unix))]
mod tests {
    use super::{judged, lent, Explored, Fences, Use};
    use std::path::{Path, PathBuf};

    fn fences() -> Fences {
        Fences {
            spaces: Some(PathBuf::from("/home/me/Documents/Orden")),
            own: vec![PathBuf::from("/home/me/.config/orden")],
            home: Some(PathBuf::from("/home/me")),
        }
    }
    fn plain(path: &Path) -> PathBuf {
        path.to_path_buf()
    }
    fn judge(seen: &Explored, asked: &str, using: Use) -> Result<PathBuf, String> {
        judged(&fences(), &|one| seen.seen(one), &plain, asked, using)
    }
    #[test]
    fn the_explorer_is_told_every_fence_root_with_the_words_a_write_under_it_meets() {
        let told = super::refusals(&fences(), &plain);
        let roots: Vec<_> = told.iter().map(|one| one.path.as_str()).collect();
        assert_eq!(
            roots,
            [
                "/home/me/Documents/Orden/.orden",
                "/home/me/.config/orden",
                "/home/me/Documents/Orden"
            ]
        );
        let seen = Explored::default();
        for one in &told {
            let under = Path::new(&one.path).join("deep/in/it");
            seen.saw(&under);
            let met = judge(&seen, &under.display().to_string(), Use::Into).expect_err("fenced");
            assert_eq!(met.replace(&under.display().to_string(), &one.path), one.said);
        }
    }
    #[test]
    fn a_folder_is_listed_wherever_the_reader_points() {
        let seen = Explored::default();
        assert!(judge(&seen, "/etc", Use::List).is_ok());
        assert!(judge(&seen, "/home/me/.config/orden", Use::List).is_ok());
        assert!(judge(&seen, "relative/folder", Use::List).is_err());
    }
    #[test]
    fn nothing_is_looked_at_or_changed_in_a_folder_no_tab_has_shown() {
        let seen = Explored::default();
        for using in [Use::Look, Use::Change, Use::Into] {
            assert!(judge(&seen, "/home/me/Pictures/a.png", using).is_err(), "{using:?}");
        }
        seen.saw(Path::new("/home/me/Pictures"));
        assert!(judge(&seen, "/home/me/Pictures/a.png", Use::Look).is_ok());
        assert!(judge(&seen, "/home/me/Pictures/a.png", Use::Change).is_ok());
        assert!(judge(&seen, "/home/me/Pictures", Use::Into).is_ok());
        assert!(judge(&seen, "/home/me/Pictures/sub/a.png", Use::Look).is_err());
        assert!(judge(&seen, "/home/me/Pictures/sub", Use::Into).is_err());
    }
    #[test]
    fn a_path_no_tab_has_shown_is_refused_before_the_disk_is_asked() {
        let seen = Explored::default();
        let asked = std::cell::Cell::new(0);
        let real = |one: &Path| {
            asked.set(asked.get() + 1);
            one.to_path_buf()
        };
        for path in ["//host/share/a.png", "/home/me/Pictures/a.png"] {
            for using in [Use::Look, Use::Change, Use::Into] {
                assert!(judged(&fences(), &|one| seen.seen(one), &real, path, using).is_err());
            }
        }
        assert_eq!(asked.get(), 0);
    }
    #[test]
    fn a_name_with_spaces_at_its_ends_is_that_name_and_not_its_neighbour() {
        let seen = Explored::default();
        seen.saw(Path::new("/home/me/Pictures"));
        for name in ["a.png ", " a.png", "a.png\t", "a.png\n"] {
            let asked = format!("/home/me/Pictures/{name}");
            assert_eq!(judge(&seen, &asked, Use::Change), Ok(PathBuf::from(&asked)), "{name:?}");
        }
        seen.saw(Path::new("/home/me/Music "));
        assert_eq!(
            judge(&seen, "/home/me/Music /a.mp3", Use::Look),
            Ok(PathBuf::from("/home/me/Music /a.mp3"))
        );
        assert!(judge(&seen, "/home/me/Music/a.mp3", Use::Look).is_err());
    }
    #[test]
    fn a_path_is_judged_by_where_it_points() {
        let seen = Explored::default();
        seen.saw(Path::new("/home/me/Pictures"));
        assert!(judge(&seen, "/home/me/Music/../Pictures/a.png", Use::Change).is_ok());
        assert!(judge(&seen, "/home/me/Pictures/../Music/a.png", Use::Change).is_err());
    }
    #[test]
    fn the_spaces_and_orden_s_own_folders_are_never_changed() {
        let seen = Explored::default();
        for folder in [
            "/home/me/Documents/Orden/Work",
            "/home/me/.config/orden",
            "/home/me/Documents",
            "/home/me/.config",
        ] {
            seen.saw(Path::new(folder));
        }
        assert!(judge(&seen, "/home/me/Documents/Orden/Work/a.md", Use::Change).is_err());
        assert!(judge(&seen, "/home/me/Documents/Orden/Work", Use::Into).is_err());
        assert!(judge(&seen, "/home/me/.config/orden/agents.json", Use::Change).is_err());
        assert!(judge(&seen, "/home/me/.config/orden", Use::Into).is_err());
        assert!(judge(&seen, "/home/me/Documents/Orden", Use::Change).is_err());
        assert!(judge(&seen, "/home/me/.config", Use::Change).is_err());
        assert!(judge(&seen, "/home/me/Documents/letter.odt", Use::Change).is_ok());
        assert!(judge(&seen, "/home/me/Documents", Use::Into).is_ok());
        assert!(judge(&seen, "/home/me/.config/orden/custom.css", Use::Look).is_ok());
    }
    #[test]
    fn orden_s_own_storage_of_the_spaces_is_not_shown_only_a_working_folder() {
        let seen = Explored::default();
        let kept = "/home/me/Documents/Orden/.orden";
        for folder in [kept, "/home/me/Documents/Orden/.orden/Notes"] {
            seen.saw(Path::new(folder));
            assert!(judge(&seen, folder, Use::List).is_err(), "{folder}");
        }
        assert!(judge(&seen, "/home/me/Documents/Orden/.orden/Notes/.entries/k1.md", Use::Look)
            .is_err());
        let working = "/home/me/Documents/Orden/.orden/.work/Notes";
        assert!(judge(&seen, working, Use::List).is_ok());
        seen.saw(Path::new(working));
        assert!(judge(&seen, &format!("{working}/Plan.md"), Use::Look).is_ok());
        assert!(judge(&seen, &format!("{working}/Plan.md"), Use::Change).is_err());
        assert!(judge(&seen, "/home/me/Documents/Orden", Use::List).is_ok());
    }
    #[test]
    fn a_link_into_a_fence_is_the_fence() {
        let seen = Explored::default();
        seen.saw(Path::new("/home/me/Desktop"));
        let link = Path::new("/home/me/Desktop/settings");
        let real = |path: &Path| match orden_base::paths::below(link, path) {
            Some(rest) => Path::new("/home/me/.config/orden").join(rest),
            None => path.to_path_buf(),
        };
        let asked = "/home/me/Desktop/settings/agents.json";
        seen.saw(Path::new("/home/me/Desktop/settings"));
        assert!(judged(&fences(), &|one| seen.seen(one), &real, asked, Use::Change).is_err());
        assert!(judged(&fences(), &|one| seen.seen(one), &plain, asked, Use::Change).is_ok());
    }
    #[test]
    fn a_file_lent_to_a_reader_is_never_in_orden_s_own_folder_through_any_link() {
        let seen = Explored::default();
        for folder in ["/home/me/.config/orden", "/home/me/Desktop"] {
            seen.saw(Path::new(folder));
        }
        let asked = std::cell::Cell::new(0);
        let real = |path: &Path| {
            asked.set(asked.get() + 1);
            let target = match path.to_str() {
                Some("/home/me/Desktop/agents.json") => "/home/me/.config/orden/agents.json",
                Some("/home/me/Desktop/k1.md") => {
                    "/home/me/Documents/Orden/.orden/Notes/.entries/k1.md"
                }
                Some("/home/me/Desktop/a.png") => "/mnt/photos/a.png",
                _ => return path.to_path_buf(),
            };
            PathBuf::from(target)
        };
        let lend = |path: &str| lent(&fences(), &|one| seen.seen(one), &real, path);
        let look = |path: &str| judged(&fences(), &|one| seen.seen(one), &real, path, Use::Look);
        let direct = "/home/me/.config/orden/agents.json";
        assert!(lend(direct).is_err());
        assert!(look(direct).is_ok());
        assert!(lend("/home/me/Desktop/k1.md").is_err());
        assert!(look("/home/me/Desktop/k1.md").is_err());
        for ordinary in ["/home/me/Desktop/a.png", "/home/me/Desktop/letter.odt"] {
            assert_eq!(lend(ordinary), Ok(PathBuf::from(ordinary)), "{ordinary}");
        }
        asked.set(0);
        assert!(lend("/home/me/Music/a.mp3").is_err());
        assert!(lend("//host/share/a.png").is_err());
        assert_eq!(asked.get(), 0);
    }
    #[test]
    fn a_link_in_a_shown_folder_to_a_file_in_orden_s_own_folder_is_not_lent() {
        let seen = Explored::default();
        seen.saw(Path::new("/home/me/Desktop"));
        let real = |path: &Path| match path.to_str() {
            Some("/home/me/Desktop/agents.json") => {
                PathBuf::from("/home/me/.config/orden/agents.json")
            }
            _ => path.to_path_buf(),
        };
        let asked = "/home/me/Desktop/agents.json";
        assert!(lent(&fences(), &|one| seen.seen(one), &real, asked).is_err());
        assert!(judged(&fences(), &|one| seen.seen(one), &real, asked, Use::Look).is_ok());
    }
    #[test]
    fn a_link_to_a_file_in_a_space_is_lent_though_the_spaces_lie_in_orden_s_own_folder() {
        let fences = Fences {
            spaces: Some(PathBuf::from("/home/me/.local/share/orden/Spaces")),
            own: vec![PathBuf::from("/home/me/.local/share/orden")],
            home: Some(PathBuf::from("/home/me")),
        };
        let seen = Explored::default();
        for folder in ["/home/me/Desktop", "/home/me/.local/share/orden"] {
            seen.saw(Path::new(folder));
        }
        let real = |path: &Path| match path.to_str() {
            Some("/home/me/Desktop/plan.md") => {
                PathBuf::from("/home/me/.local/share/orden/Spaces/Work/plan.md")
            }
            _ => path.to_path_buf(),
        };
        let lend = |path: &str| lent(&fences, &|one| seen.seen(one), &real, path);
        assert_eq!(lend("/home/me/Desktop/plan.md"), Ok(PathBuf::from("/home/me/Desktop/plan.md")));
        assert!(lend("/home/me/.local/share/orden/grants.json").is_err());
    }
    #[test]
    fn a_folder_is_seen_once_the_explorer_saw_it() {
        let explored = Explored::default();
        let folder = Path::new("/somewhere/else");
        assert!(!explored.seen(folder));
        explored.saw(folder);
        assert!(explored.seen(folder));
    }
    #[test]
    fn the_top_of_a_disk_and_the_home_folder_are_not_changed() {
        let seen = Explored::default();
        for folder in ["/", "/home", "/media/me"] {
            seen.saw(Path::new(folder));
        }
        assert!(judge(&seen, "/home", Use::Change).is_err());
        assert!(judge(&seen, "/home/me", Use::Change).is_err());
        assert!(judge(&seen, "/media", Use::Change).is_err());
        assert!(judge(&seen, "/media/me/Stick", Use::Change).is_ok());
    }
    #[test]
    fn only_so_many_folders_are_kept_as_explored_the_longest_unseen_let_go_first() {
        let seen = Explored::default();
        let folder = |at: usize| PathBuf::from(format!("/home/me/f{at}"));
        for at in 0..10 {
            seen.saw_within(&folder(at), 4);
            seen.saw_within(&folder(0), 4);
        }
        assert!(seen.seen(&folder(0)));
        assert!(seen.seen(&folder(9)));
        assert!(seen.seen(&folder(7)));
        assert!(!seen.seen(&folder(6)));
        assert!(!seen.seen(&folder(1)));
        let kept = seen.0.lock().expect("kept");
        assert_eq!(kept.last.len(), 4);
        assert!(kept.order.len() <= 2 * kept.last.len() + 64);
    }
    #[test]
    fn a_folder_seen_again_and_again_keeps_no_more_than_once_its_room() {
        let seen = Explored::default();
        for _ in 0..10_000 {
            seen.saw(Path::new("/home/me/Downloads"));
        }
        let kept = seen.0.lock().expect("kept");
        assert_eq!(kept.last.len(), 1);
        assert!(kept.order.len() <= 66, "{} kept", kept.order.len());
    }
}
#[cfg(all(test, windows))]
mod shares {
    use super::{fenced_tree, judged, lent, touched, Use};
    use orden_base::paths::{real, unnamed};
    use std::path::Path;
    use std::process::Command;

    struct Undone(Vec<[String; 4]>);
    impl Undone {
        fn net(&mut self, asked: &[&str], undo: [&str; 2]) {
            let done = Command::new("net").args(asked).output().expect("net");
            let said = String::from_utf8_lossy(&done.stderr);
            assert!(done.status.success(), "net {asked:?}: {said}");
            self.0.push([undo[0], undo[1], "/delete", "/y"].map(str::to_owned));
        }
    }
    impl Drop for Undone {
        fn drop(&mut self) {
            for undo in self.0.iter().rev() {
                let _ = Command::new("net").args(undo).output();
            }
        }
    }
    fn this_computer_s_address() -> String {
        let socket = std::net::UdpSocket::bind("0.0.0.0:0").expect("a socket");
        socket.connect("192.0.2.1:9").expect("a route");
        socket.local_addr().expect("an address").ip().to_string()
    }
    #[test]
    fn only_what_the_bin_keeps_is_trashed_and_it_comes_back_whole() {
        use crate::explorer::bin::{trash, untrash};

        let dir = tempfile::tempdir().expect("a folder");
        let share = format!("bin{}", std::process::id());
        let given = format!("{share}={}", dir.path().display());
        let mut undone = Undone(Vec::new());
        undone.net(&["share", &given, "/grant:everyone,full"], ["share", &share]);
        undone.net(&["use", "N:", &format!(r"\\localhost\{share}")], ["use", "N:"]);
        std::fs::create_dir(dir.path().join("folder")).expect("a folder");
        for name in ["one.txt", r"folder\two.txt"] {
            std::fs::write(dir.path().join(name), name).expect("a file");
        }
        for base in [format!(r"\\localhost\{share}"), "N:".to_owned()] {
            for name in ["one.txt", "folder"] {
                let far = format!(r"{base}\{name}");
                let stays = trash(Path::new(&far)).expect_err(&far);
                assert!(stays.binless, "{far}: {}", stays.why);
            }
        }
        for name in ["one.txt", "folder"] {
            let near = dir.path().join(name);
            let ticket = trash(&near).expect("kept in the bin");
            assert!(!near.exists(), "{name}");
            assert_eq!(untrash(&ticket).as_deref(), Ok(near.as_path()));
        }
        for name in ["one.txt", r"folder\two.txt"] {
            let back = std::fs::read_to_string(dir.path().join(name)).expect("back");
            assert_eq!(back, name);
        }
    }
    #[test]
    fn what_is_too_big_for_the_bin_stays_and_is_called_binless() {
        let dir = tempfile::tempdir().expect("a folder");
        let big = dir.path().join("big.bin");
        let file = std::fs::File::create(&big).expect("a file");
        let sparse = Command::new("fsutil").args(["sparse", "setflag"]).arg(&big).status();
        assert!(sparse.expect("fsutil").success());
        file.set_len(1 << 42).expect("four terabytes long, none of them written");
        drop(file);
        let stays = crate::explorer::bin::trash(&big).expect_err("too big");
        assert!(stays.binless, "{}", stays.why);
        assert!(big.exists());
    }
    #[test]
    fn what_is_in_use_stays_and_is_not_called_binless() {
        use std::os::windows::fs::OpenOptionsExt as _;

        let dir = tempfile::tempdir().expect("a folder");
        let used = dir.path().join("used.txt");
        std::fs::write(&used, "used").expect("a file");
        let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(&used);
        let stays = crate::explorer::bin::trash(&used).expect_err("in use");
        assert!(!stays.binless, "{}", stays.why);
        drop(held);
        assert_eq!(std::fs::read_to_string(&used).expect("still there"), "used");
    }
    #[test]
    fn a_drive_mapped_to_a_share_of_this_computer_reaches_nothing_the_explorer_judges() {
        let dir = tempfile::tempdir().expect("a folder");
        let (root, fences) = fenced_tree(dir.path());
        std::fs::write(root.join("letter.txt"), "a letter").expect("a file outside");
        std::fs::write(root.join(".config/orden/agents.json"), "{}").expect("the grants");
        std::fs::create_dir_all(root.join("Documents/Orden/.orden")).expect("the storage");
        let disk = root.display().to_string();
        let (letter, below) = disk.split_once(r":\").expect("a disk");
        let share = format!("orden{}", std::process::id());
        let mut undone = Undone(Vec::new());
        undone
            .net(&["share", &format!("{share}={disk}"), "/grant:everyone,full"], ["share", &share]);
        let mut free = ('D'..='Z').rev().filter(|one| !Path::new(&format!(r"{one}:\")).exists());
        let mut mapped = |target: String| {
            let drive = format!("{}:", free.next().expect("a free drive letter"));
            undone.net(&["use", &drive, &target], ["use", &drive]);
            drive
        };
        let by_address = mapped(format!(r"\\{}\{share}", this_computer_s_address()));
        let bases = [
            mapped(format!(r"\\localhost\{share}")),
            format!(r"{}\{below}", mapped(format!(r"\\localhost\{letter}$"))),
            by_address.clone(),
        ];
        let far = real(&Path::new(&by_address).join("letter.txt"));
        assert!(far.to_string_lossy().starts_with(r"\\?\UNC\"), "{}", far.display());
        assert_eq!(unnamed(&far), None, "{}", far.display());
        let mut passed = Vec::new();
        for base in &bases {
            for tail in [
                r"Documents\Orden\Work\plan.md",
                r"Documents\Orden\Work",
                r"Documents\Orden\.orden",
                r".config\orden\agents.json",
                r".config\orden",
                "letter.txt",
            ] {
                let asked = format!(r"{base}\{tail}");
                for using in [Use::List, Use::Look, Use::Change, Use::Into] {
                    if judged(&fences, &|_| true, &real, &asked, using).is_ok() {
                        passed.push(format!("{using:?} {asked}"));
                    }
                }
                if lent(&fences, &|_| true, &real, &asked).is_ok() {
                    passed.push(format!("lent {asked}"));
                }
                if touched(&fences, &real, Path::new(&asked)).is_ok() {
                    passed.push(format!("touched {asked}"));
                }
            }
        }
        assert!(passed.is_empty(), "{passed:#?}");
        let here = |tail: &str| root.join(tail).display().to_string();
        let judge = |asked: &str, using| judged(&fences, &|_| true, &real, asked, using);
        let plan = here(r"Documents\Orden\Work\plan.md");
        let changed = judge(&plan, Use::Change);
        assert!(
            changed
                .as_ref()
                .is_err_and(|why| why.ends_with("is in your spaces: the file list changes those")),
            "{changed:?}"
        );
        assert!(judge(&plan, Use::Look).is_ok());
        assert!(lent(&fences, &|_| true, &real, &plan).is_ok());
        let grants = here(r".config\orden\agents.json");
        assert!(judge(&grants, Use::Look).is_ok());
        assert!(judge(&grants, Use::Change).is_err());
        assert!(lent(&fences, &|_| true, &real, &grants).is_err());
        assert!(judge(&here(r"Documents\Orden\.orden"), Use::List).is_err());
        let letter = here("letter.txt");
        for using in [Use::List, Use::Look, Use::Change] {
            assert!(judge(&letter, using).is_ok(), "{using:?}");
        }
        assert!(touched(&fences, &real, Path::new(&letter)).is_ok());
    }
}
