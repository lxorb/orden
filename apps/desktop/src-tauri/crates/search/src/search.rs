use orden_base::Held as _;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use tauri::{AppHandle, Emitter, Manager};

use crate::fuzzy::{without_words, Fuzzy, FuzzyHit};
use crate::matcher::{Ended, Hit, Matcher, Note};
use crate::query::Query;
use crate::tags::tags_in;
use crate::turn::{Asked, Turn};
use orden_base::mark::mark_of;
use orden_base::paths::{is_markdown, is_shortcut, relative_to, walked_in_spaces};
use orden_notes::notes::words_of;
use orden_notes::space_watch::{says_gone, space_files};

const CAP: usize = 24_000_000;
struct Kept {
    mark: Option<String>,
    body: Arc<str>,
}
struct Warm {
    root: Option<PathBuf>,
    notes: HashMap<PathBuf, Kept>,
    by_size: BTreeSet<(Reverse<usize>, PathBuf)>,
    of: usize,
    characters: usize,
    dropped: usize,
    read: usize,
    whole: bool,
    cap: usize,
}
impl Default for Warm {
    fn default() -> Self {
        Self {
            root: None,
            notes: HashMap::new(),
            by_size: BTreeSet::new(),
            of: 0,
            characters: 0,
            dropped: 0,
            read: 0,
            whole: false,
            cap: CAP,
        }
    }
}
#[derive(Serialize)]
pub struct Warmth {
    notes: usize,
    of: usize,
    characters: usize,
    cap: usize,
    dropped: usize,
    read: usize,
    warm: bool,
}
impl Warm {
    fn keep(&mut self, path: &Path, mark: Option<String>, body: &Arc<str>) {
        if let Some(was) =
            self.notes.insert(path.to_path_buf(), Kept { mark, body: Arc::clone(body) })
        {
            self.characters = self.characters.saturating_sub(was.body.len());
            self.by_size.remove(&(Reverse(was.body.len()), path.to_path_buf()));
        }
        self.characters += body.len();
        self.by_size.insert((Reverse(body.len()), path.to_path_buf()));
        self.hold();
    }
    fn hold(&mut self) {
        while self.characters > self.cap {
            let Some((Reverse(len), path)) = self.by_size.pop_first() else {
                return;
            };
            if self.notes.remove(&path).is_some() {
                self.characters = self.characters.saturating_sub(len);
                self.dropped += 1;
            }
        }
    }
    fn warmth(&self) -> Warmth {
        Warmth {
            notes: self.notes.len(),
            of: self.of.max(self.notes.len()),
            characters: self.characters,
            cap: self.cap,
            dropped: self.dropped,
            read: self.read,
            warm: self.whole,
        }
    }
}
fn cache() -> &'static Mutex<Warm> {
    static WARM: OnceLock<Mutex<Warm>> = OnceLock::new();
    WARM.get_or_init(|| Mutex::new(Warm::default()))
}
fn held() -> MutexGuard<'static, Warm> {
    cache().held()
}
fn body_of(path: &Path) -> Result<Option<Arc<str>>, String> {
    let meta = match std::fs::metadata(path) {
        Ok(meta) if meta.is_file() => meta,
        Err(error) if !says_gone(&error) => return Err(error.to_string()),
        _ => return Ok(None),
    };
    let mark = mark_of(&meta);
    if mark.is_some() {
        let warm = held();
        if let Some(kept) = warm.notes.get(path).filter(|kept| kept.mark == mark) {
            return Ok(Some(Arc::clone(&kept.body)));
        }
    }
    let body: Arc<str> = Arc::from(words_of(path)?);
    let mut warm = held();
    warm.read += 1;
    warm.keep(path, mark, &body);
    Ok(Some(body))
}
#[tauri::command(async)]
pub fn warm_search(app: AppHandle, root: String) -> Result<Warmth, String> {
    let dir = walked_in_spaces(&app, &root)?;
    let (paths, _) = notes_in(&dir)?;
    {
        let mut warm = held();
        if warm.root.as_deref() != Some(dir.as_path()) {
            *warm = Warm::default();
            warm.root = Some(dir);
        }
        warm.of = paths.len();
        warm.whole = false;
    }
    for path in &paths {
        let _ = body_of(path);
    }
    let mut warm = held();
    warm.whole = true;
    Ok(warm.warmth())
}
const BATCH: usize = 24;
const HITS: &str = "orden://search-hits";
#[derive(Serialize)]
pub struct Tag {
    tag: String,
    count: usize,
}
#[derive(Serialize, Clone)]
struct Batch {
    id: u32,
    hits: Vec<Hit>,
    loose: Vec<FuzzyHit>,
}
#[tauri::command(async)]
pub fn search_space(
    window: tauri::Window,
    root: String,
    query: Query,
    terms: Vec<String>,
    limit: usize,
    asked: Asked,
    excluded: Vec<String>,
) -> Result<Ended, String> {
    let id = asked.id;
    let turn = Turn::of(asked);
    let app = window.app_handle();
    let dir = walked_in_spaces(app, &root)?;
    let left: HashSet<&str> = excluded.iter().map(String::as_str).collect();
    let fuzzy = Fuzzy::new(&terms);
    let narrowed = fuzzy.asks().then(|| Matcher::in_turn(without_words(&query), turn.clone()));
    let matcher = Matcher::in_turn(query, turn.clone());
    let mut pending: Vec<Hit> = Vec::new();
    let mut loose: Vec<FuzzyHit> = Vec::new();
    let mut found = 0;
    let (paths, mut ended) = notes_in(&dir)?;
    for path in paths {
        if turn.over() {
            return Ok(Ended::Unread);
        }
        if found >= limit {
            break;
        }
        let relative = relative_to(&dir, &path);
        if left_out(&relative, &left) {
            continue;
        }
        let body = match body_of(&path) {
            Ok(Some(body)) => body,
            Ok(None) => continue,
            Err(_) => {
                ended = Ended::Unread;
                continue;
            }
        };
        let shown = path.to_string_lossy();
        let name =
            path.file_name().map_or_else(String::new, |one| one.to_string_lossy().to_string());
        let note = Note::new(&shown, &relative, &name, &body);
        let mut hits = matcher.hits(&note, limit.saturating_sub(found));
        if !hits.is_empty() {
            found += hits.len();
            pending.append(&mut hits);
            if pending.len() >= BATCH {
                send(&window, id, &mut pending, Vec::new());
            }
            continue;
        }
        let Some(narrowed) = narrowed.as_ref() else {
            continue;
        };
        if narrowed.hits(&note, 1).is_empty() {
            continue;
        }
        if let Some(guess) = fuzzy.best(&note) {
            loose.push(guess);
        }
        if loose.len() > limit.saturating_mul(2) {
            loose = best(loose, limit);
        }
    }
    send(&window, id, &mut pending, best(loose, limit));
    let guessed = narrowed.map_or(Ended::Whole, |one| one.ended());
    Ok(ended.max(matcher.ended()).max(guessed))
}
fn best(mut loose: Vec<FuzzyHit>, most: usize) -> Vec<FuzzyHit> {
    loose.sort_by_key(|hit| Reverse(hit.score()));
    loose.truncate(most);
    loose
}
fn send(window: &tauri::Window, id: u32, pending: &mut Vec<Hit>, loose: Vec<FuzzyHit>) {
    if pending.is_empty() && loose.is_empty() {
        return;
    }
    let _ = window.app_handle().emit_to(
        window.label(),
        HITS,
        Batch { id, hits: std::mem::take(pending), loose },
    );
}
#[tauri::command(async)]
pub fn space_tags(app: AppHandle, root: String) -> Result<Vec<Tag>, String> {
    let dir = walked_in_spaces(&app, &root)?;
    let mut counts: HashMap<String, usize> = HashMap::new();
    for path in notes_in(&dir)?.0 {
        let Ok(Some(body)) = body_of(&path) else {
            continue;
        };
        for tag in tags_in(&body) {
            *counts.entry(tag).or_default() += 1;
        }
    }
    let mut tags: Vec<Tag> = counts.into_iter().map(|(tag, count)| Tag { tag, count }).collect();
    tags.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.tag.cmp(&b.tag)));
    Ok(tags)
}
fn left_out(relative: &str, excluded: &HashSet<&str>) -> bool {
    if excluded.is_empty() {
        return false;
    }
    if excluded.contains(relative) {
        return true;
    }
    let above = std::iter::successors(Some(relative), |one| Some(one.rsplit_once('/')?.0));
    above.skip(1).take_while(|one| !one.is_empty()).any(|one| excluded.contains(one))
}
fn notes_in(dir: &Path) -> Result<(Vec<PathBuf>, Ended), String> {
    let walked = space_files(dir)?;
    let paths = walked.files.into_iter().map(|one| dir.join(one.rel));
    let mut notes: Vec<PathBuf> =
        paths.filter(|path| is_markdown(path) || is_shortcut(path)).collect();
    notes.sort();
    Ok((notes, if walked.unread { Ended::Unread } else { Ended::Whole }))
}
#[cfg(test)]
mod tests {
    use super::{body_of, left_out, notes_in, Ended, Warm};
    use orden_notes::notes::MOST_NOTE_BYTES;
    use std::collections::HashSet;
    use std::fs;
    use std::path::Path;
    use std::sync::Arc;

    fn words(of: usize) -> Arc<str> {
        Arc::from("ink ".repeat(of).as_str())
    }
    #[test]
    fn a_note_linked_in_from_another_space_is_not_searched_in_this_one() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (work, home) = (dir.path().join("Work"), dir.path().join("Home"));
        fs::create_dir_all(&work).expect("a space");
        fs::create_dir_all(&home).expect("another space");
        orden_base::paths::put(work.join("One.md"), "words").expect("a note");
        orden_base::paths::put(home.join("secret.md"), "words").expect("a note of the other space");
        assert!(orden_base::paths::file_link(&home.join("secret.md"), &work.join("x.md")));
        assert_eq!(notes_in(&work), Ok((vec![work.join("One.md")], Ended::Whole)));
    }
    #[test]
    fn what_is_held_is_counted_once_per_note() {
        let mut warm = Warm::default();
        let plan = Path::new("Plan.md");
        warm.keep(plan, None, &words(2));
        assert_eq!(warm.notes.len(), 1);
        assert_eq!(warm.characters, 8);
        warm.keep(plan, None, &words(4));
        assert_eq!(warm.notes.len(), 1);
        assert_eq!(warm.characters, 16);
    }
    #[test]
    fn the_cap_lets_the_largest_notes_go_first() {
        let mut warm = Warm { cap: 100, ..Warm::default() };
        warm.keep(Path::new("Plan.md"), None, &words(5));
        warm.keep(Path::new("Ink.md"), None, &words(5));
        assert_eq!(warm.notes.len(), 2);
        assert_eq!(warm.dropped, 0);
        warm.keep(Path::new("Novel.md"), None, &words(100));
        assert_eq!(warm.dropped, 1);
        assert!(warm.characters <= warm.cap);
        assert!(!warm.notes.contains_key(Path::new("Novel.md")));
        assert!(warm.notes.contains_key(Path::new("Plan.md")));
    }
    #[test]
    fn a_note_rewritten_is_held_at_its_new_size() {
        let mut warm = Warm { cap: 100, ..Warm::default() };
        warm.keep(Path::new("Draft.md"), None, &words(20));
        warm.keep(Path::new("Draft.md"), None, &words(2));
        warm.keep(Path::new("Plan.md"), None, &words(15));
        assert_eq!(warm.characters, 68);
        assert_eq!(warm.dropped, 0);
        warm.keep(Path::new("Ink.md"), None, &words(10));
        assert_eq!(warm.dropped, 1);
        assert!(!warm.notes.contains_key(Path::new("Plan.md")));
        assert!(warm.notes.contains_key(Path::new("Draft.md")));
        assert_eq!(warm.characters, 48);
    }
    #[test]
    fn a_note_is_read_once_and_held_until_the_file_changes() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Plan.md");
        orden_base::paths::put(&note, "the quarter plan").expect("the note written");
        let read = || body_of(&note).expect("a note that can be read");
        let first = read().expect("the words");
        assert_eq!(&*first, "the quarter plan");
        assert!(Arc::ptr_eq(&first, &read().expect("the words")), "read twice");
        orden_base::paths::put(&note, "the quarter plan, rewritten").expect("the rewrite");
        assert_eq!(read().as_deref(), Some("the quarter plan, rewritten"));
        fs::remove_file(&note).expect("the note removed");
        assert_eq!(read(), None);
        let huge = dir.path().join("Dump.md");
        orden_base::paths::draft_file(&huge)
            .and_then(|file| file.set_len(MOST_NOTE_BYTES + 1))
            .expect("a file past the ceiling");
        assert!(body_of(&huge).is_err(), "a note left unread is not one without the words");
    }
    #[test]
    fn a_rewrite_of_the_same_size_in_the_same_millisecond_is_read_again() {
        use std::time::{Duration, SystemTime, UNIX_EPOCH};
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Plan.md");
        let written = |words: &str, at: SystemTime| {
            orden_base::paths::put(&note, words).expect("written");
            fs::File::options()
                .write(true)
                .open(&note)
                .and_then(|file| file.set_modified(at))
                .expect("its time");
        };
        let at = UNIX_EPOCH + Duration::new(1_700_000_000, 500_000_100);
        written("plan one", at);
        let read = || body_of(&note).expect("a note that can be read");
        assert_eq!(read().as_deref(), Some("plan one"));
        written("plan two", at + Duration::from_micros(100));
        assert_eq!(read().as_deref(), Some("plan two"));
    }
    #[test]
    fn a_space_leaves_out_a_note_and_everything_in_a_folder_it_leaves_out() {
        let left: HashSet<&str> = ["Archive", "Old/Plan.md"].into_iter().collect();
        assert!(left_out("Archive", &left));
        assert!(left_out("Archive/Deep/Note.md", &left));
        assert!(left_out("Old/Plan.md", &left));
        assert!(!left_out("Old", &left));
        assert!(!left_out("Archived.md", &left));
        assert!(!left_out("Plan.md", &HashSet::new()));
    }
}
