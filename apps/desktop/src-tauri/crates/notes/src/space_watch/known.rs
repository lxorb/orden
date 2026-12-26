use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use super::identity::identity;
use super::walk::{found, found_hidden, ignored_path, present, unknown, walk, Found, Walked};
use crate::tree::MAX_ENTRIES;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Seen {
    Created(Found),
    Modified(Found),
    Removed { rel: PathBuf, dir: bool, id: Option<String> },
    Renamed { from: PathBuf, to: Found },
}
#[derive(Clone, Debug)]
struct Known {
    dir: bool,
    mark: Option<String>,
    id: Option<String>,
}
impl From<&Found> for Known {
    fn from(one: &Found) -> Self {
        Self { dir: one.dir, mark: one.mark.clone(), id: one.id.clone() }
    }
}
pub struct Settled {
    pub seen: Vec<Seen>,
    pub waiting: Vec<PathBuf>,
    pub unsure: bool,
}
#[derive(Default, Debug)]
pub struct Space {
    paths: BTreeMap<PathBuf, Known>,
    ids: HashMap<String, PathBuf>,
}
fn after(above: &Path, path: &Path) -> Option<PathBuf> {
    let mut rest = path.components();
    for part in above.components() {
        rest.next().filter(|one| *one == part)?;
    }
    Some(rest.as_path().to_path_buf())
}
impl Space {
    pub fn read(root: &Path) -> Result<Self, String> {
        let mut space = Self::default();
        let mut left = MAX_ENTRIES;
        walk(root, Path::new(""), &mut left, &mut |walked| match walked {
            Walked::Entry(one) => space.insert(&one),
            Walked::Link(_) | Walked::Unread(_) => {}
        })?;
        Ok(space)
    }
    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.paths.len()
    }
    fn insert(&mut self, one: &Found) {
        if let Some(id) = &one.id {
            self.ids.insert(id.clone(), one.rel.clone());
        }
        self.paths.insert(one.rel.clone(), Known::from(one));
    }
    fn remove_tree(&mut self, rel: &Path) -> Option<Known> {
        let under: Vec<PathBuf> = self.under(rel).collect();
        let mut was = None;
        for path in under {
            if let Some(known) = self.paths.remove(&path) {
                if let Some(id) = &known.id {
                    if self.ids.get(id) == Some(&path) {
                        self.ids.remove(id);
                    }
                }
                if path == rel {
                    was = Some(known);
                }
            }
        }
        was
    }
    fn move_tree(&mut self, from: &Path, to: &Path) {
        let under: Vec<PathBuf> = self.under(from).collect();
        for path in under {
            let Some(known) = self.paths.remove(&path) else {
                continue;
            };
            let rest = after(from, &path).unwrap_or_default();
            let moved = if rest.as_os_str().is_empty() { to.to_path_buf() } else { to.join(rest) };
            if let Some(id) = &known.id {
                self.ids.insert(id.clone(), moved.clone());
            }
            self.paths.insert(moved, known);
        }
    }
    fn under<'a>(&'a self, rel: &'a Path) -> impl Iterator<Item = PathBuf> + 'a {
        self.paths
            .range(rel.to_path_buf()..)
            .map(|(path, _)| path)
            .take_while(move |path| after(rel, path).is_some())
            .cloned()
    }
    pub fn moves_into(&self, now: &Space, root: &Path) -> Vec<Seen> {
        let mut moves: Vec<(&PathBuf, &PathBuf)> = now
            .ids
            .iter()
            .filter_map(|(id, to)| {
                let from = self.ids.get(id)?;
                let left = now.paths.get(from).is_none_or(|there| there.id.as_ref() != Some(id));
                (from != to && left).then_some((from, to))
            })
            .collect();
        moves.sort_by_key(|(from, _)| (from.components().count(), (*from).clone()));
        let mut taken: Vec<(&PathBuf, &PathBuf)> = Vec::new();
        let mut seen = Vec::new();
        for (from, to) in moves {
            let mut now_at = from.clone();
            for (above, there) in taken.iter().rev() {
                if let Some(rest) = after(above, &now_at) {
                    now_at = there.join(rest);
                    break;
                }
            }
            if now_at == *to {
                continue;
            }
            if let Some(found) = found(root, to) {
                taken.push((from, to));
                seen.push(Seen::Renamed { from: now_at, to: found });
            }
        }
        seen
    }
    pub fn settle(
        &mut self,
        root: &Path,
        touched: &BTreeSet<PathBuf>,
        hold: bool,
        released: &BTreeSet<PathBuf>,
    ) -> Settled {
        let mut names = Names { root, inside: HashMap::new(), left: HashMap::new() };
        let mut told: BTreeSet<PathBuf> = BTreeSet::new();
        let mut fresh: Vec<PathBuf> = touched.iter().cloned().collect();
        let mut seen = Vec::new();
        loop {
            for rel in fresh.drain(..) {
                self.tell(&mut names, rel, &mut told);
            }
            let before = seen.len();
            for rel in by_depth(&told) {
                self.arrived(&mut names, rel, &mut seen);
            }
            for one in &seen[before..] {
                if let Seen::Renamed { to, .. } = one {
                    fresh.extend(self.beneath(&mut names, touched, &to.rel));
                }
            }
            if seen.len() == before {
                break;
            }
        }
        let order = by_depth(&told);
        let mut waiting = Vec::new();
        let unread = order.iter().any(|rel| unknown(root, rel))
            || seen.iter().any(|one| matches!(one, Seen::Created(made) if made.unlisted));
        let mut unsure = false;
        let mut hidden: Option<Vec<Found>> = None;
        for rel in &order {
            if !self.paths.contains_key(*rel)
                || (present(root, rel) && !names.left.values().any(|one| one == *rel))
            {
                continue;
            }
            if hold && !released.contains(*rel) {
                waiting.push((*rel).clone());
                continue;
            }
            if let Some(was) = self.remove_tree(rel) {
                let landed = was.id.as_ref().and_then(|id| {
                    hidden
                        .get_or_insert_with(|| hidden_arrivals(root, touched))
                        .iter()
                        .find(|one| one.id.as_ref() == Some(id))
                        .cloned()
                });
                match landed {
                    Some(to) => seen.push(Seen::Renamed { from: (*rel).clone(), to }),
                    None if unread => unsure = true,
                    None => {
                        seen.push(Seen::Removed { rel: (*rel).clone(), dir: was.dir, id: was.id });
                    }
                }
            }
        }
        for rel in &order {
            self.stayed(&mut names, rel, &mut seen);
        }
        Settled { seen, waiting, unsure }
    }
    fn tell(&self, names: &mut Names, rel: PathBuf, told: &mut BTreeSet<PathBuf>) {
        if rel.as_os_str().is_empty() || ignored_path(&rel) {
            return;
        }
        let id = identity(&names.root.join(&rel));
        let known = self.paths.get(&rel);
        if id.is_some() && known.is_none_or(|known| known.id != id) {
            let own = names.spelled(&rel);
            if let Some(id) = id.filter(|_| known.is_some() && own != rel) {
                names.left.insert(id, rel.clone());
            }
            told.insert(own);
        }
        told.insert(rel);
    }
    fn beneath(
        &self,
        names: &mut Names,
        touched: &BTreeSet<PathBuf>,
        folder: &Path,
    ) -> Vec<PathBuf> {
        let mut ends: HashSet<&Path> = HashSet::new();
        for rel in touched {
            let mut parts = rel.components();
            while parts.next().is_some() {
                ends.insert(parts.as_path());
            }
        }
        let mut told = Vec::new();
        for path in self.under(folder) {
            let listed = self.paths[&path].dir.then(|| names.of(&path)).flatten();
            let here = listed.into_iter().flatten().map(|name| path.join(name));
            told.extend(here.filter(|one| !self.paths.contains_key(one)));
            let touched = after(folder, &path).is_some_and(|rest| ends.contains(rest.as_path()));
            if touched || !names.list(&path) {
                told.push(path);
            }
        }
        told
    }
    fn arrived(&mut self, names: &mut Names, rel: &Path, seen: &mut Vec<Seen>) {
        if self.paths.contains_key(rel) || found(names.root, rel).is_none() || !names.list(rel) {
            return;
        }
        let mut step = PathBuf::new();
        for part in rel.components() {
            step.push(part);
            if self.paths.contains_key(&step) {
                continue;
            }
            let Some(now) = found(names.root, &step) else {
                continue;
            };
            if let Some(rel) = now.id.as_ref().and_then(|id| names.left.get(id)).cloned() {
                if let Some(was) = self.remove_tree(&rel) {
                    seen.push(Seen::Removed { rel, dir: was.dir, id: was.id });
                }
            }
            if step == rel {
                self.arriving(names, now, seen);
            } else {
                self.placed(names, now, seen);
            }
        }
    }
    fn elsewhere(&self, now: &Found) -> Option<PathBuf> {
        self.ids.get(now.id.as_ref()?).filter(|known| **known != now.rel).cloned()
    }
    fn arriving(&mut self, names: &mut Names, now: Found, seen: &mut Vec<Seen>) {
        let root = names.root;
        let rel = now.rel.clone();
        let Some(folder) = self.placed(names, now, seen) else {
            return;
        };
        let mut inside = Vec::new();
        let mut left = MAX_ENTRIES.saturating_sub(self.paths.len());
        let mut whole = true;
        let listed = walk(root, &rel, &mut left, &mut |walked| match walked {
            Walked::Entry(one) => inside.push(one),
            Walked::Unread(_) => whole = false,
            Walked::Link(_) => {}
        });
        folder.unlisted = listed.is_err() || !whole;
        for one in inside {
            if !self.paths.contains_key(&one.rel) {
                self.placed(names, one, seen);
            }
        }
    }
    fn placed<'s>(
        &mut self,
        names: &mut Names,
        now: Found,
        seen: &'s mut Vec<Seen>,
    ) -> Option<&'s mut Found> {
        let from = self.elsewhere(&now).filter(|old| {
            found(names.root, old).and_then(|there| there.id) != now.id || !names.list(old)
        });
        if let Some(from) = from {
            self.move_tree(&from, &now.rel);
            self.insert(&now);
            seen.push(Seen::Renamed { from, to: now });
            None
        } else {
            self.insert(&now);
            seen.push(Seen::Created(now));
            match seen.last_mut() {
                Some(Seen::Created(made)) if made.dir => Some(made),
                _ => None,
            }
        }
    }
    fn stayed(&mut self, names: &mut Names, rel: &Path, seen: &mut Vec<Seen>) {
        let Some(known) = self.paths.get(rel).cloned() else {
            return;
        };
        let Some(now) = found(names.root, rel) else {
            return;
        };
        if now.dir != known.dir {
            self.remove_tree(rel);
            seen.push(Seen::Removed { rel: rel.to_path_buf(), dir: known.dir, id: known.id });
            self.arriving(names, now, seen);
            return;
        }
        if known.dir || (now.mark.is_some() && now.mark == known.mark && now.id == known.id) {
            return;
        }
        if let Some(old) = &known.id {
            if self.ids.get(old).is_some_and(|there| there == rel) {
                self.ids.remove(old);
            }
        }
        self.insert(&now);
        seen.push(Seen::Modified(now));
    }
}
struct Names<'a> {
    root: &'a Path,
    inside: HashMap<PathBuf, Option<HashSet<OsString>>>,
    left: HashMap<String, PathBuf>,
}
impl Names<'_> {
    fn of(&mut self, folder: &Path) -> Option<&HashSet<OsString>> {
        let at = self.root.join(folder);
        let names = self.inside.entry(folder.to_path_buf()).or_insert_with(|| {
            fs::read_dir(at).ok().map(|all| all.flatten().map(|one| one.file_name()).collect())
        });
        names.as_ref()
    }
    fn list(&mut self, rel: &Path) -> bool {
        rel.ancestors().all(|one| match (one.parent(), one.file_name()) {
            (Some(folder), Some(name)) => self.of(folder).is_none_or(|all| all.contains(name)),
            _ => true,
        })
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
fn by_depth(told: &BTreeSet<PathBuf>) -> Vec<&PathBuf> {
    let mut order: Vec<&PathBuf> = told.iter().collect();
    order.sort_by_key(|rel| rel.components().count());
    order
}
fn hidden_arrivals(root: &Path, touched: &BTreeSet<PathBuf>) -> Vec<Found> {
    touched
        .iter()
        .filter(|rel| ignored_path(rel))
        .filter_map(|rel| found_hidden(root, rel))
        .collect()
}
#[cfg(test)]
mod tests {
    use super::{Seen, Space};
    use std::collections::BTreeSet;
    use std::fs;
    use std::path::{Path, PathBuf};

    fn settle(space: &mut Space, root: &Path, touched: &[&str]) -> Vec<Seen> {
        let touched: BTreeSet<PathBuf> = touched.iter().map(PathBuf::from).collect();
        space.settle(root, &touched, false, &BTreeSet::new()).seen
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
        let space = Space::read(dir.path()).expect("read");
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
        let touched: BTreeSet<PathBuf> = ["Plan.md", "Trip"].iter().map(PathBuf::from).collect();
        let settled = space.settle(root, &touched, false, &BTreeSet::new());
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
        fs::remove_file(root.join("Trip/Old.md")).expect("removed");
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
        fs::remove_file(root.join("Plan.md")).expect("removed");
        orden_base::paths::put(root.join("plan.md"), "new words").expect("made again");
        let mut seen = said(&settle(&mut space, root, &["Plan.md", "plan.md"]));
        if !folds {
            seen.sort_by(|a, b| b.cmp(a));
        }
        assert_eq!(seen, ["removed Plan.md", "created plan.md"]);
        assert_eq!(space.len(), 3, "one entry has one name");
        for name in ["Day.md", "Idea.md"] {
            let file = fs::File::options().write(true).open(root.join(name)).expect("opened");
            let soon = std::time::SystemTime::now() + std::time::Duration::from_secs(60);
            file.set_modified(soon).expect("written a moment ago");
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
        fs::remove_file(root.join("Keep.md")).expect("removed");
        assert_eq!(
            said(&settle(&mut space, root, &["Keep.md", ".trash/Diary.md"])),
            ["removed Keep.md"]
        );
    }
    #[test]
    fn a_space_read_again_names_what_moved_since_and_not_what_moved_with_it() {
        let (dir, space) =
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
        fs::remove_file(root.join("Old.md")).expect("removed");
        let now = Space::read(root).expect("read");
        assert_eq!(
            said(&space.moves_into(&now, root)),
            [
                "renamed Plan.md Roadmap.md",
                "renamed Private Archive",
                "renamed Archive/One.md Archive/Uno.md",
                "renamed Archive/Deep/Two.md Two.md"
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
        let first: BTreeSet<PathBuf> = [PathBuf::from("Plan.md")].into();
        let settled = space.settle(root, &first, true, &BTreeSet::new());
        assert!(settled.seen.is_empty());
        assert_eq!(settled.waiting, [PathBuf::from("Plan.md")]);
        let second: BTreeSet<PathBuf> =
            [PathBuf::from("Plan.md"), Path::new("Later").join("Plan.md")].into();
        let released: BTreeSet<PathBuf> = settled.waiting.into_iter().collect();
        let settled = space.settle(root, &second, true, &released);
        assert!(settled.waiting.is_empty());
        assert_eq!(said(&settled.seen), ["created Later", "renamed Plan.md Later/Plan.md"]);
    }
    #[test]
    fn what_sync_leaves_alone_is_never_an_answer() {
        let (dir, mut space) = space_with(&["Plan.md"]);
        let root = dir.path();
        orden_base::paths::put(root.join(".Plan.md.1-0.orden.tmp"), "half").expect("a temp file");
        fs::create_dir_all(root.join(".git")).expect("a repository");
        assert!(
            settle(&mut space, root, &[".Plan.md.1-0.orden.tmp", ".git", ".git/HEAD"]).is_empty()
        );
    }
}
