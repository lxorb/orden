use std::collections::BTreeMap;
use std::fs;
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use serde_json::Value;
use tauri::{AppHandle, Manager as _};

use crate::approvals::{self, Asking};
use crate::grants::{Grant, Mode, Scope};
use crate::verbs::window::FILE;
use crate::verbs::{
    bad, failed, word, Answer, Category, Code, Drawn, FileEntry, FileKind, Files, FilesDone,
    FilesOp,
};
use crate::Caller;
use orden_base::clock;
use orden_base::gone::{leads_nowhere, says_gone};
use orden_base::paths::{
    at_most, below, made, opened_to_pour, own_folders, placed, real, real_entry, relative_to,
    unnamed, Place, Rooted, MOST_PICTURE,
};
use orden_base::shown::media_kind;
use orden_base::trees::trees_of;
use orden_base::Held as _;
use orden_notes::notes::{bytes_over, held, read_at, removed_if, Nothing, Was, Wrote};
use orden_notes::{like, text_in, wide_mark};

static NEXT: AtomicU64 = AtomicU64::new(1);
static LENT: Mutex<BTreeMap<u64, String>> = Mutex::new(BTreeMap::new());
const SHOWN_IN: Duration = Duration::from_secs(30);
const PDF: &[u8] = b"%PDF-";
const MOST_READ: usize = 1_000_000;
const MOST_LISTED: usize = 500;
const MOST_WALKED: usize = 20_000;
const MOST_SEARCHED: u64 = 2_000_000;
const READ_FIRST: &str = "read it, then send the rev that gave as if_rev";
const PART: &str = "part-";
const SKIPPED: [&str; 2] = [".git", "node_modules"];
pub fn answer(app: &AppHandle, caller: &Caller, asked: &Files) -> Answer {
    Answer::of(allowed(app, caller, asked).and_then(|(path, to)| {
        let fenced = match caller {
            Caller::Reader => Vec::new(),
            Caller::Agent(_) => fences(app),
        };
        let trees = trees_of(app, &touched(asked.op, &path, to.as_deref())).inside_spaces();
        let held = tauri::async_runtime::block_on(trees.taken()).map_err(failed)?;
        let (mut result, whole) = done(asked, &path, to.as_deref(), &fenced).map_err(failed)?;
        drop(held);
        if let Some(whole) = whole {
            let said = lending(&whole, |id| {
                let file = serde_json::json!({ "path": path, "held": id });
                crate::endpoint::ask(app, FILE, file, SHOWN_IN)
            });
            result = seen(result, said).map_err(failed)?;
        }
        Ok(if reads(asked.op) {
            Answer::untrusted(path.display().to_string(), result)
        } else {
            Answer::ok(result)
        })
    }))
}
fn lending<T>(whole: &[u8], ask: impl FnOnce(u64) -> T) -> T {
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    LENT.held().insert(id, STANDARD.encode(whole));
    let said = ask(id);
    LENT.held().remove(&id);
    said
}
pub fn lent(id: u64) -> Answer {
    let body = LENT.held().get(&id).cloned();
    body.map_or_else(|| failed("that file is no longer lent"), |body| encoded(&body))
}
fn encoded(body: &str) -> Answer {
    Answer::ok(serde_json::json!({ "body": body, "base64": true }))
}
#[derive(serde::Deserialize)]
#[serde(untagged)]
enum Shown {
    Picture { picture: Drawn },
    Words { text: String, truncated: bool },
}
fn seen(read: FilesDone, said: Result<Value, String>) -> Result<FilesDone, String> {
    let shown: Option<Shown> = said
        .and_then(|said| serde_json::from_value(said).map_err(|why| why.to_string()))
        .map_err(|why| format!("{why}. With base64 you read its bytes instead"))?;
    let (picture, content, truncated) = match shown {
        None => return Ok(read),
        Some(Shown::Picture { picture }) => (Some(picture), None, false),
        Some(Shown::Words { text, truncated }) => (None, Some(text), truncated),
    };
    let FilesDone { path, rev, .. } = read;
    let rev = rev.map(|rev| rev_of(&rev, truncated));
    Ok(FilesDone { path, content, picture, truncated, rev, ..FilesDone::default() })
}
pub fn writable(app: &AppHandle, caller: &Caller, asked: &str) -> Result<PathBuf, Answer> {
    reachable(app, caller, asked, FilesOp::Write)
}
pub fn reachable(
    app: &AppHandle,
    caller: &Caller,
    asked: &str,
    op: FilesOp,
) -> Result<PathBuf, Answer> {
    let asked = Files { op, path: asked.to_owned(), ..Files::default() };
    allowed(app, caller, &asked).map(|(path, _)| path)
}
fn allowed(
    app: &AppHandle,
    caller: &Caller,
    asked: &Files,
) -> Result<(PathBuf, Option<PathBuf>), Answer> {
    if !caller.holds(Scope::Files) {
        return Err(Answer::error(
            Code::NotGranted,
            "files outside the spaces need the files scope, which the reader grants in Settings > Agents",
        ));
    }
    let found = |one: &str| {
        let path = absolute(app, one)?;
        match caller {
            Caller::Reader => crate::working::on_disk(app, &path),
            Caller::Agent(_) => Ok(settled(asked.op, &path)),
        }
    };
    let path = found(&asked.path).map_err(bad)?;
    let to = asked.to.as_deref().map(found).transpose().map_err(bad)?;
    if matches!(caller, Caller::Agent(_)) || asked.op == FilesOp::Delete {
        unfenced(&fences(app), asked.op, &path, to.as_deref())?;
    }
    if let Caller::Agent(grant) = caller {
        question(app, grant, asked, &path, to.as_deref())?;
    }
    Ok((path, to))
}
pub fn settled(op: FilesOp, path: &Path) -> PathBuf {
    let real = match op {
        FilesOp::Stat | FilesOp::Move | FilesOp::Copy | FilesOp::Delete => real_entry(path),
        FilesOp::Read
        | FilesOp::Write
        | FilesOp::Append
        | FilesOp::List
        | FilesOp::Mkdir
        | FilesOp::Search
        | FilesOp::Changes => real(path),
    };
    orden_base::real::plain(&real)
}
pub fn picture(app: &AppHandle, caller: &Caller, asked: &str) -> Answer {
    Answer::of(reachable(app, caller, asked, FilesOp::Read).and_then(|path| {
        let bytes = at_most(&path, MOST_PICTURE).map_err(failed)?;
        let bytes = bytes.ok_or_else(|| failed(format!("{asked} is larger than 24 MB")))?;
        Ok(encoded(&STANDARD.encode(bytes)))
    }))
}
pub fn pick_reach(app: &AppHandle, path: &Path) -> PathBuf {
    reach_of(&own_folders(app), path)
}
fn reach_of(fenced: &[PathBuf], path: &Path) -> PathBuf {
    if path.is_dir() {
        return path.to_path_buf();
    }
    match path.parent() {
        Some(folder)
            if folder.parent().is_some_and(|above| !above.as_os_str().is_empty())
                && unfenced(fenced, FilesOp::Copy, folder, None).is_ok() =>
        {
            folder.to_path_buf()
        }
        _ => path.to_path_buf(),
    }
}
pub fn reaches(app: &AppHandle, path: &Path) -> Result<(), Answer> {
    reached(orden_base::paths::spaces_dir(app).ok().as_deref(), &own_folders(app), path)
}
pub fn reached(spaces: Option<&Path>, own: &[PathBuf], path: &Path) -> Result<(), Answer> {
    match spaces.map(|spaces| placed(spaces, path)) {
        Some(Place::In) => Ok(()),
        Some(Place::Out | Place::Unsure) | None => outside(own, path),
    }
}
fn outside(own: &[PathBuf], path: &Path) -> Result<(), Answer> {
    met(&rooted(own), path, false)?.map_or(Ok(()), |_| {
        Err(Answer::error(
            Code::NotGranted,
            format!(
                "{} is in Orden's own folder, with the agents' grants and the sites' cookies: no agent reaches it",
                path.display()
            ),
        ))
    })
}
fn rooted(fenced: &[PathBuf]) -> Vec<Rooted> {
    fenced.iter().map(PathBuf::as_path).map(Rooted::of).collect()
}
fn met(walls: &[Rooted], path: &Path, whole: bool) -> Result<Option<usize>, Answer> {
    let asked = here(path).map_err(bad)?;
    Ok(walls.iter().position(|wall| !asked.clear_of(wall) || (whole && !wall.clear_of(&asked))))
}
fn reads(op: FilesOp) -> bool {
    matches!(op, FilesOp::Read | FilesOp::List | FilesOp::Search | FilesOp::Changes)
}
fn changes(op: FilesOp) -> bool {
    match op {
        FilesOp::Write
        | FilesOp::Append
        | FilesOp::Mkdir
        | FilesOp::Move
        | FilesOp::Copy
        | FilesOp::Delete => true,
        FilesOp::Read | FilesOp::List | FilesOp::Stat | FilesOp::Search | FilesOp::Changes => false,
    }
}
pub fn absolute(app: &AppHandle, asked: &str) -> Result<PathBuf, String> {
    under_home(asked, app.path().home_dir().ok().as_deref())
}
pub fn on_this_computer(asked: &str) -> Result<(), String> {
    let parted = |one: u8| one == b'\\' || one == b'/';
    let bytes = asked.as_bytes();
    let twice = bytes.len() >= 2 && parted(bytes[0]) && parted(bytes[1]);
    let nt = bytes.len() >= 4 && parted(bytes[0]) && &bytes[1..3] == b"??" && parted(bytes[3]);
    let local_drive = bytes.starts_with(br"\\?\")
        && bytes.get(4).is_some_and(u8::is_ascii_alphabetic)
        && bytes.get(5) == Some(&b':')
        && bytes.get(6).is_none_or(|one| *one == b'\\');
    if (twice || nt) && !local_drive {
        return Err(format!(
            "{asked} is on another computer or a device: agents reach only this computer's files"
        ));
    }
    Ok(())
}
fn here(path: &Path) -> Result<Rooted, String> {
    on_this_computer(&path.to_string_lossy())?;
    let named = std::path::absolute(path).map_err(|why| format!("{}: {why}", path.display()))?;
    on_this_computer(&named.to_string_lossy())?;
    let found = Rooted::of(path);
    on_this_computer(&found.real().to_string_lossy())?;
    match unnamed(found.real()) {
        Some(why) => Err(format!("{} {why}", path.display())),
        None => Ok(found),
    }
}
pub fn found_here(asked: &str, home: Option<&Path>) -> Result<PathBuf, String> {
    let path = orden_base::real::plain(&under_home(asked, home)?);
    here(&path).map(|found| found.spelled().to_path_buf())
}
pub fn under_home(asked: &str, home: Option<&Path>) -> Result<PathBuf, String> {
    let asked = asked.trim_start();
    on_this_computer(asked)?;
    let rest = asked
        .strip_prefix("~/")
        .or_else(|| asked.strip_prefix("~\\"))
        .or_else(|| (asked == "~").then_some(""));
    let given = match rest {
        Some(rest) => home.ok_or_else(|| "this account has no home folder".to_owned())?.join(rest),
        None => PathBuf::from(asked),
    };
    on_this_computer(&given.to_string_lossy())?;
    if !given.is_absolute() {
        return Err(format!(
            "{asked} is not an absolute path: say where it is, or start it with ~/"
        ));
    }
    Ok(orden_base::paths::folded(&given))
}
fn fences(app: &AppHandle) -> Vec<PathBuf> {
    orden_base::paths::spaces_dir(app).ok().into_iter().chain(own_folders(app)).collect()
}
fn unfenced(fenced: &[PathBuf], op: FilesOp, path: &Path, to: Option<&Path>) -> Result<(), Answer> {
    let whole = matches!(op, FilesOp::Move | FilesOp::Copy | FilesOp::Delete);
    let walls = rooted(fenced);
    for one in std::iter::once(path).chain(to) {
        let why = match met(&walls, one, whole)? {
            None => continue,
            Some(0) => "that is in your spaces: use read_note, write_note, move_file, trash_file or create_folder, which keep links, undo and sync right",
            Some(_) => "that holds Orden's own folder, with the agents' grants and the sites' cookies: no agent reaches it",
        };
        return Err(Answer::error(Code::NotGranted, why));
    }
    Ok(())
}
fn fenced_off(walls: &[Rooted], path: &Path) -> bool {
    !matches!(met(walls, path, false), Ok(None))
}
fn question(
    app: &AppHandle,
    grant: &Grant,
    asked: &Files,
    path: &Path,
    to: Option<&Path>,
) -> Result<(), Answer> {
    let category = if asked.op == FilesOp::Delete {
        Category::Deleting
    } else if changes(asked.op) && grant.mode == Mode::Confirm && grant.asks(Category::Writing) {
        Category::Writing
    } else {
        Category::Files
    };
    let always = category == Category::Files && always_allowed(grant, asked.op, path, to);
    if always || !grant.asks(category) {
        return Ok(());
    }
    let folder = asked_about(grant, asked.op, path, to);
    let key = approvals::key(
        "files",
        &[
            &word(asked.op),
            &path.display().to_string(),
            &to.map_or_else(String::new, |one| one.display().to_string()),
        ],
    );
    approvals::unless_allowed(
        app,
        Asking {
            site: Some(folder.display().to_string()),
            ..Asking::of(grant, category, summary(asked.op, path, to), key)
        },
    )
}
fn covered(grant: &Grant, folder: &Path) -> bool {
    ancestors(folder).any(|one| grant.always(&one.to_string_lossy(), Category::Files))
}
fn always_allowed(grant: &Grant, op: FilesOp, path: &Path, to: Option<&Path>) -> bool {
    covered(grant, &folder_of(path, op)) && to.is_none_or(|to| covered(grant, &folder_of(to, op)))
}
fn asked_about(grant: &Grant, op: FilesOp, path: &Path, to: Option<&Path>) -> PathBuf {
    let from = folder_of(path, op);
    match to.map(|to| folder_of(to, op)) {
        Some(into) if covered(grant, &from) && !covered(grant, &into) => into,
        _ => from,
    }
}
fn folder_of(path: &Path, op: FilesOp) -> PathBuf {
    let about_a_folder =
        matches!(op, FilesOp::List | FilesOp::Search | FilesOp::Changes | FilesOp::Mkdir)
            || path.is_dir();
    if about_a_folder {
        path.to_path_buf()
    } else {
        path.parent().map_or_else(|| path.to_path_buf(), Path::to_path_buf)
    }
}
fn ancestors(folder: &Path) -> impl Iterator<Item = &Path> {
    folder.ancestors().filter(|one| !one.as_os_str().is_empty())
}
fn summary(op: FilesOp, path: &Path, to: Option<&Path>) -> String {
    let path = path.display();
    let to = to.map_or_else(String::new, |one| one.display().to_string());
    match op {
        FilesOp::Read => format!("Read {path}"),
        FilesOp::Write => format!("Write {path}"),
        FilesOp::Append => format!("Add to {path}"),
        FilesOp::List | FilesOp::Stat => format!("Look in {path}"),
        FilesOp::Mkdir => format!("Make the folder {path}"),
        FilesOp::Move => format!("Move {path} to {to}"),
        FilesOp::Copy => format!("Copy {path} to {to}"),
        FilesOp::Delete => format!("Delete {path} for good"),
        FilesOp::Search => format!("Search {path}"),
        FilesOp::Changes => format!("Watch {path}"),
    }
}
fn entry(path: &Path) -> Result<FileEntry, String> {
    let meta = fs::symlink_metadata(path).map_err(|why| format!("{}: {why}", path.display()))?;
    let kind = if meta.file_type().is_symlink() {
        FileKind::Link
    } else if meta.is_dir() {
        FileKind::Folder
    } else {
        FileKind::File
    };
    Ok(FileEntry {
        path: path.display().to_string(),
        kind,
        size: if kind == FileKind::File { meta.len() } else { 0 },
        modified: meta.modified().map_or(0, clock::at),
    })
}
fn touched<'a>(op: FilesOp, path: &'a Path, to: Option<&'a Path>) -> Vec<&'a Path> {
    if changes(op) {
        std::iter::once(path).chain(to).collect()
    } else {
        vec![]
    }
}
fn done(
    asked: &Files,
    path: &Path,
    to: Option<&Path>,
    fenced: &[PathBuf],
) -> Result<(FilesDone, Option<Vec<u8>>), String> {
    let mut out = FilesDone { path: path.display().to_string(), ..FilesDone::default() };
    let mut whole = None;
    match asked.op {
        FilesOp::Read => whole = read(path, asked.base64, &mut out)?,
        FilesOp::Write => {
            let before = if path.is_file() && !asked.base64 {
                start_of(path, 2).unwrap_or_default()
            } else {
                Vec::new()
            };
            let bytes = content(asked, wide_mark(&before))?;
            let part = asked.if_rev.as_ref().is_some_and(|rev| rev.starts_with(PART));
            let then =
                if part { "the rev of a truncated read only deletes it" } else { READ_FIRST };
            written(path, &bytes, asked.if_rev.clone(), then)?;
        }
        FilesOp::Append => {
            let (old, rev) = match read_at(path, held) {
                Ok((old, rev)) => (old.ok_or("it is too large to add to")?, Some(rev)),
                Err(why) if says_gone(path, &why) => (Vec::new(), None),
                Err(why) => return Err(format!("{}: {why}", path.display())),
            };
            written(path, &content(asked, &old)?, rev, "add to it again")?;
        }
        FilesOp::List => list(path, &mut out)?,
        FilesOp::Stat => out.entries.push(entry(path)?),
        FilesOp::Mkdir => fs::create_dir_all(path).map_err(|why| why.to_string())?,
        FilesOp::Move => moved(path, outside_of(path, needed(to)?)?)?,
        FilesOp::Copy => copied(path, outside_of(path, needed(to)?)?)?,
        FilesOp::Delete => deleted(path, asked.if_rev.as_ref().map(|rev| rev_of(rev, false)))?,
        FilesOp::Search => {
            if asked.glob.is_none() && asked.text.is_none() {
                return Err("say what to look for: glob, text or both".to_owned());
            }
            walk(path, fenced, &mut out, |found, file| {
                searched(found, file, asked.glob.as_deref(), asked.text.as_deref())
            })?;
        }
        FilesOp::Changes => {
            let since = asked.since.unwrap_or(0);
            out.now = Some(clock::now());
            walk(path, fenced, &mut out, |_, file| file.modified > since)?;
        }
    }
    Ok((out, whole))
}
fn needed(to: Option<&Path>) -> Result<&Path, String> {
    to.ok_or_else(|| "say where it goes, as to".to_owned())
}
fn outside_of<'a>(from: &Path, to: &'a Path) -> Result<&'a Path, String> {
    orden_base::carry::into_itself(from, to).map(|()| to)
}
fn content(asked: &Files, before: &[u8]) -> Result<Vec<u8>, String> {
    let words = asked.content.as_deref().ok_or("say what goes in it, as content")?;
    let more = if asked.base64 {
        STANDARD.decode(words).map_err(|why| format!("content is not base64: {why}"))?
    } else {
        like(before, words)
    };
    Ok([before, &more].concat())
}
fn read(path: &Path, base64: bool, out: &mut FilesDone) -> Result<Option<Vec<u8>>, String> {
    if path.is_dir() {
        return Err(format!("{} is a folder: list it", path.display()));
    }
    let failing = |why| format!("{}: {why}", path.display());
    let (whole, rev) = read_at(path, held).map_err(failing)?;
    let cut = whole.is_none();
    let bytes = whole.map_or_else(|| start_of(path, MOST_READ + 1), Ok).map_err(failing)?;
    out.truncated = bytes.len() > MOST_READ;
    out.rev = Some(rev_of(&rev, out.truncated));
    let first = &bytes[..bytes.len().min(MOST_READ)];
    let raw = base64 || first.starts_with(PDF);
    let text = if raw { None } else { text_in(first, out.truncated) };
    out.base64 = text.is_none();
    out.content = Some(text.unwrap_or_else(|| STANDARD.encode(first)));
    if base64 || !out.base64 {
        return Ok(None);
    }
    if !cut && u64::try_from(bytes.len()).is_ok_and(|len| len <= MOST_PICTURE) {
        return Ok(Some(bytes));
    }
    let kind = media_kind(path).unwrap_or_default();
    if first.starts_with(PDF) || kind.starts_with("image/") || kind == "application/pdf" {
        let megabytes = |size: u64| size.div_ceil(1024 * 1024);
        return Err(format!(
            "{} is {} MB, and a picture or a PDF is shown at most {} MB large: make a smaller one of it with process and read that",
            path.display(),
            megabytes(fs::metadata(path).map_err(failing)?.len()),
            megabytes(MOST_PICTURE),
        ));
    }
    Ok(None)
}
fn start_of(path: &Path, most: usize) -> std::io::Result<Vec<u8>> {
    let mut bytes = vec![0; most];
    fs::File::open(path)?.read_exact(&mut bytes)?;
    Ok(bytes)
}
fn list(path: &Path, out: &mut FilesDone) -> Result<(), String> {
    let mut names: Vec<PathBuf> = fs::read_dir(path)
        .map_err(|why| format!("{}: {why}", path.display()))?
        .filter_map(Result::ok)
        .map(|one| one.path())
        .collect();
    names.sort();
    if names.len() > MOST_LISTED {
        names.truncate(MOST_LISTED);
        out.truncated = true;
    }
    out.entries = names.iter().filter_map(|one| entry(one).ok()).collect();
    Ok(())
}
fn moved(from: &Path, to: &Path) -> Result<(), String> {
    room_at(to)?;
    orden_base::carry::move_whole(from, to, "move")
}
fn copied(from: &Path, to: &Path) -> Result<(), String> {
    room_at(to)?;
    orden_base::carry::copy_kept(from, to)
}
fn room_at(to: &Path) -> Result<(), String> {
    if fs::symlink_metadata(to).is_ok() {
        return Err(format!("{} is there already", to.display()));
    }
    to.parent().map_or(Ok(()), orden_base::paths::made)
}
fn rev_of(rev: &str, part: bool) -> String {
    let whole = rev.strip_prefix(PART).unwrap_or(rev);
    [if part { PART } else { "" }, whole].concat()
}
fn read_as(rev: Option<String>) -> Was {
    rev.map_or(Was::Nothing(Nothing::None), |rev| Was::Read { token: Some(rev) })
}
fn landed<T>(path: &Path, wrote: &Wrote<T>, then: &str) -> Result<(), String> {
    if matches!(wrote, Wrote::Landed(_)) {
        return Ok(());
    }
    Err(format!(
        "{} is not what this call has read, so it was left as it is: {then}",
        path.display()
    ))
}
fn written(path: &Path, bytes: &[u8], rev: Option<String>, then: &str) -> Result<(), String> {
    path.parent().map_or(Ok(()), made)?;
    let shown = path.display().to_string();
    if path.exists() && opened_to_pour(path).is_none() {
        return Err(format!("{shown} may not be written to"));
    }
    landed(path, &bytes_over(path, bytes, &read_as(rev), held)?, then)
}
fn deleted(path: &Path, rev: Option<String>) -> Result<(), String> {
    let refused = |why: std::io::Error| format!("{}: {why}", path.display());
    match fs::metadata(path) {
        Ok(there) if there.is_file() => {
            landed(path, &removed_if(path, &read_as(rev), held)?, READ_FIRST)
        }
        Err(why) if !leads_nowhere(&why) => Err(refused(why)),
        _ => orden_base::carry::delete(path).map_err(refused),
    }
}
fn walk(
    root: &Path,
    fenced: &[PathBuf],
    out: &mut FilesDone,
    mut keep: impl FnMut(&str, &FileEntry) -> bool,
) -> Result<(), String> {
    if !root.is_dir() {
        return Err(format!("{} is not a folder", root.display()));
    }
    let walls = rooted(fenced);
    let mut waiting = vec![root.to_path_buf()];
    let mut walked = 0;
    while let Some(folder) = waiting.pop() {
        let Ok(inside) = fs::read_dir(&folder) else {
            continue;
        };
        for one in inside.flatten() {
            walked += 1;
            if walked > MOST_WALKED || out.entries.len() >= MOST_LISTED {
                out.truncated = true;
                return Ok(());
            }
            let path = one.path();
            let Ok(found) = entry(&path) else {
                continue;
            };
            if found.kind == FileKind::Folder {
                let name = one.file_name();
                if !fenced_off(&walls, &path) && !SKIPPED.iter().any(|skip| name == *skip) {
                    waiting.push(path);
                }
                continue;
            }
            if keep(&relative_to(root, &path), &found) {
                out.entries.push(found);
            }
        }
    }
    Ok(())
}
fn searched(relative: &str, file: &FileEntry, glob: Option<&str>, text: Option<&str>) -> bool {
    if let Some(glob) = glob {
        let name = relative.rsplit('/').next().unwrap_or(relative);
        let against = if glob.contains('/') { relative } else { name };
        if !globbed(glob, against) {
            return false;
        }
    }
    let Some(text) = text else {
        return true;
    };
    if file.kind != FileKind::File || file.size > MOST_SEARCHED {
        return false;
    }
    let words = fs::read(&file.path).ok().and_then(|bytes| text_in(&bytes, false));
    words.is_some_and(|words| words.to_lowercase().contains(&text.to_lowercase()))
}
fn globbed(glob: &str, name: &str) -> bool {
    let glob: Vec<char> = glob.chars().collect();
    let name: Vec<char> = name.chars().collect();
    matched(&glob, &name, (0, 0), &mut std::collections::HashSet::new())
}
fn same_letter(one: char, other: char) -> bool {
    one == other || one.to_lowercase().eq(other.to_lowercase())
}
fn matched(
    glob: &[char],
    name: &[char],
    (g, n): (usize, usize),
    failed: &mut std::collections::HashSet<(usize, usize)>,
) -> bool {
    if failed.contains(&(g, n)) {
        return false;
    }
    let found = match (glob.get(g), name.get(n)) {
        (None, None) => true,
        (Some('*'), _) if glob.get(g + 1) == Some(&'*') => {
            let rest = if glob.get(g + 2) == Some(&'/') { g + 3 } else { g + 2 };
            (n..=name.len()).any(|at| matched(glob, name, (rest, at), failed))
        }
        (Some('*'), _) => {
            let run = name[n..].iter().position(|one| *one == '/').map_or(name.len(), |at| n + at);
            (n..=run).any(|at| matched(glob, name, (g + 1, at), failed))
        }
        (Some('?'), Some(one)) if *one != '/' => matched(glob, name, (g + 1, n + 1), failed),
        (Some(want), Some(one)) if same_letter(*want, *one) => {
            matched(glob, name, (g + 1, n + 1), failed)
        }
        _ => false,
    };
    if !found {
        failed.insert((g, n));
    }
    found
}
pub fn hidden_within(root: &Path, path: &Path) -> bool {
    below(root, path)
        .is_none_or(|rest| rest.iter().any(|step| step.to_string_lossy().starts_with('.')))
}
#[cfg(test)]
mod tests {
    use super::*;
    use orden_base::trees::trees_in;

    #[test]
    fn a_change_locks_every_path_it_touches_and_a_read_locks_none() {
        let (from, to) = (Path::new("/a/from.md"), Path::new("/b/to.md"));
        for op in [FilesOp::Move, FilesOp::Copy] {
            assert_eq!(touched(op, from, Some(to)), [from, to]);
        }
        for op in [FilesOp::Write, FilesOp::Append, FilesOp::Mkdir, FilesOp::Delete] {
            assert_eq!(touched(op, from, None), [from]);
        }
        for op in [FilesOp::Read, FilesOp::List, FilesOp::Stat, FilesOp::Search, FilesOp::Changes] {
            assert!(touched(op, from, Some(to)).is_empty());
        }
    }
    #[test]
    fn a_path_on_another_computer_or_a_device_is_refused_before_any_file_is_touched() {
        let home = std::env::temp_dir();
        for far in [
            r"\\attacker.example\share\report.md",
            "//attacker.example/share/report.md",
            r"\/attacker.example/share",
            r"/\attacker.example\share",
            r"\\?\UNC\attacker.example\share\a.md",
            "//?/UNC/attacker.example/share/a.md",
            r"\\.\pipe\x",
            r"\\.\C:\a.md",
            r"\??\UNC\attacker.example\share",
            r"\??\C:\a.md",
            r"\\?\C:..\a.md",
            r"\\?\Volume{1234}\a.md",
            r"  \\attacker.example\share  ",
        ] {
            let said = under_home(far, Some(&home)).expect_err(far);
            assert!(said.contains("on another computer"), "{far}: {said}");
            assert!(here(Path::new(far.trim())).is_err(), "{far}");
        }
        let far_home = PathBuf::from(r"\\attacker.example\home");
        assert!(under_home("~/a.md", Some(&far_home)).is_err());
        for near in
            [r"\\?\C:\Users\me\a.md", r"\\?\C:", "/home/me/a.md", r"C:\Users\me\a.md", "~/a.md"]
        {
            assert_eq!(on_this_computer(near), Ok(()), "{near}");
        }
        assert_eq!(
            under_home("~/a.md", Some(&home)).expect("home"),
            orden_base::paths::folded(&home.join("a.md"))
        );
    }
    #[test]
    fn a_path_found_here_is_the_file_it_names_without_a_step_aside() {
        let (_dir, root) = temp();
        let found = |asked: &str| found_here(asked, Some(&root));
        assert_eq!(found("~/Downloads/../a.md"), Ok(root.join("a.md")));
        assert!(found("a.md").is_err());
        #[cfg(unix)]
        assert_eq!(found("~/a.md "), Ok(root.join("a.md ")));
        #[cfg(windows)]
        assert_eq!(found(r"\\?\C:\Users\a.md"), Ok(PathBuf::from(r"C:\Users\a.md")));
    }
    #[cfg(windows)]
    #[test]
    fn a_link_or_a_drive_that_leads_to_a_share_is_no_path_here() {
        let (_dir, root) = temp();
        let link = root.join("photos");
        std::os::windows::fs::symlink_dir(r"\\localhost\C$\Windows", &link).expect("a link");
        let net = |asked: &[&str]| std::process::Command::new("net").args(asked).output();
        let mapped = net(&["use", "O:", r"\\localhost\C$"]).expect("net");
        let said = [link.join("new.md"), PathBuf::from(r"O:\Windows")]
            .map(|path| found_here(&path.display().to_string(), None));
        let _ = net(&["use", "O:", "/delete", "/y"]);
        assert!(mapped.status.success(), "{}", String::from_utf8_lossy(&mapped.stderr));
        for one in said {
            assert!(one.as_ref().is_err_and(|why| why.contains("on another computer")), "{one:?}");
        }
    }
    #[test]
    fn a_glob_reads_as_a_shell_reads_one() {
        for (glob, name) in [
            ("*.rs", "main.rs"),
            ("note?.md", "note1.md"),
            ("**/*.md", "a/b/c.md"),
            ("**/*.md", "c.md"),
            ("src/**/mod.rs", "src/agents/mod.rs"),
            ("README*", "readme.md"),
            ("?.md", "ü.md"),
            ("note-?.md", "note-日.md"),
            ("Ärger*", "ärger.txt"),
            ("*.MD", "Übersicht.md"),
        ] {
            assert!(globbed(glob, name), "{glob} {name}");
        }
        let many = "a".repeat(200);
        for (glob, name) in [
            ("*.rs", "main.ts"),
            ("*.md", "a/b.md"),
            ("src/*/mod.rs", "src/a/b/mod.rs"),
            ("*a*a*a*a*a*a*a*a*a*a*a*a*b", many.as_str()),
            ("**a**a**a**a**a**a**a**a**b", many.as_str()),
            ("?.md", "üb.md"),
        ] {
            assert!(!globbed(glob, name), "{glob} {name}");
        }
    }
    #[test]
    fn a_folder_always_allowed_does_not_let_a_copy_or_move_write_elsewhere() {
        let mut grant = crate::grants::Grant::own("a".into(), "A");
        grant.always.insert("/a".into(), vec![Category::Files]);
        for (op, from, to, allowed, about) in [
            (FilesOp::Read, "/a/x.txt", None, true, "/a"),
            (FilesOp::Copy, "/a/x.txt", Some("/a/y.txt"), true, "/a"),
            (FilesOp::Copy, "/a/x.txt", Some("/b/x.txt"), false, "/b"),
            (FilesOp::Move, "/a/x.txt", Some("/c/autostart/x.desktop"), false, "/c/autostart"),
            (FilesOp::Copy, "/b/x.txt", Some("/a/x.txt"), false, "/b"),
            (FilesOp::Copy, "/c/x.txt", Some("/b/x.txt"), false, "/c"),
        ] {
            let (from, to) = (Path::new(from), to.map(Path::new));
            assert_eq!(always_allowed(&grant, op, from, to), allowed, "{from:?} {to:?}");
            assert_eq!(asked_about(&grant, op, from, to), Path::new(about));
        }
    }
    fn temp() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().to_path_buf();
        (dir, root)
    }
    fn files(op: FilesOp, path: &Path) -> Files {
        Files { op, path: path.display().to_string(), ..Files::default() }
    }
    fn done(
        asked: &Files,
        path: &Path,
        to: Option<&Path>,
        fenced: &[PathBuf],
    ) -> Result<FilesDone, String> {
        super::done(asked, path, to, fenced).map(|(out, _)| out)
    }
    #[test]
    fn what_the_window_shows_is_the_very_bytes_the_call_read() {
        let (_dir, root) = temp();
        let whole = |name: &str, bytes: &[u8], base64| {
            let path = root.join(name);
            orden_base::paths::write_atomically(&path, bytes).expect("a file");
            let asked = Files { base64, ..files(FilesOp::Read, &path) };
            super::done(&asked, &path, None, &[]).expect("read").1
        };
        let picture = [b"\x89PNG\xff".as_slice(), &vec![7; MOST_READ]].concat();
        assert_eq!(whole("heron.png", &picture, false), Some(picture.clone()));
        assert_eq!(whole("heron.png", &picture, true), None);
        assert_eq!(whole("plan.txt", b"words", false), None);
        assert_eq!(whole("bill.pdf", b"%PDF-1.4 words", false), Some(b"%PDF-1.4 words".to_vec()));
        let big = vec![0xff; usize::try_from(MOST_PICTURE).expect("a length") + 1];
        assert_eq!(whole("big.zip", &big, false), None);
        assert_eq!(whole("big.png", &big, true), None);
        let refused = |name: &str, bytes: &[u8]| {
            let path = root.join(name);
            orden_base::paths::write_atomically(&path, bytes).expect("a file");
            super::done(&files(FilesOp::Read, &path), &path, None, &[]).expect_err("too large")
        };
        for name in ["big.png", "big.HEIC", "big.pdf"] {
            let why = refused(name, &big);
            assert!(why.contains("25 MB") && why.contains("at most 24 MB"), "{name}: {why}");
        }
        assert!(refused("bill", &[PDF, big.as_slice()].concat()).contains("at most 24 MB"));
        let vast =
            vec![0xff; usize::try_from(orden_notes::notes::MOST_NOTE_BYTES).expect("a length") + 1];
        assert!(refused("vast.png", &vast).contains("65 MB"));
        let mut id = 0;
        let body = lending(b"heron", |one| {
            id = one;
            serde_json::json!(lent(one))
        });
        assert_eq!(body["result"]["body"], STANDARD.encode(b"heron"));
        assert_eq!(lent(id).status(), "error");
    }
    #[test]
    fn a_picture_read_is_the_picture_a_pdf_its_words_and_any_other_file_its_bytes() {
        let read = FilesDone {
            path: "/home/ada/Downloads/heron.png".into(),
            content: Some("iVBOR".into()),
            base64: true,
            truncated: true,
            rev: Some("part-r1".into()),
            ..FilesDone::default()
        };
        assert_eq!(seen(read.clone(), Ok(Value::Null)), Ok(read.clone()));
        let drawn = serde_json::json!({ "mime": "image/webp", "data": "UklGR" });
        let shown = |said: Value| serde_json::json!(seen(read.clone(), Ok(said)).expect("shown"));
        assert_eq!(
            shown(serde_json::json!({ "picture": drawn })),
            serde_json::json!({ "path": read.path, "rev": "r1", "picture": drawn })
        );
        assert_eq!(
            shown(serde_json::json!({ "text": "Page 1", "truncated": true })),
            serde_json::json!({ "path": read.path, "rev": "part-r1", "content": "Page 1", "truncated": true })
        );
        assert!(seen(read, Err("no window".into())).is_err_and(|why| why.contains("base64")));
    }
    #[test]
    fn a_file_is_written_read_moved_copied_and_deleted() {
        let (_dir, root) = temp();
        let with = |op, path: &Path, to: Option<&Path>| done(&files(op, path), path, to, &[]);
        let put = |op, path: &Path, words: &str, base64| {
            let asked = Files { content: Some(words.into()), base64, ..files(op, path) };
            done(&asked, path, None, &[]).expect("written");
        };
        let file = root.join("deep/down/plan.txt");
        put(FilesOp::Write, &file, "first", false);
        put(FilesOp::Append, &file, " and more", false);
        let read = with(FilesOp::Read, &file, None).expect("read");
        assert_eq!((read.content.as_deref(), read.base64), (Some("first and more"), false));
        let bytes = root.join("bytes.bin");
        put(FilesOp::Write, &bytes, "/wD+", true);
        assert_eq!(fs::read(&bytes).expect("there"), [0xff, 0x00, 0xfe]);
        let read = with(FilesOp::Read, &bytes, None).expect("read");
        assert_eq!((read.content.as_deref(), read.base64), (Some("/wD+"), true));
        let (elsewhere, copy) = (root.join("elsewhere"), root.join("copy"));
        let (moved_to, over) = (elsewhere.join("plan.txt"), copy.join("plan.txt"));
        with(FilesOp::Move, &file, Some(&moved_to)).expect("moved");
        assert!(!file.exists() && moved_to.exists());
        with(FilesOp::Copy, &elsewhere, Some(&copy)).expect("copied");
        assert!(over.exists());
        assert!(with(FilesOp::Copy, &moved_to, Some(&over)).is_err());
        with(FilesOp::Delete, &copy, None).expect("deleted");
        assert!(!copy.exists());
        let inside = elsewhere.join("deeper");
        for op in [FilesOp::Copy, FilesOp::Move] {
            let refused = with(op, &elsewhere, Some(&inside));
            assert!(refused.is_err_and(|why| why.contains("inside itself")));
            assert!(!inside.exists() && moved_to.exists());
        }
    }
    #[test]
    fn a_file_that_is_there_is_replaced_or_deleted_only_by_one_who_read_what_it_holds() {
        let (_dir, root) = temp();
        let path = root.join("plan.txt");
        let run = |op, words: &str, if_rev: Option<String>| {
            done(
                &Files { content: Some(words.into()), if_rev, ..files(op, &path) },
                &path,
                None,
                &[],
            )
        };
        let holds = |words: &str| assert_eq!(fs::read_to_string(&path).expect("there"), words);
        run(FilesOp::Write, "first", None).expect("a new file");
        let read = || run(FilesOp::Read, "", None).expect("read").rev;
        let old = read();
        orden_base::paths::put(&path, "first and theirs").expect("theirs");
        for op in [FilesOp::Write, FilesOp::Delete] {
            for rev in [None, old.clone()] {
                let why = run(op, "mine", rev).expect_err("not read");
                assert!(!why.contains(&read().expect("a rev")), "{why}");
                holds("first and theirs");
            }
        }
        run(FilesOp::Append, " and mine", None).expect("added");
        holds("first and theirs and mine");
        run(FilesOp::Write, "mine", read()).expect("over what was read");
        holds("mine");
        orden_base::paths::put(&path, "a".repeat(MOST_READ + 1)).expect("large");
        let part = run(FilesOp::Read, "", None).expect("read");
        assert_eq!(
            (part.truncated, part.content.map(|words| words.len())),
            (true, Some(MOST_READ))
        );
        let why = run(FilesOp::Write, "mine", part.rev.clone()).expect_err("read in part");
        assert!(why.contains("only deletes it"), "{why}");
        holds(&"a".repeat(MOST_READ + 1));
        run(FilesOp::Delete, "", part.rev).expect("deleted");
        assert!(!path.exists());
        for one in ["\u{e4}", "\u{4f60}", "\u{1f426}"] {
            orden_base::paths::put(&path, format!("a{}", one.repeat(MOST_READ / 2)))
                .expect("large");
            let part = run(FilesOp::Read, "", None).expect("read");
            assert!(
                part.truncated && !part.base64 && part.content.is_some_and(|it| it.ends_with(one))
            );
        }
        orden_base::paths::put(&path, b"\xff\xfeh\0i\0").expect("wide");
        let wide = run(FilesOp::Read, "", None).expect("read");
        assert_eq!(wide.content.as_deref(), Some("\u{feff}hi"));
        run(FilesOp::Write, "\u{feff}ho", wide.rev).expect("over it");
        run(FilesOp::Append, "!", None).expect("added");
        assert_eq!(fs::read(&path).expect("there"), b"\xff\xfeh\0o\0!\0");
        run(FilesOp::Delete, "", read()).expect("deleted");
        assert!(!path.exists());
        orden_base::paths::put(&path, "kept").expect("kept");
        let mut only_read = fs::metadata(&path).expect("there").permissions();
        only_read.set_readonly(true);
        fs::set_permissions(&path, only_read).expect("read-only");
        assert!(
            run(FilesOp::Append, " no", None).is_err()
                && run(FilesOp::Write, "no", read()).is_err()
        );
        holds("kept");
    }
    #[test]
    fn a_search_finds_by_name_and_by_words_and_a_watch_what_changed() {
        let (_dir, root) = temp();
        fs::create_dir_all(root.join("a/.git")).expect("folders");
        orden_base::paths::put(root.join("a/one.md"), "the Plan is here").expect("one");
        orden_base::paths::put(root.join("a/two.txt"), "nothing").expect("two");
        orden_base::paths::put(root.join("a/.git/three.md"), "plan").expect("three");
        let run = |asked: &Files| done(asked, &root, None, &[]).expect("walked");
        let search = || files(FilesOp::Search, &root);
        for asked in [
            Files { glob: Some("*.md".into()), ..search() },
            Files { text: Some("plan".into()), ..search() },
        ] {
            let found = run(&asked).entries;
            assert_eq!(found.len(), 1, "{found:?}");
            assert!(found[0].path.ends_with("one.md"));
        }
        let watched = run(&files(FilesOp::Changes, &root));
        assert_eq!(watched.entries.len(), 2);
        let after = Files { since: watched.now, ..files(FilesOp::Changes, &root) };
        assert!(run(&after).entries.is_empty());
    }
    #[test]
    fn a_list_and_a_stat_say_what_is_there() {
        let (_dir, root) = temp();
        fs::create_dir_all(root.join("folder")).expect("folder");
        orden_base::paths::put(root.join("file"), "12345").expect("file");
        let listed = done(&files(FilesOp::List, &root), &root, None, &[]).expect("listed");
        let kinds: Vec<(FileKind, u64)> =
            listed.entries.iter().map(|one| (one.kind, one.size)).collect();
        assert_eq!(kinds, [(FileKind::File, 5), (FileKind::Folder, 0)]);
        assert!(done(&files(FilesOp::Read, &root), &root, None, &[]).is_err());
    }
    #[test]
    fn a_fence_is_never_reached_and_a_walk_goes_round_it() {
        let (_dir, root, fence, mine) = beside_a_fence();
        orden_base::paths::put(root.join("mine.txt"), "my plan").expect("mine");
        let fenced = [root.join("spaces"), fence.clone()];
        let inside = fence.join("agents.json");
        assert!(unfenced(&fenced, FilesOp::Read, &inside, None).is_err());
        assert!(unfenced(&fenced, FilesOp::Delete, &root, None).is_err());
        assert!(unfenced(&fenced, FilesOp::Copy, &root.join("mine.txt"), Some(&inside)).is_err());
        assert!(unfenced(&fenced, FilesOp::List, &root, None).is_ok());
        for (path, out) in [(&fence, false), (&inside, false), (&root, true), (&mine, true)] {
            assert_eq!(outside(&fenced[1..], path).is_ok(), out, "{}", path.display());
        }
        let search = Files { text: Some("plan".into()), ..files(FilesOp::Search, &root) };
        let found = done(&search, &root, None, &fenced).expect("searched");
        assert_eq!(found.entries.len(), 1);
        assert!(found.entries[0].path.ends_with("mine.txt"));
    }
    fn beside_a_fence() -> (tempfile::TempDir, PathBuf, PathBuf, PathBuf) {
        let (dir, root) = temp();
        let (fence, mine) = (root.join("Orden"), root.join("mine"));
        fs::create_dir_all(&fence).expect("fence");
        fs::create_dir_all(&mine).expect("mine");
        orden_base::paths::put(fence.join("agents.json"), "secret plan").expect("grants");
        (dir, root, fence, mine)
    }
    #[test]
    fn a_name_shaped_like_a_short_alias_never_passes_the_fence() {
        let (_dir, root) = temp();
        let spaces = root.join("Documents").join("Orden");
        let own = root.join("orden");
        fs::create_dir_all(spaces.join("Work")).expect("a space");
        fs::create_dir_all(&own).expect("orden's own folder");
        let fenced = [spaces.clone(), own.clone()];
        let mine = root.join("Documents").join("mine.md");
        let grants = own.join("AGENTS~1.JSO");
        for alias in
            [spaces.join("Work").join("A~1.md"), spaces.join("NEW~1").join("a.md"), grants.clone()]
        {
            let said = alias.display().to_string();
            assert!(unfenced(&fenced, FilesOp::Write, &alias, None).is_err(), "{said}");
            assert!(unfenced(&fenced, FilesOp::Copy, &mine, Some(&alias)).is_err(), "{said}");
            assert!(fenced_off(&rooted(&fenced), &alias), "{said}");
        }
        assert!(outside(&[own], &grants).is_err());
        assert!(unfenced(&fenced, FilesOp::Write, &mine, None).is_ok());
    }
    #[cfg(windows)]
    #[test]
    fn a_share_of_this_computer_never_passes_the_fence() {
        let (_dir, root) = temp();
        let spaces = orden_base::paths::real(&root.join("Orden"));
        let own = orden_base::paths::real(&root.join("orden"));
        fs::create_dir_all(spaces.join("Work")).expect("a space");
        fs::create_dir_all(&own).expect("orden's own folder");
        orden_base::paths::put(spaces.join("Work").join("plan.md"), "plan").expect("a note");
        orden_base::paths::put(own.join("grants.json"), "{}").expect("the grants");
        let fenced = [spaces.clone(), own.clone()];
        let shared = |path: &Path, host: &str| {
            let said = orden_base::real::plain(path).display().to_string();
            let (drive, rest) = said.split_once(r":\").expect("a drive");
            PathBuf::from(format!(r"\\{host}\{drive}$\{rest}"))
        };
        for host in ["localhost", "127.0.0.1"] {
            for path in [
                shared(&spaces.join("Work").join("plan.md"), host),
                shared(&spaces.join("Work").join("new.md"), host),
                shared(&own.join("grants.json"), host),
            ] {
                let said = path.display().to_string();
                assert!(unfenced(&fenced, FilesOp::Write, &path, None).is_err(), "{said}");
                assert!(fenced_off(&rooted(&fenced), &path), "{said}");
                assert!(outside(std::slice::from_ref(&own), &path).is_err(), "{said}");
            }
        }
        let far = Path::new(r"\\nas.invalid\share\Orden");
        assert!(fenced_off(&rooted(&fenced), far));
        assert!(unfenced(&fenced, FilesOp::Read, far, None).is_err());
    }
    #[test]
    fn a_copy_or_move_never_goes_into_a_short_alias_below_itself() {
        let (_dir, root) = temp();
        let from = root.join("from");
        fs::create_dir_all(&from).expect("a folder");
        orden_base::paths::put(from.join("a.txt"), "a").expect("a file");
        let alias = from.join("SUB~1");
        for (op, to) in [(FilesOp::Copy, alias.clone()), (FilesOp::Move, alias.join("deeper"))] {
            let why = done(&files(op, &from), &from, Some(&to), &[]).expect_err("into itself");
            assert!(why.contains("inside itself") || why.ends_with("is not a file name"), "{why}");
        }
        assert_eq!(fs::read_dir(&from).expect("the folder").count(), 1);
    }
    #[test]
    fn a_change_into_a_space_is_refused_or_takes_the_space_s_lock() {
        let (_dir, root) = temp();
        let spaces = root.join("Orden");
        let work = spaces.join("Work");
        fs::create_dir_all(&work).expect("a space");
        let fenced = [spaces.clone()];
        let unlocked = trees_in(Some(&spaces), &[] as &[&Path]);
        for path in [work.join("A~1.md"), work.join("SUB~1").join("a.md"), spaces.join("NEW~1")] {
            let locked = trees_in(Some(&spaces), &[&path]).inside_spaces() != unlocked;
            let stopped = unfenced(&fenced, FilesOp::Write, &path, None).is_err();
            assert!(locked || stopped, "{}", path.display());
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_link_never_carries_a_call_behind_a_fence() {
        use std::os::unix::fs::symlink;
        let (_dir, root, fence, mine) = beside_a_fence();
        symlink(&fence, mine.join("door")).expect("link");
        symlink(fence.join("agents.json"), mine.join("grants")).expect("link");
        symlink(&root, root.join("alias")).expect("alias");
        let fenced = [root.join("spaces"), fence.clone()];
        for (op, path) in [
            (FilesOp::Read, "door/agents.json"),
            (FilesOp::Write, "door/new.json"),
            (FilesOp::Read, "door"),
            (FilesOp::Read, "grants"),
        ] {
            assert!(unfenced(&fenced, op, &mine.join(path), None).is_err(), "{path}");
            assert!(outside(&fenced[1..], &mine.join(path)).is_err(), "{path}");
        }
        assert!(unfenced(&fenced, FilesOp::List, &mine, None).is_ok());
        let words = Some("plan".into());
        let search = Files { text: words, ..files(FilesOp::Search, &root.join("alias")) };
        let found = done(&search, &root.join("alias"), None, &fenced).expect("searched");
        assert!(found.entries.is_empty(), "{:?}", found.entries);
        let copy = root.join("copy");
        copied(&mine, &copy).expect("copied");
        assert_eq!(fs::read_link(copy.join("door")).expect("a link"), fence);
    }
    #[cfg(unix)]
    #[test]
    fn a_path_an_agent_answers_a_dialog_with_reaches_no_further_than_a_pick() {
        let (_dir, root) = temp();
        let config = root.join("config");
        let fence = config.join("Orden");
        fs::create_dir_all(&fence).expect("fence");
        let desk = root.join("Desktop");
        fs::create_dir_all(&desk).expect("desk");
        std::os::unix::fs::symlink(&config, root.join("alias")).expect("alias");
        let fenced = [fence.clone()];
        assert_eq!(reach_of(&fenced, &desk.join("Plan.pdf")), desk);
        assert_eq!(reach_of(&fenced, &desk), desk);
        let beside = config.join("Plan.pdf");
        assert_eq!(reach_of(&fenced, &beside), beside);
        let through = root.join("alias").join("Plan.pdf");
        assert_eq!(reach_of(&fenced, &through), through);
        assert_eq!(reach_of(&fenced, Path::new("/Plan.pdf")), Path::new("/Plan.pdf"));
    }
    #[cfg(unix)]
    #[test]
    fn a_link_is_itself_where_an_entry_is_moved_and_what_it_leads_to_where_it_is_read() {
        let (_dir, root) = temp();
        let root = orden_base::real::real_spelling(&root).expect("real");
        let (mine, link) = (root.join("mine.md"), root.join("link.md"));
        orden_base::paths::put(&mine, "mine").expect("mine");
        std::os::unix::fs::symlink(&mine, &link).expect("link");
        for op in [FilesOp::Stat, FilesOp::Move, FilesOp::Copy, FilesOp::Delete] {
            assert_eq!(settled(op, &link), link);
        }
        for op in [FilesOp::Read, FilesOp::Write, FilesOp::Append, FilesOp::Search] {
            assert_eq!(settled(op, &link), mine);
        }
    }
}
