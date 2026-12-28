use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use super::identity::identity;
use super::walk::{found, found_hidden, ignored_path, walk, Found, Walked};
use crate::tree::MAX_ENTRIES;
use orden_base::paths::MAX_DEPTH;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Seen {
    Created(Found),
    Modified(Found),
    Removed { rel: PathBuf, dir: bool, id: Option<String> },
    Renamed { from: PathBuf, to: Found },
}
#[derive(Default)]
pub struct Settled {
    pub seen: Vec<Seen>,
    pub waiting: Vec<PathBuf>,
    pub unsure: bool,
}
pub type Touched = BTreeMap<PathBuf, bool>;
#[derive(Default, Debug)]
pub struct Space {
    paths: BTreeMap<PathBuf, Found>,
    ids: HashMap<String, PathBuf>,
}
fn after<'a>(above: &Path, path: &'a Path) -> Option<&'a Path> {
    let mut rest = path.components();
    for part in above.components() {
        rest.next().filter(|one| *one == part)?;
    }
    Some(rest.as_path())
}
impl Space {
    pub fn read(root: &Path) -> Self {
        let mut space = Self::default();
        space.read_again(root, &Touched::new());
        space
    }
    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.paths.len()
    }
    fn insert(&mut self, one: Found) {
        if let Some(was) = self.paths.remove(&one.rel) {
            self.forget(&was);
        }
        if let Some(id) = &one.id {
            self.ids.insert(id.clone(), one.rel.clone());
        }
        self.paths.insert(one.rel.clone(), one);
    }
    fn forget(&mut self, was: &Found) {
        if let Some(id) = was.id.as_ref().filter(|id| self.ids.get(*id) == Some(&was.rel)) {
            self.ids.remove(id);
        }
    }
    fn take_tree(&mut self, rel: &Path) -> Vec<Found> {
        let under: Vec<PathBuf> = self.under(rel).cloned().collect();
        let taken: Vec<Found> = under.iter().filter_map(|one| self.paths.remove(one)).collect();
        for one in &taken {
            self.forget(one);
        }
        taken
    }
    fn under<'a>(&'a self, rel: &'a Path) -> impl Iterator<Item = &'a PathBuf> {
        let from = self.paths.range(rel.to_path_buf()..).map(|(path, _)| path);
        from.take_while(move |path| after(rel, path).is_some())
    }
    fn elsewhere(&self, now: &Found) -> Option<&PathBuf> {
        let known = self.ids.get(now.id.as_ref()?)?;
        (*known != now.rel && self.paths[known].dir == now.dir).then_some(known)
    }
    pub fn read_again(&mut self, root: &Path, touched: &Touched) -> Vec<Seen> {
        let mut disk = Disk::new(root, touched);
        disk.take(self, Found { dir: true, ..Found::default() }, true);
        disk.told.extend(disk.at.keys().cloned());
        self.becomes(&disk, None).seen
    }
    pub fn settle(
        &mut self,
        root: &Path,
        touched: &Touched,
        hold: bool,
        released: &BTreeSet<PathBuf>,
    ) -> Settled {
        let (mut disk, mut passed) = (Disk::new(root, touched), Vec::new());
        for (rel, left) in touched.iter().filter(|(rel, _)| !ignored_path(rel)) {
            let own = disk.spelled(rel);
            disk.look(self, own.clone());
            disk.look(self, rel.clone());
            for name in disk.differing(self, &own) {
                disk.look(self, own.join(name));
            }
            disk.told.insert(own);
            if *left && !self.paths.contains_key(rel) && matches!(disk.state(rel), Some(None)) {
                passed.push(rel.clone());
            }
        }
        let (wait, gone): (Vec<_>, Vec<_>) =
            passed.into_iter().partition(|rel| hold && !released.contains(rel));
        let mut done = self.becomes(&disk, hold.then_some(released));
        let gone = gone.into_iter().map(|rel| Seen::Removed { rel, dir: false, id: None });
        done.seen.extend(gone);
        done.waiting.extend(wait);
        done
    }
    fn becomes(&mut self, disk: &Disk, released: Option<&BTreeSet<PathBuf>>) -> Settled {
        let mut done = Settled::default();
        let mut there: Vec<&Found> = disk.at.values().flatten().collect();
        there.retain(|one| !one.rel.as_os_str().is_empty());
        there.sort_by_cached_key(|one| (one.rel.components().count(), &one.rel));
        self.leave(disk, true, None, &mut done);
        while self.arrive(disk, &there, &mut done.seen)
            || self.replace_folders(&there)
            || self.leave(disk, false, released, &mut done)
        {}
        let came = |one: &Seen| match one {
            Seen::Created(to) | Seen::Renamed { to, .. } => Some(to.rel.clone()),
            _ => None,
        };
        let came: HashSet<PathBuf> = done.seen.iter().filter_map(came).collect();
        for now in there {
            let Some(was) = self.paths.get(&now.rel).filter(|was| was.dir == now.dir) else {
                continue;
            };
            let above = || now.rel.ancestors();
            let back = above().any(|one| disk.touched.get(one) == Some(&true))
                && !above().any(|one| came.contains(one));
            let came = came.contains(&now.rel);
            let told = !came && disk.told.contains(&now.rel);
            let same = !back
                && was.id == now.id
                && was.mark.as_ref().zip(now.mark.as_ref()).is_some_and(|(was, now)| {
                    if told {
                        was.settled() && was == now
                    } else {
                        was.written_as(now)
                    }
                });
            if now.dir && back {
                done.seen.push(Seen::Created(now.clone()));
            } else if !now.dir && !same {
                done.seen.push(Seen::Modified(now.clone()));
            }
            if !same || came || (now.dir && was != now) {
                self.insert(now.clone());
            }
        }
        done
    }
    fn replace_folders(&mut self, there: &[&Found]) -> bool {
        let other = there.iter().filter(|now| now.dir).filter(|now| {
            let was = self.paths.get(&now.rel);
            was.is_some_and(|was| was.dir && was.id != now.id)
        });
        let depth = |one: &Found| one.rel.components().count();
        let other: Vec<Found> = other.map(|now| (*now).clone()).collect();
        let highest = other.first().map(depth);
        for now in other.into_iter().take_while(|now| Some(depth(now)) == highest) {
            self.insert(now);
        }
        highest.is_some()
    }
    fn arrive(&mut self, disk: &Disk, there: &[&Found], seen: &mut Vec<Seen>) -> bool {
        let before = seen.len();
        for now in there {
            let into = |above: &Path| {
                let both = disk.at.get(above).and_then(Option::as_ref).zip(self.paths.get(above));
                both.is_some_and(|(now, was)| was.dir && was.id == now.id)
            };
            let above = now.rel.parent().filter(|above| !above.as_os_str().is_empty());
            if self.paths.contains_key(&now.rel) || !above.is_none_or(into) {
                continue;
            }
            let left = |from: &&PathBuf| {
                let there = disk.state(from);
                after(from, &now.rel).is_none()
                    && there.is_some_and(|there| there.as_ref().is_none_or(|one| one.id != now.id))
            };
            if let Some(from) = self.elsewhere(now).filter(left).cloned() {
                for was in self.take_tree(&from) {
                    let rest = after(&from, &was.rel).into_iter().flat_map(Path::components);
                    let rel = now.rel.components().chain(rest).collect();
                    self.insert(Found { rel, ..was });
                }
                seen.push(Seen::Renamed { from, to: (*now).clone() });
            } else {
                self.insert((*now).clone());
                seen.push(Seen::Created((*now).clone()));
            }
        }
        seen.len() > before
    }
    fn leave(
        &mut self,
        disk: &Disk,
        respelled: bool,
        released: Option<&BTreeSet<PathBuf>>,
        done: &mut Settled,
    ) -> bool {
        let before = self.paths.len();
        let gone = |rel: &&PathBuf| {
            let both = disk.state(rel).zip(self.paths.get(*rel));
            both.is_some_and(|(now, was)| match now {
                Some(now) => !respelled && now.dir != was.dir,
                None if respelled => found(disk.root, rel)
                    .is_ok_and(|one| one.is_some_and(|one| one.id.is_none() || one.id != was.id)),
                None => true,
            })
        };
        let inside = disk.whole.iter().flat_map(|folder| self.under(folder));
        let all: BTreeSet<_> = inside.chain(disk.at.keys()).filter(gone).cloned().collect();
        let hidden = disk.touched.keys().filter(|rel| !all.is_empty() && ignored_path(rel));
        let hidden = hidden.filter_map(|rel| found_hidden(disk.root, rel));
        let mut hidden: HashMap<_, _> = hidden.map(|to| (to.id.clone(), to)).collect();
        done.waiting.clear();
        for rel in all {
            let held = released.is_some_and(|released| !released.contains(&rel));
            if !self.paths.contains_key(&rel) {
                continue;
            }
            if held && disk.state(&rel).is_some_and(Option::is_none) {
                done.waiting.push(rel);
                continue;
            }
            let was = self.take_tree(&rel).swap_remove(0);
            match hidden.remove(&was.id).filter(|to| to.id.is_some()) {
                Some(to) => done.seen.push(Seen::Renamed { from: was.rel, to }),
                None if disk.unread => done.unsure = true,
                None => done.seen.push(Seen::Removed { rel: was.rel, dir: was.dir, id: was.id }),
            }
        }
        self.paths.len() < before
    }
}
struct Disk<'a> {
    root: &'a Path,
    touched: &'a Touched,
    names: HashMap<PathBuf, Option<HashSet<OsString>>>,
    at: HashMap<PathBuf, Option<Found>>,
    whole: HashSet<PathBuf>,
    told: HashSet<PathBuf>,
    unread: bool,
}
impl<'a> Disk<'a> {
    fn new(root: &'a Path, touched: &'a Touched) -> Self {
        let (names, at, whole, told) = Default::default();
        Self { root, touched, names, at, whole, told, unread: false }
    }
    fn differing(&mut self, space: &Space, folder: &Path) -> Vec<OsString> {
        if !self.at.get(folder).and_then(Option::as_ref).is_some_and(|one| one.dir) {
            return Vec::new();
        }
        let known = space.under(folder).filter(|path| path.parent() == Some(folder));
        let known = known.filter_map(|path| path.file_name()).map(OsString::from).collect();
        let listed = self.of(folder).into_iter();
        listed.flat_map(|all| all.symmetric_difference(&known)).cloned().collect()
    }
    fn state(&self, rel: &Path) -> Option<&Option<Found>> {
        let (at, there) = rel.ancestors().find_map(|one| Some((one, self.at.get(one)?)))?;
        match there {
            Some(_) if at == rel => Some(there),
            Some(one) if one.dir && !self.whole.contains(at) => None,
            _ => Some(&None),
        }
    }
    fn look(&mut self, space: &Space, rel: PathBuf) {
        let mut next = vec![rel];
        while let Some(rel) = next.pop() {
            if self.state(&rel).is_some() {
                continue;
            }
            let mut step = PathBuf::new();
            for part in rel.components().take(MAX_DEPTH) {
                let listed = self.of(&step).is_none_or(|all| all.contains(part.as_os_str()));
                step.push(part);
                if self.state(&step).is_some() {
                    continue;
                }
                if !listed {
                    self.at.insert(step.clone(), None);
                    continue;
                }
                let was = space.paths.get(&step);
                match found(self.root, &step) {
                    Ok(Some(one)) => {
                        let same = was.is_some_and(|was| was.dir && was.id == one.id);
                        let deep = one.dir && (!same || self.touched.get(&step) == Some(&true));
                        next.extend(self.take(space, one, deep));
                    }
                    Ok(None) => {
                        self.at.insert(step.clone(), None);
                    }
                    Err(_) => self.unread = true,
                }
            }
        }
    }
    fn take(&mut self, space: &Space, top: Found, deep: bool) -> Vec<PathBuf> {
        let (mut all, mut unread) = (vec![top], HashSet::new());
        if deep {
            let top = all[0].rel.clone();
            let walked = walk(self.root, &top, &mut { MAX_ENTRIES }, &mut |one| match one {
                Walked::Entry(one) => all.push(one),
                Walked::Unread(rel) => unread.extend(rel.parent().map(Path::to_path_buf)),
                Walked::Link(_) => {}
            });
            for one in all.iter_mut().filter(|one| one.dir) {
                one.unlisted |= walked.is_err() || unread.contains(&one.rel);
                self.unread |= one.unlisted;
                if !one.unlisted {
                    self.whole.insert(one.rel.clone());
                }
            }
        }
        let olds = all.iter().filter_map(|one| space.elsewhere(one)).cloned().collect();
        self.at.extend(all.into_iter().map(|one| (one.rel.clone(), Some(one))));
        olds
    }
    fn of(&mut self, folder: &Path) -> Option<&HashSet<OsString>> {
        let at = self.root.join(folder);
        let names = self.names.entry(folder.to_path_buf()).or_insert_with(|| {
            fs::read_dir(at).ok()?.map(|one| Some(one.ok()?.file_name())).collect()
        });
        names.as_ref()
    }
    fn spelled(&mut self, rel: &Path) -> PathBuf {
        let mut own = PathBuf::new();
        for part in rel.components().map(|part| part.as_os_str().to_owned()) {
            let at = self.root.join(&own);
            let all = self.of(&own).filter(|all| !all.contains(&part));
            let id = all.and_then(|_| identity(&at.join(&part)));
            let listed = id.and_then(|id| {
                self.of(&own)?.iter().find(|one| identity(&at.join(one)).as_ref() == Some(&id))
            });
            own.push(listed.cloned().unwrap_or(part));
        }
        own
    }
}
#[cfg(test)]
mod tests {
    use super::{Seen, Space, Touched};
    use std::collections::BTreeSet;
    use std::fs;
    use std::path::{Path, PathBuf};

    fn settle(space: &mut Space, root: &Path, touched: &[&str]) -> Vec<Seen> {
        space.settle(root, &told(touched, false), false, &BTreeSet::new()).seen
    }
    fn told(touched: &[&str], moved: bool) -> Touched {
        touched.iter().map(|rel| (PathBuf::from(rel), moved)).collect()
    }
    fn said(seen: &[Seen]) -> Vec<String> {
        seen.iter()
            .map(|one| match one {
                Seen::Created(to) => format!("created {}", slash(&to.rel)),
                Seen::Modified(to) => format!("modified {}", slash(&to.rel)),
                Seen::Removed { rel, .. } => format!("removed {}", slash(rel)),
                Seen::Renamed { from, to } => {
                    format!("renamed {} {}", slash(from), slash(&to.rel))
                }
            })
            .collect()
    }
    fn slash(path: &Path) -> String {
        path.to_string_lossy().replace('\\', "/")
    }
    fn space_with(files: &[&str]) -> (tempfile::TempDir, Space) {
        let dir = tempfile::tempdir().expect("a folder");
        for file in files {
            let path = dir.path().join(file);
            if let Some(folder) = path.parent() {
                fs::create_dir_all(folder).expect("its folder");
            }
            orden_base::paths::put(path, "words").expect("a file");
        }
        let space = Space::read(dir.path());
        (dir, space)
    }
    #[test]
    fn a_new_file_and_a_new_folder_with_everything_in_it() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        orden_base::paths::put(root.join("Idea.md"), "new").expect("a note");
        fs::create_dir_all(root.join("Trip").join("Days")).expect("folders");
        orden_base::paths::put(root.join("Trip").join("Days").join("One.md"), "")
            .expect("a note inside");
        assert_eq!(
            said(&settle(&mut space, root, &["Idea.md", "Trip"])),
            ["created Idea.md", "created Trip", "created Trip/Days", "created Trip/Days/One.md"]
        );
    }
    #[test]
    fn a_look_at_everything_tells_a_file_copied_over_with_its_size_and_time_kept() {
        let (dir, _) = space_with(&["Plan.md"]);
        let plan = dir.path().join("Plan.md");
        let then = fs::metadata(&plan).and_then(|meta| meta.modified()).expect("its time");
        let mut space = Space::read(dir.path());
        orden_base::mark::a_tick_in(&std::env::temp_dir());
        orden_base::paths::put(&plan, "other").expect("copied over");
        orden_base::paths::stamped(&plan, fs::FileTimes::new().set_modified(then))
            .expect("its time kept");
        assert_eq!(said(&space.read_again(dir.path(), &Touched::new())), ["modified Plan.md"]);
        assert_eq!(said(&space.read_again(dir.path(), &Touched::new())), [""; 0]);
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_moved_in_that_will_not_list_in_full_arrives_unlisted() {
        use std::os::unix::fs::PermissionsExt;
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        let trip = root.join("Trip");
        fs::create_dir_all(&trip).expect("a folder");
        orden_base::paths::put(trip.join("Days.md"), "words").expect("a note inside");
        fs::set_permissions(&trip, fs::Permissions::from_mode(0o644)).expect("chmod 644");
        let seen = settle(&mut space, root, &["Trip"]);
        fs::set_permissions(&trip, fs::Permissions::from_mode(0o755)).expect("opened");
        assert_eq!(said(&seen), ["created Trip"]);
        let Seen::Created(folder) = &seen[0] else {
            panic!("not made");
        };
        assert!(folder.unlisted, "unread, not empty");
    }
    #[cfg(unix)]
    #[test]
    fn a_file_missing_while_another_place_does_not_read_is_not_told_as_removed() {
        use std::os::unix::fs::PermissionsExt;
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        let trip = root.join("Trip");
        fs::create_dir_all(&trip).expect("a folder");
        orden_base::carry::replace(&root.join("Plan.md"), &trip.join("Plan.md")).expect("moved");
        fs::set_permissions(&trip, fs::Permissions::from_mode(0o644)).expect("chmod 644");
        let settled =
            space.settle(root, &told(&["Plan.md", "Trip"], true), false, &BTreeSet::new());
        fs::set_permissions(&trip, fs::Permissions::from_mode(0o755)).expect("opened");
        assert_eq!(said(&settled.seen), ["created Trip"]);
        assert!(settled.unsure, "the whole space has to be looked at");
    }
    #[test]
    fn written_again_is_modified_and_touched_alone_is_nothing() {
        let (dir, mut space) = space_with(&["Plan.md", "Other.md"]);
        let root = dir.path();
        orden_base::paths::put(root.join("Plan.md"), "words, and more of them").expect("edited");
        assert_eq!(said(&settle(&mut space, root, &["Plan.md", "Other.md"])), ["modified Plan.md"]);
        assert!(settle(&mut space, root, &["Plan.md"]).is_empty(), "nothing moved since");
    }
    #[test]
    fn a_chain_of_renames_in_one_batch_is_every_rename_and_nothing_removed() {
        let (dir, mut space) = space_with(&["a.md", "b.md", "c.md"]);
        let root = dir.path();
        for (from, to) in [("c.md", "d.md"), ("b.md", "c.md"), ("a.md", "b.md")] {
            orden_base::carry::replace(&root.join(from), &root.join(to)).expect("renamed");
        }
        assert_eq!(
            said(&settle(&mut space, root, &["a.md", "b.md", "c.md", "d.md"])),
            ["renamed c.md d.md", "renamed b.md c.md", "renamed a.md b.md"]
        );
    }
    #[test]
    fn a_rename_and_a_move_into_a_folder_keep_their_identity() {
        let (dir, mut space) = space_with(&["Plan.md", "Idea.md", "Projects/Keep.md"]);
        let root = dir.path();
        let plan = space.ids.iter().find(|(_, rel)| rel.as_path() == Path::new("Plan.md"));
        let plan = plan.map(|(id, _)| id.clone()).expect("an identity");
        orden_base::carry::replace(&root.join("Plan.md"), &root.join("Roadmap.md"))
            .expect("renamed");
        orden_base::carry::replace(&root.join("Idea.md"), &root.join("Projects").join("Idea.md"))
            .expect("moved");
        let seen =
            settle(&mut space, root, &["Plan.md", "Roadmap.md", "Idea.md", "Projects/Idea.md"]);
        assert_eq!(said(&seen), ["renamed Plan.md Roadmap.md", "renamed Idea.md Projects/Idea.md"]);
        let Seen::Renamed { to, .. } = &seen[0] else {
            panic!("not a rename");
        };
        assert_eq!(to.id.as_ref(), Some(&plan));
    }
    #[test]
    fn a_folder_renamed_is_one_answer_and_its_notes_follow_it() {
        let (dir, mut space) = space_with(&["Projects/One.md", "Projects/Deep/Two.md"]);
        let root = dir.path();
        orden_base::carry::replace(&root.join("Projects"), &root.join("Archive")).expect("renamed");
        let seen =
            settle(&mut space, root, &["Projects", "Archive", "Projects/One.md", "Archive/One.md"]);
        assert_eq!(said(&seen), ["renamed Projects Archive"]);
        orden_base::paths::put(
            root.join("Archive").join("Deep").join("Two.md"),
            "later, and longer",
        )
        .expect("edited");
        assert_eq!(
            said(&settle(&mut space, root, &["Archive/Deep/Two.md"])),
            ["modified Archive/Deep/Two.md"],
            "what was in it is known at its new place"
        );
    }
    #[test]
    fn what_happens_in_a_folder_is_told_when_the_folder_is_renamed_too() {
        let (dir, mut space) = space_with(&["Trip/Day.md", "Trip/Idea.md", "Trip/Old.md"]);
        let root = dir.path();
        let moved = |from: &str, to: &str| {
            orden_base::carry::replace(&root.join(from), &root.join(to)).expect("renamed");
        };
        moved("Trip/Day.md", "Trip/Plan.md");
        orden_base::kept::delete_own_file(root.join("Trip/Old.md")).expect("removed");
        moved("Trip", "Box");
        orden_base::paths::put(root.join("Box/Idea.md"), "longer words").expect("edited");
        moved("Box", "Cabin");
        let inside = ["Trip/Day.md", "Trip/Plan.md", "Trip/Old.md", "Box/Idea.md"];
        assert_eq!(
            said(&settle(&mut space, root, &[&inside[..], &["Trip", "Box", "Cabin"]].concat())),
            [
                "renamed Trip Cabin",
                "renamed Cabin/Day.md Cabin/Plan.md",
                "removed Cabin/Old.md",
                "modified Cabin/Idea.md"
            ]
        );
        moved("Cabin/Plan.md", "Cabin/Night.md");
        moved("Cabin", "Trip");
        assert_eq!(
            said(&settle(&mut space, root, &["Cabin", "Trip"])),
            ["renamed Cabin Trip", "renamed Trip/Plan.md Trip/Night.md"],
            "also when only the folder is told"
        );
        assert_eq!(space.len(), 3);
    }
    #[test]
    fn a_folder_renamed_is_told_first_and_what_was_renamed_in_it_from_its_new_place() {
        let (dir, mut space) = space_with(&["T/B.md", "T/C.md"]);
        let root = dir.path();
        for (from, to) in [("T", "S"), ("S/B.md", "S/Z.md"), ("S/C.md", "S/Y.md")] {
            orden_base::carry::replace(&root.join(from), &root.join(to)).expect("renamed");
        }
        assert_eq!(
            said(&settle(&mut space, root, &["T", "S", "S/B.md", "S/Z.md", "S/C.md", "S/Y.md"])),
            ["renamed T S", "renamed S/C.md S/Y.md", "renamed S/B.md S/Z.md"]
        );
    }
    #[test]
    fn a_folder_renamed_to_the_name_another_just_left_is_told_after_it() {
        let (dir, mut space) = space_with(&["R/A.md", "T/A.md"]);
        let root = dir.path();
        for (from, to) in [("R", "S"), ("T", "R")] {
            orden_base::carry::replace(&root.join(from), &root.join(to)).expect("renamed");
        }
        assert_eq!(
            said(&settle(&mut space, root, &["R", "S", "T"])),
            ["renamed R S", "renamed T R"]
        );
    }
    #[test]
    fn a_folder_that_takes_the_place_of_another_is_told_by_what_is_in_it() {
        let (dir, mut space) = space_with(&["Trip/Day.md", "New/Night.md", "New/In/Low.md"]);
        let root = dir.path();
        let moved = |from: &str, to: &str| {
            orden_base::carry::replace(&root.join(from), &root.join(to)).expect("renamed");
        };
        moved("Trip", "Tmp");
        moved("New", "Trip");
        moved("Tmp", "New");
        assert_eq!(
            said(&settle(&mut space, root, &["Trip", "New", "Tmp"])),
            [
                "renamed Trip/Day.md New/Day.md",
                "renamed New/In Trip/In",
                "renamed New/Night.md Trip/Night.md"
            ]
        );
        moved("Trip", ".Away");
        fs::create_dir(root.join("Trip")).expect("made again");
        assert_eq!(
            said(&settle(&mut space, root, &["Trip"])),
            ["removed Trip/In", "removed Trip/Night.md"]
        );
        assert_eq!(space.len(), 3);
    }
    #[test]
    fn a_file_that_becomes_a_folder_and_a_file_again_is_told_as_removed_and_made() {
        let (dir, mut space) = space_with(&["Plan"]);
        let root = dir.path();
        orden_base::kept::delete_own_file(root.join("Plan")).expect("removed");
        fs::create_dir(root.join("Plan")).expect("a folder");
        orden_base::paths::put(root.join("Plan/Day.md"), "new").expect("made");
        assert_eq!(
            said(&settle(&mut space, root, &["Plan"])),
            ["removed Plan", "created Plan", "created Plan/Day.md"]
        );
        orden_base::carry::delete(root.join("Plan")).expect("removed");
        orden_base::paths::put(root.join("Plan"), "words").expect("a file again");
        assert_eq!(said(&settle(&mut space, root, &["Plan"])), ["removed Plan", "created Plan"]);
        assert_eq!(space.len(), 1);
    }
    #[test]
    fn what_came_into_a_folder_while_it_had_another_name_is_told_where_it_is_now() {
        let (dir, mut space) = space_with(&["Trip/Day.md"]);
        let root = dir.path();
        orden_base::carry::replace(&root.join("Trip"), &root.join("Tmp")).expect("renamed");
        orden_base::paths::put(root.join("Tmp/Night.md"), "new").expect("made");
        orden_base::carry::replace(&root.join("Tmp"), &root.join("Trip")).expect("renamed back");
        assert_eq!(
            said(&settle(&mut space, root, &["Trip", "Tmp", "Tmp/Night.md"])),
            ["created Trip/Night.md"]
        );
    }
    #[test]
    fn what_was_moved_away_and_back_is_told_whole() {
        let (dir, mut space) = space_with(&["Plan.md", "Trip/Days/One.md"]);
        let root = dir.path();
        let moved = |from: &str, to: &str| {
            orden_base::carry::replace(&root.join(from), &root.join(to)).expect("renamed");
        };
        moved("Plan.md", "Goals.md");
        moved("Goals.md", "Plan.md");
        moved("Trip", "Tmp");
        orden_base::paths::put(root.join("Tmp/Days/One.md"), "longer words").expect("edited");
        moved("Tmp", "Trip");
        let touched = told(&["Plan.md", "Goals.md", "Trip", "Tmp"], true);
        let settled = space.settle(root, &touched, true, &[PathBuf::from("Goals.md")].into());
        assert_eq!(
            said(&settled.seen),
            [
                "modified Plan.md",
                "created Trip",
                "created Trip/Days",
                "modified Trip/Days/One.md",
                "removed Goals.md"
            ]
        );
        assert_eq!(settled.waiting, [PathBuf::from("Tmp")], "it may stand again in a moment");
        assert_eq!(space.len(), 4);
    }
    #[test]
    fn a_name_that_changes_its_case_and_back_is_renamed_each_time() {
        let (dir, mut space) = space_with(&["Plan.md", "Trip/Day.md"]);
        let root = dir.path();
        let folds = root.join("plan.MD").exists();
        let mut renamed = |from: &str, to: &str, touched: &[&str]| {
            crate::notes::move_entry(&root.join(from), &root.join(to), true).expect("respelled");
            let seen = said(&settle(&mut space, root, touched));
            assert_eq!(space.len(), 3, "one entry has one name");
            seen
        };
        for (from, to) in [("Plan.md", "plan.md"), ("plan.md", "Plan.md")] {
            assert_eq!(renamed(from, to, &[from, to]), [format!("renamed {from} {to}")]);
        }
        for (from, to) in [("Trip", "trip"), ("trip", "Trip")] {
            let day = format!("{to}/Day.md");
            assert_eq!(renamed(from, to, &[&day]), [format!("renamed {from} {to}")]);
        }
        let touched = if folds {
            ["PLAN.md", "trip/day.md", "trip/Night.md"]
        } else {
            ["Plan.md", "Trip/Day.md", "Trip/Night.md"]
        };
        orden_base::paths::put(root.join(touched[1]), "longer words").expect("edited");
        orden_base::paths::put(root.join(touched[2]), "new").expect("made");
        assert_eq!(
            said(&settle(&mut space, root, &touched)),
            ["created Trip/Night.md", "modified Trip/Day.md"],
            "another spelling is what the disk lists"
        );
    }
    #[test]
    fn a_file_made_again_in_another_case_and_one_just_written_are_each_told_once() {
        let (dir, mut space) = space_with(&["Plan.md", "Day.md", "Idea.md"]);
        let root = dir.path();
        let folds = root.join("plan.MD").exists();
        orden_base::kept::delete_own_file(root.join("Plan.md")).expect("removed");
        orden_base::paths::put(root.join("plan.md"), "new words").expect("made again");
        let mut seen = said(&settle(&mut space, root, &["Plan.md", "plan.md"]));
        if !folds {
            seen.sort_by(|a, b| b.cmp(a));
        }
        assert_eq!(seen, ["removed Plan.md", "created plan.md"]);
        assert_eq!(space.len(), 3, "one entry has one name");
        for name in ["Day.md", "Idea.md"] {
            let soon = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
            orden_base::paths::stamped(root.join(name), fs::FileTimes::new().set_modified(soon))
                .expect("written a moment ago");
        }
        let touched = if folds { ["day.md", "idea.md"] } else { ["Day.md", "Idea.md"] };
        let mut seen = said(&settle(&mut space, root, &touched));
        seen.sort();
        assert_eq!(seen, ["modified Day.md", "modified Idea.md"]);
    }
    #[test]
    fn a_second_name_the_disk_lists_beside_the_first_is_a_note_of_its_own() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        fs::hard_link(root.join("Plan.md"), root.join("Twin.md")).expect("linked");
        assert_eq!(said(&settle(&mut space, root, &["Twin.md"])), ["created Twin.md"]);
        assert_eq!(space.len(), 2);
    }
    #[test]
    fn a_folder_removed_is_one_answer() {
        let (dir, mut space) = space_with(&["Old/One.md", "Old/Two.md", "Keep.md"]);
        let root = dir.path();
        orden_base::carry::delete(root.join("Old")).expect("removed");
        assert_eq!(
            said(&settle(&mut space, root, &["Old/One.md", "Old/Two.md", "Old"])),
            ["removed Old"]
        );
        assert_eq!(space.len(), 1);
    }
    #[test]
    fn a_note_and_a_folder_moved_somewhere_hidden_are_renamed_there() {
        let (dir, mut space) = space_with(&["Diary.md", "Private/One.md", "Keep.md"]);
        let root = dir.path();
        fs::create_dir_all(root.join(".trash")).expect("a hidden folder");
        orden_base::carry::replace(&root.join("Diary.md"), &root.join(".trash").join("Diary.md"))
            .expect("moved");
        orden_base::carry::replace(&root.join("Private"), &root.join(".trash").join("Private"))
            .expect("moved");
        assert_eq!(
            said(&settle(
                &mut space,
                root,
                &["Diary.md", ".trash/Diary.md", "Private", ".trash/Private"]
            )),
            ["renamed Diary.md .trash/Diary.md", "renamed Private .trash/Private"]
        );
        assert_eq!(space.len(), 1, "nothing hidden is known");
        orden_base::kept::delete_own_file(root.join("Keep.md")).expect("removed");
        assert_eq!(
            said(&settle(&mut space, root, &["Keep.md", ".trash/Diary.md"])),
            ["removed Keep.md"]
        );
    }
    #[test]
    fn a_space_read_again_names_what_moved_since_and_not_what_moved_with_it() {
        let (dir, mut space) =
            space_with(&["Private/One.md", "Private/Deep/Two.md", "Plan.md", "Old.md"]);
        let root = dir.path();
        orden_base::carry::replace(&root.join("Private"), &root.join("Archive")).expect("renamed");
        orden_base::carry::replace(
            &root.join("Archive").join("Deep").join("Two.md"),
            &root.join("Two.md"),
        )
        .expect("moved out");
        orden_base::carry::replace(
            &root.join("Archive").join("One.md"),
            &root.join("Archive").join("Uno.md"),
        )
        .expect("renamed inside");
        orden_base::carry::replace(&root.join("Plan.md"), &root.join("Roadmap.md"))
            .expect("renamed");
        orden_base::kept::delete_own_file(root.join("Old.md")).expect("removed");
        assert_eq!(
            said(&space.read_again(root, &Touched::new())),
            [
                "renamed Private Archive",
                "renamed Plan.md Roadmap.md",
                "renamed Archive/Deep/Two.md Two.md",
                "renamed Archive/One.md Archive/Uno.md",
                "removed Old.md"
            ]
        );
    }
    #[test]
    fn a_save_by_rename_is_modified() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        orden_base::paths::put(root.join("Plan.md.tmp"), "saved by another editor")
            .expect("the temp file");
        orden_base::carry::replace(&root.join("Plan.md.tmp"), &root.join("Plan.md"))
            .expect("renamed over");
        assert_eq!(
            said(&settle(&mut space, root, &["Plan.md.tmp", "Plan.md"])),
            ["modified Plan.md"]
        );
    }
    #[test]
    fn a_rename_over_another_note_is_that_note_written_and_the_first_removed() {
        let (dir, mut space) = space_with(&["A.md", "B.md"]);
        let root = dir.path();
        orden_base::paths::put(root.join("B.md"), "B's longer words").expect("B edited");
        let _ = settle(&mut space, root, &["B.md"]);
        orden_base::carry::replace(&root.join("B.md"), &root.join("A.md")).expect("B over A");
        assert_eq!(
            said(&settle(&mut space, root, &["B.md", "A.md"])),
            ["removed B.md", "modified A.md"]
        );
    }
    #[test]
    fn a_note_renamed_away_and_made_again_is_both() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        orden_base::carry::replace(&root.join("Plan.md"), &root.join("Plan (old).md"))
            .expect("renamed");
        orden_base::paths::put(root.join("Plan.md"), "new").expect("made again");
        assert_eq!(
            said(&settle(&mut space, root, &["Plan.md", "Plan (old).md"])),
            ["renamed Plan.md Plan (old).md", "created Plan.md"]
        );
    }
    #[test]
    fn a_move_split_across_two_batches_is_still_a_move() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        fs::create_dir_all(root.join("Later")).expect("a folder");
        orden_base::carry::replace(&root.join("Plan.md"), &root.join("Later").join("Plan.md"))
            .expect("moved");
        let settled = space.settle(root, &told(&["Plan.md"], true), true, &BTreeSet::new());
        assert!(settled.seen.is_empty());
        assert_eq!(settled.waiting, [PathBuf::from("Plan.md")]);
        let released: BTreeSet<PathBuf> = settled.waiting.into_iter().collect();
        let settled =
            space.settle(root, &told(&["Plan.md", "Later/Plan.md"], true), true, &released);
        assert!(settled.waiting.is_empty());
        assert_eq!(said(&settled.seen), ["created Later", "renamed Plan.md Later/Plan.md"]);
    }
    #[test]
    fn what_sync_leaves_alone_is_never_an_answer() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        orden_base::paths::put(root.join(".Plan.md.1-0.orden.tmp"), "half").expect("a temp file");
        fs::create_dir_all(root.join(".git")).expect("a repository");
        let touched = told(&[".Plan.md.1-0.orden.tmp", ".git", ".git/HEAD", ".git/gone"], true);
        assert!(space.settle(root, &touched, false, &BTreeSet::new()).seen.is_empty());
    }
}
