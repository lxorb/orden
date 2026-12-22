use std::fs;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use tauri::{AppHandle, Manager as _};

use crate::approvals::{self, Asking};
use crate::grants::{Grant, Mode, Scope};
use crate::verbs::{Answer, Category, Code, FileEntry, FileKind, Files, FilesDone, FilesOp};
use crate::Caller;
use orden_base::paths::{
    at_most, own_folders, placed, real, real_entry, unnamed, Place, Rooted, MOST_PICTURE,
};
use orden_base::trees::trees_of;

const MOST_READ: usize = 1_000_000;
const MOST_LISTED: usize = 500;
const MOST_WALKED: usize = 20_000;
const MOST_SEARCHED: u64 = 2_000_000;
const SKIPPED: [&str; 2] = [".git", "node_modules"];
pub fn answer(app: &AppHandle, caller: &Caller, asked: &Files) -> Answer {
    let (path, to) = match allowed(app, caller, asked) {
        Ok(found) => found,
        Err(refused) => return refused,
    };
    let fenced = match caller {
        Caller::Reader => Vec::new(),
        Caller::Agent(_) => fences(app),
    };
    let trees = trees_of(app, &touched(asked.op, &path, to.as_deref())).inside_spaces();
    let taken = tauri::async_runtime::block_on(trees.taken());
    match taken.and_then(|_held| done(asked, &path, to.as_deref(), &fenced)) {
        Ok(result) => Answer::Ok {
            untrusted: reads(asked.op).then(|| path.display().to_string()),
            result: serde_json::to_value(result).unwrap_or_default(),
            dialog: None,
        },
        Err(why) => Answer::error(Code::Failed, why),
    }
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
    let asked = Files {
        op,
        path: asked.to_owned(),
        to: None,
        content: None,
        base64: false,
        glob: None,
        text: None,
        since: None,
    };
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
    let wrong = |why| Answer::error(Code::BadArguments, why);
    let path = found(&asked.path).map_err(wrong)?;
    let to = asked.to.as_deref().map(found).transpose().map_err(wrong)?;
    if let Caller::Agent(grant) = caller {
        if let Some(refused) = refused(&fences(app), asked.op, &path, to.as_deref()) {
            return Err(refused);
        }
        if let Some(question) = question(app, grant, asked, &path, to.as_deref()) {
            return Err(question);
        }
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
    let path = match reachable(app, caller, asked, FilesOp::Read) {
        Ok(path) => path,
        Err(refused) => return refused,
    };
    match at_most(&path, MOST_PICTURE) {
        Ok(Some(bytes)) => {
            let body = base64::engine::general_purpose::STANDARD.encode(bytes);
            Answer::ok(serde_json::json!({ "body": body, "base64": true }))
        }
        Ok(None) => Answer::error(Code::Failed, format!("{asked} is larger than 24 MB")),
        Err(why) => Answer::error(Code::Failed, why),
    }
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
                && refused(fenced, FilesOp::Copy, folder, None).is_none() =>
        {
            folder.to_path_buf()
        }
        _ => path.to_path_buf(),
    }
}
pub fn fenced_out(app: &AppHandle, path: &Path) -> Option<Answer> {
    behind_but_spaces(orden_base::paths::spaces_dir(app).ok().as_deref(), &own_folders(app), path)
}
pub fn behind_but_spaces(spaces: Option<&Path>, own: &[PathBuf], path: &Path) -> Option<Answer> {
    if spaces.is_some_and(|spaces| placed(spaces, path) == Place::In) {
        return None;
    }
    behind(own, path)
}
pub fn behind(fenced: &[PathBuf], path: &Path) -> Option<Answer> {
    match met(&rooted(fenced), path, false) {
        Err(unread) => Some(unread),
        Ok(hit) => hit.map(|_| {
            Answer::error(
                Code::NotGranted,
                format!(
                    "{} is in Orden's own folder, with the agents' grants and the sites' cookies: no agent reaches it",
                    path.display()
                ),
            )
        }),
    }
}
fn rooted(fenced: &[PathBuf]) -> Vec<Rooted> {
    fenced.iter().map(PathBuf::as_path).map(Rooted::of).collect()
}
fn met(walls: &[Rooted], path: &Path, whole: bool) -> Result<Option<usize>, Answer> {
    let asked = here(path).map_err(|why| Answer::error(Code::BadArguments, why))?;
    Ok(walls.iter().position(|wall| {
        asked.within(wall) != Place::Out || (whole && wall.within(&asked) != Place::Out)
    }))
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
fn refused(fenced: &[PathBuf], op: FilesOp, path: &Path, to: Option<&Path>) -> Option<Answer> {
    let whole = matches!(op, FilesOp::Move | FilesOp::Copy | FilesOp::Delete);
    let walls = rooted(fenced);
    for one in std::iter::once(path).chain(to) {
        let hit = match met(&walls, one, whole) {
            Err(unread) => return Some(unread),
            Ok(None) => continue,
            Ok(Some(hit)) => hit,
        };
        let why = if hit == 0 {
            "that is in your spaces: use read_note, write_note, move_file, trash_file or create_folder, which keep links, undo and sync right"
        } else {
            "that holds Orden's own folder, with the agents' grants and the sites' cookies: no agent reaches it"
        };
        return Some(Answer::error(Code::NotGranted, why));
    }
    None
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
) -> Option<Answer> {
    let category = if asked.op == FilesOp::Delete {
        Category::Deleting
    } else if changes(asked.op) && grant.mode == Mode::Confirm && grant.asks(Category::Writing) {
        Category::Writing
    } else {
        Category::Files
    };
    if !grant.asks(category) {
        return None;
    }
    if category == Category::Files && always_allowed(grant, asked.op, path, to) {
        return None;
    }
    let folder = asked_about(grant, asked.op, path, to);
    let key = approvals::key(
        "files",
        None,
        Some(&format!(
            "{}:{}:{}",
            op_word(asked.op),
            path.display(),
            to.map_or_else(String::new, |one| one.display().to_string())
        )),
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
fn op_word(op: FilesOp) -> &'static str {
    match op {
        FilesOp::Read => "read",
        FilesOp::Write => "write",
        FilesOp::Append => "append",
        FilesOp::List => "list",
        FilesOp::Stat => "stat",
        FilesOp::Mkdir => "mkdir",
        FilesOp::Move => "move",
        FilesOp::Copy => "copy",
        FilesOp::Delete => "delete",
        FilesOp::Search => "search",
        FilesOp::Changes => "changes",
    }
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
fn millis(at: SystemTime) -> u64 {
    at.duration_since(UNIX_EPOCH)
        .map_or(0, |since| u64::try_from(since.as_millis()).unwrap_or(u64::MAX))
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
        modified: meta.modified().map_or(0, millis),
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
) -> Result<FilesDone, String> {
    let mut out = FilesDone { path: path.display().to_string(), ..FilesDone::default() };
    match asked.op {
        FilesOp::Read => read(path, asked.base64, &mut out)?,
        FilesOp::Write => {
            let bytes = content(asked)?;
            if let Some(folder) = path.parent() {
                fs::create_dir_all(folder).map_err(|why| why.to_string())?;
            }
            orden_base::paths::write_atomically(path, &bytes)?;
        }
        FilesOp::Append => {
            let bytes = content(asked)?;
            let mut file = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)
                .map_err(|why| why.to_string())?;
            file.write_all(&bytes).map_err(|why| why.to_string())?;
        }
        FilesOp::List => list(path, &mut out)?,
        FilesOp::Stat => out.entries.push(entry(path)?),
        FilesOp::Mkdir => fs::create_dir_all(path).map_err(|why| why.to_string())?,
        FilesOp::Move => moved(path, outside_of(path, needed(to)?)?)?,
        FilesOp::Copy => copied(path, outside_of(path, needed(to)?)?)?,
        FilesOp::Delete => deleted(path)?,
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
            out.now = Some(millis(SystemTime::now()));
            walk(path, fenced, &mut out, |_, file| file.modified > since)?;
        }
    }
    Ok(out)
}
fn needed(to: Option<&Path>) -> Result<&Path, String> {
    to.ok_or_else(|| "say where it goes, as to".to_owned())
}
fn outside_of<'a>(from: &Path, to: &'a Path) -> Result<&'a Path, String> {
    orden_base::carry::into_itself(from, to).map(|()| to)
}
fn content(asked: &Files) -> Result<Vec<u8>, String> {
    let words =
        asked.content.as_deref().ok_or_else(|| "say what goes in it, as content".to_owned())?;
    if asked.base64 {
        base64::engine::general_purpose::STANDARD
            .decode(words)
            .map_err(|why| format!("content is not base64: {why}"))
    } else {
        Ok(words.as_bytes().to_vec())
    }
}
fn read(path: &Path, base64: bool, out: &mut FilesDone) -> Result<(), String> {
    if path.is_dir() {
        return Err(format!("{} is a folder: list it", path.display()));
    }
    let mut bytes = fs::read(path).map_err(|why| format!("{}: {why}", path.display()))?;
    if bytes.len() > MOST_READ {
        bytes.truncate(MOST_READ);
        out.truncated = true;
    }
    let text = if base64 { None } else { String::from_utf8(bytes.clone()).ok() };
    if let Some(text) = text {
        out.content = Some(text);
    } else {
        out.content = Some(base64::engine::general_purpose::STANDARD.encode(&bytes));
        out.base64 = true;
    }
    Ok(())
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
fn deleted(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(|why| format!("{}: {why}", path.display()))?;
    let gone = if meta.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) };
    gone.map_err(|why| why.to_string())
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
            let relative = path
                .strip_prefix(root)
                .map_or_else(|_| String::new(), |one| one.to_string_lossy().replace('\\', "/"));
            if keep(&relative, &found) {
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
    fs::read_to_string(&file.path)
        .is_ok_and(|words| words.to_lowercase().contains(&text.to_lowercase()))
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
    path.strip_prefix(root).map_or(true, |rest| {
        rest.components().any(|step| step.as_os_str().to_string_lossy().starts_with('.'))
    })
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
        assert!(on_this_computer(r"\\?\C:\Users\me\a.md").is_ok());
        assert!(on_this_computer(r"\\?\C:").is_ok());
        assert!(on_this_computer("/home/me/a.md").is_ok());
        assert!(on_this_computer(r"C:\Users\me\a.md").is_ok());
        assert!(on_this_computer("~/a.md").is_ok());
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
        assert!(globbed("*.rs", "main.rs"));
        assert!(!globbed("*.rs", "main.ts"));
        assert!(globbed("note?.md", "note1.md"));
        assert!(!globbed("*.md", "a/b.md"));
        assert!(globbed("**/*.md", "a/b/c.md"));
        assert!(globbed("**/*.md", "c.md"));
        assert!(globbed("src/**/mod.rs", "src/agents/mod.rs"));
        assert!(!globbed("src/*/mod.rs", "src/a/b/mod.rs"));
        assert!(globbed("README*", "readme.md"));
        let many = "a".repeat(200);
        assert!(!globbed("*a*a*a*a*a*a*a*a*a*a*a*a*b", &many));
        assert!(!globbed("**a**a**a**a**a**a**a**a**b", &many));
        assert!(globbed("?.md", "ü.md"));
        assert!(globbed("note-?.md", "note-日.md"));
        assert!(!globbed("?.md", "üb.md"));
        assert!(globbed("Ärger*", "ärger.txt"));
        assert!(globbed("*.MD", "Übersicht.md"));
    }
    #[test]
    fn a_folder_always_allowed_does_not_let_a_copy_or_move_write_elsewhere() {
        let mut grant = crate::grants::Grant::own("a".into(), "A");
        grant.always.insert("/a".into(), vec![Category::Files]);
        let from = Path::new("/a/x.txt");
        assert!(always_allowed(&grant, FilesOp::Read, from, None));
        assert!(always_allowed(&grant, FilesOp::Copy, from, Some(Path::new("/a/y.txt"))));
        assert!(!always_allowed(&grant, FilesOp::Copy, from, Some(Path::new("/b/x.txt"))));
        assert!(!always_allowed(
            &grant,
            FilesOp::Move,
            from,
            Some(Path::new("/home/me/.config/autostart/x.desktop"))
        ));
        assert!(!always_allowed(
            &grant,
            FilesOp::Copy,
            Path::new("/b/x.txt"),
            Some(Path::new("/a/x.txt"))
        ));
        assert_eq!(
            asked_about(&grant, FilesOp::Copy, from, Some(Path::new("/b/x.txt"))),
            Path::new("/b")
        );
        assert_eq!(
            asked_about(&grant, FilesOp::Copy, Path::new("/c/x.txt"), Some(Path::new("/b/x.txt"))),
            Path::new("/c")
        );
    }
    fn temp() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("a folder");
        let root = dir.path().to_path_buf();
        (dir, root)
    }
    fn files(op: FilesOp, path: &Path) -> Files {
        Files {
            op,
            path: path.display().to_string(),
            to: None,
            content: None,
            base64: false,
            glob: None,
            text: None,
            since: None,
        }
    }
    #[test]
    fn a_file_is_written_read_moved_copied_and_deleted() {
        let (_dir, root) = temp();
        let file = root.join("deep/down/plan.txt");
        let mut write = files(FilesOp::Write, &file);
        write.content = Some("first".into());
        done(&write, &file, None, &[]).expect("written");
        let mut append = files(FilesOp::Append, &file);
        append.content = Some(" and more".into());
        done(&append, &file, None, &[]).expect("added");
        let read = done(&files(FilesOp::Read, &file), &file, None, &[]).expect("read");
        assert_eq!(read.content.as_deref(), Some("first and more"));
        assert!(!read.base64);
        let moved_to = root.join("elsewhere/plan.txt");
        done(&files(FilesOp::Move, &file), &file, Some(&moved_to), &[]).expect("moved");
        assert!(!file.exists() && moved_to.exists());
        let copy = root.join("copy");
        let elsewhere = root.join("elsewhere");
        done(&files(FilesOp::Copy, &elsewhere), &elsewhere, Some(&copy), &[]).expect("copied");
        assert!(copy.join("plan.txt").exists());
        let over = copy.join("plan.txt");
        assert!(done(&files(FilesOp::Copy, &moved_to), &moved_to, Some(&over), &[]).is_err());
        done(&files(FilesOp::Delete, &copy), &copy, None, &[]).expect("deleted");
        assert!(!copy.exists());
        let elsewhere = root.join("elsewhere");
        let inside = elsewhere.join("deeper");
        for op in [FilesOp::Copy, FilesOp::Move] {
            let refused = done(&files(op, &elsewhere), &elsewhere, Some(&inside), &[]);
            assert!(refused.is_err_and(|why| why.contains("inside itself")));
            assert!(!inside.exists() && moved_to.exists());
        }
    }
    #[test]
    fn what_is_not_text_comes_back_as_base64() {
        let (_dir, root) = temp();
        let file = root.join("bytes.bin");
        let mut write = files(FilesOp::Write, &file);
        write.content = Some("/wD+".into());
        write.base64 = true;
        done(&write, &file, None, &[]).expect("written");
        assert_eq!(fs::read(&file).expect("there"), [0xff, 0x00, 0xfe]);
        let read = done(&files(FilesOp::Read, &file), &file, None, &[]).expect("read");
        assert!(read.base64);
        assert_eq!(read.content.as_deref(), Some("/wD+"));
    }
    #[test]
    fn a_search_finds_by_name_and_by_words_and_a_watch_what_changed() {
        let (_dir, root) = temp();
        fs::create_dir_all(root.join("a/.git")).expect("folders");
        fs::write(root.join("a/one.md"), "the Plan is here").expect("one");
        fs::write(root.join("a/two.txt"), "nothing").expect("two");
        fs::write(root.join("a/.git/three.md"), "plan").expect("three");
        let mut by_name = files(FilesOp::Search, &root);
        by_name.glob = Some("*.md".into());
        let found = done(&by_name, &root, None, &[]).expect("searched");
        assert_eq!(found.entries.len(), 1, "{found:?}");
        let mut by_words = files(FilesOp::Search, &root);
        by_words.text = Some("plan".into());
        let found = done(&by_words, &root, None, &[]).expect("searched");
        assert_eq!(found.entries.len(), 1);
        assert!(found.entries[0].path.ends_with("one.md"));
        let watched = done(&files(FilesOp::Changes, &root), &root, None, &[]).expect("watched");
        let since = watched.now;
        assert_eq!(watched.entries.len(), 2);
        let mut after = files(FilesOp::Changes, &root);
        after.since = since;
        assert!(done(&after, &root, None, &[]).expect("watched").entries.is_empty());
    }
    #[test]
    fn a_list_and_a_stat_say_what_is_there() {
        let (_dir, root) = temp();
        fs::create_dir_all(root.join("folder")).expect("folder");
        fs::write(root.join("file"), "12345").expect("file");
        let listed = done(&files(FilesOp::List, &root), &root, None, &[]).expect("listed");
        let kinds: Vec<(FileKind, u64)> =
            listed.entries.iter().map(|one| (one.kind, one.size)).collect();
        assert_eq!(kinds, [(FileKind::File, 5), (FileKind::Folder, 0)]);
        assert!(done(&files(FilesOp::Read, &root), &root, None, &[]).is_err());
    }
    #[test]
    fn a_fence_is_never_reached_and_a_walk_goes_round_it() {
        let (_dir, root) = temp();
        let fence = root.join("Orden");
        fs::create_dir_all(&fence).expect("fence");
        fs::write(fence.join("agents.json"), "secret plan").expect("grants");
        fs::write(root.join("mine.txt"), "my plan").expect("mine");
        let fenced = [root.join("spaces"), fence.clone()];
        let inside = fence.join("agents.json");
        assert!(refused(&fenced, FilesOp::Read, &inside, None).is_some());
        assert!(refused(&fenced, FilesOp::Delete, &root, None).is_some());
        assert!(refused(&fenced, FilesOp::Copy, &root.join("mine.txt"), Some(&inside)).is_some());
        assert!(refused(&fenced, FilesOp::List, &root, None).is_none());
        let mut search = files(FilesOp::Search, &root);
        search.text = Some("plan".into());
        let found = done(&search, &root, None, &fenced).expect("searched");
        assert_eq!(found.entries.len(), 1);
        assert!(found.entries[0].path.ends_with("mine.txt"));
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
            assert!(refused(&fenced, FilesOp::Write, &alias, None).is_some(), "{said}");
            assert!(refused(&fenced, FilesOp::Copy, &mine, Some(&alias)).is_some(), "{said}");
            assert!(fenced_off(&rooted(&fenced), &alias), "{said}");
        }
        assert!(behind(&[own], &grants).is_some());
        assert!(refused(&fenced, FilesOp::Write, &mine, None).is_none());
    }
    #[cfg(windows)]
    #[test]
    fn a_share_of_this_computer_never_passes_the_fence() {
        let (_dir, root) = temp();
        let spaces = orden_base::paths::real(&root.join("Orden"));
        let own = orden_base::paths::real(&root.join("orden"));
        fs::create_dir_all(spaces.join("Work")).expect("a space");
        fs::create_dir_all(&own).expect("orden's own folder");
        fs::write(spaces.join("Work").join("plan.md"), "plan").expect("a note");
        fs::write(own.join("grants.json"), "{}").expect("the grants");
        let fenced = [spaces.clone(), own.clone()];
        let shared = |path: &Path, host: &str| {
            let said = orden_base::real::plain(path).display().to_string();
            PathBuf::from(format!(r"\\{host}\{}$\{}", &said[..1], &said[3..]))
        };
        for host in ["localhost", "127.0.0.1"] {
            for path in [
                shared(&spaces.join("Work").join("plan.md"), host),
                shared(&spaces.join("Work").join("new.md"), host),
                shared(&own.join("grants.json"), host),
            ] {
                let said = path.display().to_string();
                assert!(refused(&fenced, FilesOp::Write, &path, None).is_some(), "{said}");
                assert!(fenced_off(&rooted(&fenced), &path), "{said}");
                assert!(behind(std::slice::from_ref(&own), &path).is_some(), "{said}");
            }
        }
        let far = Path::new(r"\\nas.invalid\share\Orden");
        assert!(fenced_off(&rooted(&fenced), far));
        assert!(refused(&fenced, FilesOp::Read, far, None).is_some());
    }
    #[test]
    fn a_copy_or_move_never_goes_into_a_short_alias_below_itself() {
        let (_dir, root) = temp();
        let from = root.join("from");
        fs::create_dir_all(&from).expect("a folder");
        fs::write(from.join("a.txt"), "a").expect("a file");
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
            let stopped = refused(&fenced, FilesOp::Write, &path, None).is_some();
            assert!(locked || stopped, "{}", path.display());
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_link_never_carries_a_call_behind_a_fence() {
        let (_dir, root) = temp();
        let fence = root.join("Orden");
        fs::create_dir_all(&fence).expect("fence");
        fs::write(fence.join("agents.json"), "secret plan").expect("grants");
        let mine = root.join("mine");
        fs::create_dir_all(&mine).expect("mine");
        std::os::unix::fs::symlink(&fence, mine.join("door")).expect("link");
        std::os::unix::fs::symlink(&root, root.join("alias")).expect("alias");
        let fenced = [root.join("spaces"), fence.clone()];
        let through = mine.join("door/agents.json");
        assert!(refused(&fenced, FilesOp::Read, &through, None).is_some());
        assert!(refused(&fenced, FilesOp::Write, &mine.join("door/new.json"), None).is_some());
        assert!(refused(&fenced, FilesOp::Read, &mine.join("door"), None).is_some());
        assert!(refused(&fenced, FilesOp::List, &mine, None).is_none());
        let mut search = files(FilesOp::Search, &root.join("alias"));
        search.text = Some("plan".into());
        let found = done(&search, &root.join("alias"), None, &fenced).expect("searched");
        assert!(found.entries.is_empty(), "{:?}", found.entries);
        let copy = root.join("copy");
        copied(&mine, &copy).expect("copied");
        assert!(fs::symlink_metadata(copy.join("door"))
            .expect("the link")
            .file_type()
            .is_symlink());
        assert_eq!(fs::read_link(copy.join("door")).expect("where"), fence);
    }
    #[cfg(unix)]
    #[test]
    fn a_path_handed_to_the_system_is_never_behind_orden_s_fence() {
        let (_dir, root) = temp();
        let fence = root.join("Orden");
        fs::create_dir_all(&fence).expect("fence");
        fs::write(fence.join("agents.json"), "secret plan").expect("grants");
        let mine = root.join("mine");
        fs::create_dir_all(&mine).expect("mine");
        std::os::unix::fs::symlink(&fence, mine.join("door")).expect("link");
        std::os::unix::fs::symlink(fence.join("agents.json"), mine.join("grants")).expect("link");
        let fenced = [fence.clone()];
        assert!(behind(&fenced, &fence).is_some());
        assert!(behind(&fenced, &fence.join("agents.json")).is_some());
        assert!(behind(&fenced, &mine.join("door")).is_some());
        assert!(behind(&fenced, &mine.join("door/agents.json")).is_some());
        assert!(behind(&fenced, &mine.join("grants")).is_some());
        assert!(behind(&fenced, &root).is_none());
        assert!(behind(&fenced, &mine).is_none());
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
        fs::write(&mine, "mine").expect("mine");
        std::os::unix::fs::symlink(&mine, &link).expect("link");
        for op in [FilesOp::Stat, FilesOp::Move, FilesOp::Copy, FilesOp::Delete] {
            assert_eq!(settled(op, &link), link);
        }
        for op in [FilesOp::Read, FilesOp::Write, FilesOp::Append, FilesOp::Search] {
            assert_eq!(settled(op, &link), mine);
        }
    }
    #[test]
    fn a_changed_call_and_a_reading_one_are_told_apart() {
        assert!(changes(FilesOp::Delete) && changes(FilesOp::Write));
        assert!(!changes(FilesOp::Read) && !changes(FilesOp::Search));
        assert!(reads(FilesOp::Read) && !reads(FilesOp::Write));
    }
}
