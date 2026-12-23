use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use std::borrow::Cow;
use std::fs;
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::str::from_utf8;
use std::time::{Duration, UNIX_EPOCH};
use tauri::ipc::{InvokeBody, Request};
use tauri::AppHandle;

#[cfg(any(target_os = "macos", test))]
pub mod icloud;

use orden_base::carry::{copy_whole, into_itself, move_whole, rename_new, respell};
use orden_base::clock;
use orden_base::paths::{
    at_most, at_most_stamped, below, cannot, chosen, claimed_as, copy_held, drop_held, in_spaces,
    is_pdf, made, made_new, move_held, move_paper, named_for_every_machine, openable, opened_file,
    opened_to_pour, paper_in_the_way, pour_into, same_entry, spaces_dir, write_in_place,
};
use orden_base::trees::trees_of;
use sha2::{Digest as _, Sha256};

use crate::aside::aside_of;

pub use crate::space_watch::identity::{held, Held};
pub type Identity = fn(&fs::File) -> Option<Held>;

pub const MOST_NOTE_BYTES: u64 = 64 * 1024 * 1024;
pub const TOO_LARGE: &str = "that note is too large";
#[tauri::command]
pub async fn read_note(app: AppHandle, path: String) -> Result<String, String> {
    orden_base::lane::off_the_runtime(move || note_words(&app, &path)).await
}
pub fn note_words(app: &AppHandle, path: &str) -> Result<String, String> {
    let target = openable(app, path)?;
    #[cfg(target_os = "macos")]
    icloud::fetched(app, &target)?;
    words_of(&target)
}
pub fn words_of(target: &Path) -> Result<String, String> {
    let bytes = at_most(target, MOST_NOTE_BYTES)?.ok_or(TOO_LARGE)?;
    String::from_utf8(bytes).map(unmarked).map_err(|error| cannot("read", target, &error))
}
const MARK: char = '\u{feff}';
fn unmarked(words: String) -> String {
    match words.strip_prefix(MARK) {
        Some(rest) => rest.to_owned(),
        None => words,
    }
}
pub fn words_stamped(target: &Path) -> Result<(String, fs::Metadata), String> {
    let (bytes, meta) = at_most_stamped(target, MOST_NOTE_BYTES)?.ok_or(TOO_LARGE)?;
    let words = String::from_utf8(bytes).map_err(|error| cannot("read", target, &error))?;
    Ok((unmarked(words), meta))
}
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Look {
    Text {
        text: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        token: Option<String>,
    },
    Unread {
        #[serde(skip_serializing_if = "Option::is_none")]
        token: Option<String>,
    },
    Gone,
}
#[tauri::command]
pub async fn look_note(app: AppHandle, path: String) -> Result<Look, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Look, String> {
        let target = openable(&app, &path)?;
        #[cfg(target_os = "macos")]
        if icloud::fetched(&app, &target).is_err() {
            return Ok(unopened(&target));
        }
        Ok(looked(&target))
    })
    .await
}
pub fn looked(target: &Path) -> Look {
    looked_as(target, held)
}
fn looked_as(target: &Path, identity: Identity) -> Look {
    let tokened = opened_file(target).and_then(|mut file| {
        let id = held_by(&file, identity);
        tokened(&mut file, &id)
    });
    let Ok((bytes, token)) = tokened else {
        return unopened(target);
    };
    let token = Some(token);
    match bytes.map(String::from_utf8) {
        Some(Ok(words)) => Look::Text { text: unmarked(words), token },
        _ => Look::Unread { token },
    }
}
fn unopened(target: &Path) -> Look {
    if there_or_unsure(target) {
        Look::Unread { token: None }
    } else {
        Look::Gone
    }
}
fn held_by(file: &fs::File, identity: Identity) -> Held {
    identity(file).unwrap_or_default()
}
type Tokened = (Option<Vec<u8>>, String);
fn tokened(file: &mut fs::File, Held(id): &Held) -> std::io::Result<Tokened> {
    let size = file.metadata()?.len().min(MOST_NOTE_BYTES + 1);
    let mut bytes = Vec::with_capacity(usize::try_from(size).unwrap_or_default());
    (&mut *file).take(MOST_NOTE_BYTES + 1).read_to_end(&mut bytes)?;
    let mut hash = Sha256::new_with_prefix(&bytes);
    let whole = std::io::copy(file, &mut hash)? == 0
        && u64::try_from(bytes.len()).is_ok_and(|len| len <= MOST_NOTE_BYTES);
    Ok((whole.then_some(bytes), format!("{:x}.{:x}", Sha256::digest(id), hash.finalize())))
}
struct Seen {
    file: fs::File,
    id: Held,
    bytes: Option<Vec<u8>>,
}
fn seen(
    target: &Path,
    token: &str,
    opened: std::io::Result<fs::File>,
    identity: Identity,
) -> Result<Option<Seen>, String> {
    let mut file = match opened {
        Ok(file) => file,
        Err(_) if !fs::metadata(target).is_ok_and(|meta| meta.is_file()) => return Ok(None),
        Err(error) => return Err(cannot("read", target, &error)),
    };
    let id = held_by(&file, identity);
    let (bytes, now) = tokened(&mut file, &id).map_err(|error| cannot("read", target, &error))?;
    Ok((now == token).then_some(Seen { file, id, bytes }))
}
pub(crate) fn taken_as_read(
    target: &Path,
    was: &Was,
    identity: Identity,
) -> Result<Option<PathBuf>, String> {
    let token = match was {
        Was::Nothing(Nothing::None) if fs::symlink_metadata(target).is_ok() => return Ok(None),
        Was::Nothing(Nothing::None) => return Err(format!("nothing is at {}", target.display())),
        Was::Read { token: None } => return Ok(None),
        Was::Read { token: Some(token) } => token,
    };
    if seen(target, token, opened_file(target), identity)?.is_none() {
        return Ok(None);
    }
    let aside = aside_of(target)?;
    match rename_new(target, &aside) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        moved => moved.map_err(|error| cannot("take", target, &error))?,
    }
    let same = seen(&aside, token, opened_file(&aside), identity).map(|seen| seen.is_some());
    if same == Ok(true) {
        return Ok(Some(aside));
    }
    crate::aside::put_back(&aside, target)?;
    same.map(|_| None)
}
pub(crate) fn put_back(aside: &Path, target: &Path, error: &str) -> String {
    let _ = crate::aside::put_back(aside, target);
    error.replace(&aside.display().to_string(), &target.display().to_string())
}
fn names(target: &Path, id: &Held, identity: Identity) -> bool {
    opened_file(target).is_ok_and(|file| held_by(&file, identity) == *id)
}
#[derive(Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(untagged)]
pub enum Was {
    Read { token: Option<String> },
    Nothing(Nothing),
}
#[derive(Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Nothing {
    None,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Wrote<T = Option<String>> {
    Landed(T),
    Changed,
}
impl<T: serde::Serialize> serde::Serialize for Wrote<T> {
    fn serialize<S: serde::Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Landed(made) => made.serialize(to),
            Self::Changed => to.serialize_str("changed"),
        }
    }
}
#[tauri::command]
pub async fn write_note(
    app: AppHandle,
    path: String,
    content: String,
    arrived: Option<bool>,
    fresh: Option<String>,
    taken: Option<Taken>,
    was: Option<Was>,
) -> Result<Wrote, String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Wrote, String> {
            let target = chosen(&app, &path)?;
            if let Some(top) = fresh {
                let top = chosen(&app, &top)?;
                let taken = taken.unwrap_or_default();
                return fresh_unless_was(&target, &top, content.as_bytes(), taken, was.as_ref());
            }
            let spaces = spaces_dir(&app)?;
            if !may_arrive(arrived) && !target.exists() && below(&spaces, &target).is_some() {
                named_for_every_machine(&target)?;
            }
            let Some(was) = was else {
                return note_written(&spaces, &target, &path, &content)
                    .map(|()| Wrote::Landed(None));
            };
            written_if(&spaces, &target, &path, &content, &was, held)
        })
        .await
}
pub fn fresh_unless_was(
    target: &Path,
    top: &Path,
    bytes: &[u8],
    taken: Taken,
    was: Option<&Was>,
) -> Result<Wrote, String> {
    if was.is_some() {
        return Err(format!("{} is new, so nothing was there to be read", target.display()));
    }
    fresh_written(target, top, bytes, taken).map(Wrote::Landed)
}
pub fn written_if(
    spaces: &Path,
    target: &Path,
    shown: &str,
    content: &str,
    was: &Was,
    identity: Identity,
) -> Result<Wrote, String> {
    let shape = |read: &[u8]| {
        let words = from_utf8(read).ok()?;
        Some(Cow::Owned(shaped(crlf_in(read), words.starts_with(MARK), content).into_bytes()))
    };
    let today = || note_written(spaces, target, shown, content);
    written_over(target, was, identity, content.as_bytes(), shape, today)
}
fn written_over<'a>(
    target: &Path,
    was: &Was,
    identity: Identity,
    new: &[u8],
    pour: impl FnOnce(&[u8]) -> Option<Cow<'a, [u8]>>,
    today: impl FnOnce() -> Result<(), String>,
) -> Result<Wrote, String> {
    let token = match was {
        Was::Nothing(Nothing::None) => {
            return Ok(if made_new(target, new)? { Wrote::Landed(None) } else { Wrote::Changed });
        }
        Was::Read { token: None } => return Ok(Wrote::Changed),
        Was::Read { token: Some(token) } => token,
    };
    let plain = fs::symlink_metadata(target).is_ok_and(|meta| meta.file_type().is_file());
    let pourable = plain.then(|| opened_to_pour(target).ok()).flatten();
    let pours = pourable.is_some();
    let opened = pourable.map_or_else(|| opened_file(target), Ok);
    let Some(Seen { file, id, bytes }) = seen(target, token, opened, identity)? else {
        return Ok(Wrote::Changed);
    };
    let still = || names(target, &id, identity);
    if let Some(body) = bytes.as_deref().filter(|_| pours).and_then(pour) {
        let in_place = pour_into(target, file, &body, still)?;
        return Ok(if !in_place || still() { Wrote::Landed(None) } else { Wrote::Changed });
    }
    drop(file);
    if !still() {
        return Ok(Wrote::Changed);
    }
    today().map(|()| Wrote::Landed(None))
}
fn note_written(spaces: &Path, target: &Path, shown: &str, content: &str) -> Result<(), String> {
    if fs::symlink_metadata(target).is_ok_and(|meta| meta.is_file()) && words_of(target).is_err() {
        aside_unless_gone(spaces, target)?;
    }
    let body = as_written(target, content);
    write_file(target, shown, body.as_bytes())
}
fn aside_unless_gone(spaces: &Path, target: &Path) -> Result<(), String> {
    match crate::trash::set_aside(spaces, target) {
        Err(_)
            if fs::symlink_metadata(target)
                .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound) =>
        {
            Ok(())
        }
        done => done.map(drop),
    }
}
fn as_written(target: &Path, content: &str) -> String {
    shaped(crlf(target), marked(target), content)
}
fn shaped(crlf: bool, marked: bool, content: &str) -> String {
    let body =
        if crlf { content.replace("\r\n", "\n").replace('\n', "\r\n") } else { content.to_owned() };
    if marked && !body.starts_with(MARK) {
        format!("{MARK}{body}")
    } else {
        body
    }
}
fn marked(target: &Path) -> bool {
    let Ok(mut file) = opened_file(target) else {
        return false;
    };
    let mut head = [0_u8; 3];
    file.read_exact(&mut head).is_ok() && head == [0xEF, 0xBB, 0xBF]
}
fn crlf(target: &Path) -> bool {
    let Ok(file) = opened_file(target) else {
        return false;
    };
    let mut head = [0_u8; HEAD];
    let Ok(read) = (&file).take(HEAD as u64).read(&mut head) else {
        return false;
    };
    crlf_in(&head[..read])
}
fn crlf_in(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(HEAD)];
    head.iter().position(|byte| *byte == b'\n').is_some_and(|at| at > 0 && head[at - 1] == b'\r')
}
const HEAD: usize = 8192;
#[derive(serde::Deserialize)]
struct Written {
    path: String,
    fresh: Option<String>,
    taken: Option<Taken>,
    was: Option<Was>,
}
#[tauri::command]
pub async fn write_bytes(app: AppHandle, request: Request<'_>) -> Result<Wrote, String> {
    if let InvokeBody::Json(serde_json::Value::Object(args)) = request.body() {
        let (path, base64, was) = coded(args)?;
        return trees_of(&app, &[&path])
            .held_off(move || -> Result<Wrote, String> {
                let target = chosen(&app, &path)?;
                bytes_written(&target, &path, &base64, was.as_ref())
            })
            .await;
    }
    let (Written { path, fresh, taken, was }, bytes) =
        orden_base::sent::raw_sent(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Wrote, String> {
            let target = chosen(&app, &path)?;
            match fresh {
                Some(top) => {
                    let taken = taken.unwrap_or_default();
                    fresh_unless_was(&target, &chosen(&app, &top)?, &bytes, taken, was.as_ref())
                }
                None => bytes_over(&target, &path, &bytes, was.as_ref(), held),
            }
        })
        .await
}
fn coded(
    args: &serde_json::Map<String, serde_json::Value>,
) -> Result<(String, String, Option<Was>), String> {
    let path = args
        .get("path")
        .and_then(serde_json::Value::as_str)
        .ok_or("a write needs the path it goes to")?
        .to_owned();
    let base64 = args
        .get("base64")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| format!("{path} was handed nothing to write"))?
        .to_owned();
    if args.contains_key("fresh") {
        return Err(format!("{path} is new, so it has to come as bytes"));
    }
    let was = serde_json::from_value(args.get("was").cloned().unwrap_or_default())
        .map_err(|error| format!("{path} came with a was that is not understood: {error}"))?;
    Ok((path, base64, was))
}
fn bytes_written(
    target: &Path,
    shown: &str,
    base64: &str,
    was: Option<&Was>,
) -> Result<Wrote, String> {
    let bytes = BASE64
        .decode(base64.as_bytes())
        .map_err(|error| format!("{shown} was handed something that is not base64: {error}"))?;
    bytes_over(target, shown, &bytes, was, held)
}
pub fn bytes_over(
    target: &Path,
    shown: &str,
    bytes: &[u8],
    was: Option<&Was>,
    identity: Identity,
) -> Result<Wrote, String> {
    let today = || write_file(target, shown, bytes);
    let Some(was) = was else {
        return today().map(|()| Wrote::Landed(None));
    };
    written_over(target, was, identity, bytes, |_| Some(Cow::Borrowed(bytes)), today)
}
pub use orden_base::paths::Taken;
pub fn fresh_written(
    target: &Path,
    top: &Path,
    bytes: &[u8],
    taken: Taken,
) -> Result<Option<String>, String> {
    let rest = below(top, target)
        .ok_or_else(|| format!("{} is not inside {}", target.display(), top.display()))?;
    for one in target.ancestors().take_while(|one| below(top, one).is_some()) {
        named_for_every_machine(one)?;
    }
    let folder = top.parent().ok_or_else(|| format!("{} has no folder", top.display()))?;
    folder_made(folder)?;
    let made = if rest.as_os_str().is_empty() {
        claimed_as(top, Some(bytes), taken, |_| false)?
    } else {
        let Some(top) = claimed_as(top, None, taken, |_| false)? else {
            return Ok(None);
        };
        let into = top.join(rest);
        let inside = made(into.parent().unwrap_or(top.as_path()))
            .and_then(|()| claimed_as(&into, Some(bytes), taken, |_| false));
        if !matches!(inside, Ok(Some(_))) {
            let _ = fs::remove_dir(&top);
        }
        inside?
    };
    Ok(made.map(|made| {
        below(folder, &made)
            .unwrap_or(&made)
            .components()
            .map(|one| one.as_os_str().to_string_lossy())
            .collect::<Vec<_>>()
            .join("/")
    }))
}
fn write_file(target: &Path, shown: &str, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or_else(|| format!("{shown} has no folder to write into"))?;
    made(parent)?;
    write_in_place(target, bytes)
}
#[tauri::command]
pub async fn delete_note(
    app: AppHandle,
    path: String,
    was: Option<Was>,
) -> Result<Wrote<()>, String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Wrote<()>, String> {
            deleted(&in_spaces(&app, &path)?, was.as_ref())
        })
        .await
}
fn deleted(target: &Path, was: Option<&Was>) -> Result<Wrote<()>, String> {
    let wrote = match was {
        Some(was) => removed_if(target, was, held)?,
        None => fs::remove_file(target)
            .map(|()| Wrote::Landed(()))
            .map_err(|error| cannot("delete", target, &error))?,
    };
    if wrote == Wrote::Landed(()) {
        drop_held(target);
    }
    Ok(wrote)
}
pub fn removed_if(target: &Path, was: &Was, identity: Identity) -> Result<Wrote<()>, String> {
    let Some(aside) = taken_as_read(target, was, identity)? else {
        return Ok(Wrote::Changed);
    };
    fs::remove_file(&aside)
        .map(|()| Wrote::Landed(()))
        .map_err(|error| put_back(&aside, target, &cannot("delete", target, &error)))
}
#[tauri::command]
pub async fn rename_note(
    app: AppHandle,
    from: String,
    to: String,
    hold: Option<bool>,
    alone: Option<bool>,
    arrived: Option<bool>,
) -> Result<(), String> {
    trees_of(&app, &[&from, &to])
        .held_off(move || -> Result<(), String> {
            let source = in_spaces(&app, &from)?;
            let target = in_spaces(&app, &to)?;
            renamed_as(
                &source,
                &target,
                hold == Some(true),
                alone == Some(true),
                may_arrive(arrived),
            )
        })
        .await
}
#[cfg(test)]
fn renamed(source: &Path, target: &Path, hold: bool, alone: bool) -> Result<(), String> {
    renamed_as(source, target, hold, alone, false)
}
fn renamed_as(
    source: &Path,
    target: &Path,
    hold: bool,
    alone: bool,
    arrived: bool,
) -> Result<(), String> {
    let respelling = respelled(source, target, same_entry);
    if !arrived && source.file_name() != target.file_name() {
        named_for_every_machine(target)?;
    }
    let holding = hold && is_pdf(target) && source.parent() == target.parent();
    if let Some(there) = paper_in_the_way(source, target, same_entry).filter(|_| !holding) {
        return Err(format!("{} is already there", there.display()));
    }
    move_entry(source, target, respelling)?;
    if alone {
        move_paper(source, target);
    } else {
        move_held(source, target);
    }
    Ok(())
}
pub(crate) fn respelled(source: &Path, target: &Path, same: impl Fn(&Path, &Path) -> bool) -> bool {
    source != target && source.parent() == target.parent() && same(source, target)
}
pub(crate) fn move_entry(source: &Path, target: &Path, respelling: bool) -> Result<(), String> {
    if respelling {
        return respell(source, target);
    }
    if target.exists() {
        return Err("something already lives there".into());
    }
    if let Some(parent) = target.parent() {
        made(parent)?;
    }
    move_whole(source, target, "rename")
}
#[tauri::command]
pub async fn copy_path(app: AppHandle, from: String, to: String) -> Result<(), String> {
    trees_of(&app, &[&from, &to])
        .held_off(move || -> Result<(), String> {
            let source = in_spaces(&app, &from)?;
            let target = in_spaces(&app, &to)?;
            copied(&source, &target)
        })
        .await
}
fn copied(source: &Path, target: &Path) -> Result<(), String> {
    named_for_every_machine(target)?;
    into_itself(source, target)?;
    if let Some(there) = paper_in_the_way(source, target, same_entry) {
        return Err(format!("{} is already there", there.display()));
    }
    if let Some(parent) = target.parent() {
        made(parent)?;
    }
    copy_whole(source, target)?;
    copy_held(source, target);
    Ok(())
}
#[tauri::command]
pub async fn create_folder(
    app: AppHandle,
    path: String,
    arrived: Option<bool>,
) -> Result<(), String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<(), String> {
            let target = in_spaces(&app, &path)?;
            if may_arrive(arrived) {
                return made(&target);
            }
            folder_made(&target)
        })
        .await
}
#[tauri::command]
pub async fn fresh_folder(app: AppHandle, path: String) -> Result<String, String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<String, String> {
            let wanted = in_spaces(&app, &path)?;
            named_for_every_machine(&wanted)?;
            fresh_folder_at(&wanted).map(|made| made.display().to_string())
        })
        .await
}
pub fn fresh_folder_at(wanted: &Path) -> Result<PathBuf, String> {
    orden_base::paths::claimed(wanted, None, |_| false)
}
fn folder_made(target: &Path) -> Result<(), String> {
    for folder in target.ancestors().take_while(|folder| !folder.exists()) {
        named_for_every_machine(folder)?;
    }
    made(target)
}
#[tauri::command]
pub async fn delete_folder(app: AppHandle, path: String) -> Result<(), String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<(), String> {
            let target = orden_base::paths::below_spaces(&app, &path)?;
            fs::remove_dir_all(&target).map_err(|error| cannot("delete", &target, &error))
        })
        .await
}
#[tauri::command]
pub async fn remove_empty_folder(app: AppHandle, path: String) -> Result<(), String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<(), String> {
            let target = orden_base::paths::below_spaces(&app, &path)?;
            fs::remove_dir(&target).map_err(|error| cannot("delete", &target, &error))
        })
        .await
}
#[derive(Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Stamp {
    pub modified: u64,
    pub created: u64,
    pub len: u64,
}
#[tauri::command]
pub async fn set_file_times(
    app: AppHandle,
    path: String,
    modified: u64,
    created: Option<u64>,
) -> Result<(), String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<(), String> {
            times_set(&in_spaces(&app, &path)?, modified, created)
        })
        .await
}
fn times_set(target: &Path, modified: u64, created: Option<u64>) -> Result<(), String> {
    let at = |millis: u64| UNIX_EPOCH + Duration::from_millis(millis);
    let times = fs::FileTimes::new().set_modified(at(modified));
    #[cfg(any(target_os = "macos", windows))]
    let times = match created {
        Some(created) if created > 0 => {
            #[cfg(target_os = "macos")]
            use std::os::macos::fs::FileTimesExt as _;
            #[cfg(windows)]
            use std::os::windows::fs::FileTimesExt as _;
            times.set_created(at(created))
        }
        _ => times,
    };
    #[cfg(not(any(target_os = "macos", windows)))]
    let _ = created;
    fs::File::options()
        .write(true)
        .open(target)
        .and_then(|file| file.set_times(times))
        .map_err(|error| cannot("stamp", target, &error))
}
#[tauri::command(async)]
pub fn file_stamp(app: AppHandle, path: String) -> Result<Option<Stamp>, String> {
    stamp_of(&openable(&app, &path)?)
}
fn may_arrive(arrived: Option<bool>) -> bool {
    arrived == Some(true) && !cfg!(windows)
}
#[tauri::command(async)]
pub fn file_there(app: AppHandle, path: String) -> Result<bool, String> {
    Ok(there_or_unsure(&openable(&app, &path)?))
}
fn there_or_unsure(target: &Path) -> bool {
    match fs::symlink_metadata(target) {
        Ok(_) => true,
        Err(error) => !crate::space_watch::says_gone(&error) || under_a_dead_link(target),
    }
}
fn under_a_dead_link(target: &Path) -> bool {
    target
        .ancestors()
        .skip(1)
        .find_map(|one| fs::symlink_metadata(one).ok().map(|meta| (one, meta)))
        .is_some_and(|(one, meta)| meta.is_symlink() && !one.exists())
}
#[tauri::command(async)]
pub fn note_evicted(app: AppHandle, path: String) -> Result<bool, String> {
    let target = openable(&app, &path)?;
    #[cfg(target_os = "macos")]
    return Ok(icloud::evicted(&target));
    #[cfg(not(target_os = "macos"))]
    {
        let _ = target;
        Ok(false)
    }
}
#[tauri::command(async)]
pub fn path_taken(app: AppHandle, path: String) -> Result<bool, String> {
    Ok(taken(&chosen(&app, &path)?))
}
fn taken(target: &Path) -> bool {
    fs::symlink_metadata(target).is_ok()
}
pub fn stamp_of(target: &Path) -> Result<Option<Stamp>, String> {
    let data = match fs::metadata(target) {
        Ok(data) => data,
        Err(error) if crate::space_watch::says_gone(&error) => return Ok(None),
        Err(error) => return Err(cannot("read", target, &error)),
    };
    Ok(data.is_file().then(|| Stamp {
        modified: clock::of(data.modified().ok()),
        created: clock::of(data.created().ok()),
        len: data.len(),
    }))
}
#[cfg(test)]
mod tests {
    use super::{copied, folder_made, move_entry, renamed, respelled, Stamp};
    use base64::Engine;
    use std::fs;
    use std::path::Path;

    #[test]
    fn a_read_goes_through_while_its_space_is_held() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Alpha").join("read.md");
        fs::create_dir_all(note.parent().expect("a folder")).expect("a space");
        fs::write(&note, "words").expect("a note");
        let shown = note.to_string_lossy().into_owned();
        let trees = orden_base::trees::trees_in(Some(dir.path()), &[&shown]);
        let (holding, held) = std::sync::mpsc::channel::<()>();
        let (go, wait) = std::sync::mpsc::channel::<()>();
        let holder = tauri::async_runtime::spawn(trees.held_off(move || {
            holding.send(()).expect("told");
            let _ = wait.recv();
            Ok(())
        }));
        held.recv().expect("held");
        assert_eq!(super::words_of(&note), Ok("words".to_string()));
        go.send(()).expect("let go");
        assert_eq!(tauri::async_runtime::block_on(holder).expect("the holder"), Ok(()));
    }
    fn read_as(path: &Path, identity: super::Identity) -> super::Was {
        match super::looked_as(path, identity) {
            super::Look::Text { token, .. } | super::Look::Unread { token } => {
                super::Was::Read { token }
            }
            super::Look::Gone => super::Was::Read { token: None },
        }
    }
    #[test]
    fn a_file_whose_identity_cannot_be_had_is_known_by_its_bytes_alone() {
        use super::Wrote;
        let none: super::Identity = |_| None;
        let dir = tempfile::tempdir().expect("a temp folder");
        let file = |name: &str, bytes: &[u8]| {
            let at = dir.path().join(name);
            fs::write(&at, bytes).expect("a file");
            at
        };
        let (a, b, c) = (file("a.md", b"words"), file("b.md", b"words"), file("c.md", b"words"));
        let odd = file("d.md", &[0x80]);
        assert!(matches!(read_as(&odd, none), super::Was::Read { token: Some(_) }));
        assert_eq!(read_as(&a, none), read_as(&b, none));
        let write =
            |at: &Path, was: &super::Was| super::written_if(dir.path(), at, "", "mine", was, none);
        let was = read_as(&a, none);
        fs::write(&a, "wordz").expect("one byte changed in place");
        assert_eq!(write(&a, &was), Ok(Wrote::Changed));
        assert_eq!(super::removed_if(&a, &was, none), Ok(Wrote::Changed));
        assert_eq!(fs::read(&a).expect("left"), b"wordz");
        assert_eq!(write(&b, &read_as(&c, none)), Ok(Wrote::Landed(None)));
        assert_eq!(fs::read(&b).expect("written"), b"mine");
        assert_eq!(super::removed_if(&c, &read_as(&c, none), none), Ok(Wrote::Landed(())));
        let was = read_as(&odd, none);
        let binned =
            crate::trash::binned(dir.path(), &odd, "note".into(), false, false, Some(&was), none);
        assert!(matches!(binned, Ok(Wrote::Landed(_))));
        assert!(!c.exists() && !odd.exists());
    }
    thread_local! {
        static LOOKS: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
        static HERE: std::cell::RefCell<std::path::PathBuf> =
            const { std::cell::RefCell::new(std::path::PathBuf::new()) };
    }
    fn look() -> u32 {
        LOOKS.with(|looks| looks.replace(looks.get() + 1))
    }
    fn scribbled_on_the_second_look() {
        if look() != 1 {
            return;
        }
        let here = HERE.with(|here| here.borrow().clone());
        for one in fs::read_dir(here).expect("the folder").filter_map(Result::ok) {
            if one.file_name().to_string_lossy().ends_with(".orden.aside") {
                fs::write(one.path(), "never read").expect("bytes nobody read");
            }
        }
    }
    #[test]
    fn a_delete_or_bin_puts_back_what_it_took_unless_it_is_every_byte_of_the_file_read() {
        use super::Wrote;
        let meddlers: [super::Identity; 3] = [
            |_| Some(super::Held(if look() == 0 { "read" } else { "another" }.to_owned())),
            |_| {
                scribbled_on_the_second_look();
                None
            },
            |_| {
                scribbled_on_the_second_look();
                Some(super::Held("same".to_owned()))
            },
        ];
        for (at, meddler) in meddlers.into_iter().enumerate() {
            for bin in [false, true] {
                let dir = tempfile::tempdir().expect("a temp folder");
                HERE.with(|here| *here.borrow_mut() = dir.path().to_path_buf());
                let note = dir.path().join("a.md");
                fs::write(&note, "words").expect("a note");
                LOOKS.with(|looks| looks.set(0));
                let was = read_as(&note, meddler);
                LOOKS.with(|looks| looks.set(0));
                let changed = if bin {
                    let kind = "note".to_owned();
                    let binned = crate::trash::binned(
                        dir.path(),
                        &note,
                        kind,
                        false,
                        false,
                        Some(&was),
                        meddler,
                    );
                    matches!(binned, Ok(Wrote::Changed))
                } else {
                    super::removed_if(&note, &was, meddler) == Ok(Wrote::Changed)
                };
                assert!(changed, "meddler {at}, bin {bin}");
                assert!(note.is_file(), "meddler {at}, bin {bin}");
                let left = fs::read_dir(dir.path()).expect("the folder").count();
                assert_eq!(left, 1, "meddler {at}, bin {bin}: no hidden file, no bin");
            }
        }
    }
    #[test]
    fn a_remove_that_fails_names_the_note_and_not_the_hidden_name_it_was_held_under() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (aside, note) = (dir.path().join(".a.md.7-0.orden.aside"), dir.path().join("a.md"));
        fs::write(&aside, "words").expect("a note held aside");
        fs::write(&note, "theirs").expect("a new file at the name");
        let said = super::put_back(&aside, &note, &super::cannot("delete", &aside, &"busy"));
        assert_eq!(said, super::cannot("delete", &note, &"busy"));
        assert_eq!(fs::read(dir.path().join("a 2.md")).expect("the note, visible"), b"words");
    }
    #[test]
    fn a_take_that_does_not_match_and_finds_its_name_taken_puts_the_file_beside_it() {
        use super::Wrote;
        let meddler: super::Identity = |_| {
            let at = look();
            if at == 1 {
                let here = HERE.with(|here| here.borrow().clone());
                fs::write(here.join("a.md"), "theirs").expect("a new file at the name");
            }
            Some(super::Held(if at == 0 { "read" } else { "another" }.to_owned()))
        };
        for bin in [false, true] {
            let dir = tempfile::tempdir().expect("a temp folder");
            HERE.with(|here| *here.borrow_mut() = dir.path().to_path_buf());
            let note = dir.path().join("a.md");
            fs::write(&note, "words").expect("a note");
            LOOKS.with(|looks| looks.set(0));
            let was = read_as(&note, meddler);
            LOOKS.with(|looks| looks.set(0));
            let changed = if bin {
                let kind = "note".to_owned();
                let base = dir.path();
                let binned =
                    crate::trash::binned(base, &note, kind, false, false, Some(&was), meddler);
                matches!(binned, Ok(Wrote::Changed))
            } else {
                super::removed_if(&note, &was, meddler) == Ok(Wrote::Changed)
            };
            assert!(changed, "bin {bin}");
            assert_eq!(fs::read(&note).expect("the new file"), b"theirs", "bin {bin}");
            let beside = fs::read(dir.path().join("a 2.md")).expect("the taken file, visible");
            assert_eq!(beside, b"words", "bin {bin}");
            let left = fs::read_dir(dir.path()).expect("the folder").count();
            assert_eq!(left, 2, "bin {bin}: no hidden file, no bin");
        }
    }
    #[test]
    fn each_way_in_hands_its_was_on() {
        use super::{Was, Wrote};
        let nothing = Some(Was::Nothing(super::Nothing::None));
        let mut headers = tauri::http::HeaderMap::new();
        let args = r#"{"path":"/a.png","was":"none"}"#;
        headers.insert(orden_base::sent::ARGS_HEADER, args.parse().expect("a header"));
        let body = tauri::ipc::InvokeBody::Raw(PNG.to_vec());
        let (super::Written { was, .. }, _) =
            orden_base::sent::raw_sent::<super::Written>(&headers, &body).expect("understood");
        assert_eq!(was, nothing);
        let coded = |args: serde_json::Value| {
            super::coded(args.as_object().expect("an object")).map(|(_, _, was)| was)
        };
        let sent = serde_json::json!({ "path": "/a.png", "base64": "", "was": "none" });
        assert_eq!(coded(sent), Ok(nothing));
        assert_eq!(
            coded(serde_json::json!({ "path": "/a.png", "base64": "", "was": null })),
            Ok(None)
        );
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("a.md");
        fs::write(&note, "words").expect("a note");
        assert_eq!(
            super::deleted(&note, Some(&Was::Nothing(super::Nothing::None))),
            Ok(Wrote::Changed)
        );
        assert!(note.exists());
        assert_eq!(super::deleted(&note, None), Ok(Wrote::Landed(())));
        assert!(!note.exists());
    }
    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff];
    fn path(dir: &tempfile::TempDir, name: &str) -> String {
        dir.path().join(name).to_string_lossy().to_string()
    }
    fn write_bytes(path: String, base64: String) -> Result<(), String> {
        super::bytes_written(Path::new(&path), &path, &base64, None).map(drop)
    }
    fn write_note(path: String, content: String) -> Result<(), String> {
        let target = Path::new(&path);
        super::note_written(target.parent().expect("a folder"), target, &path, &content)
    }
    fn set_aside(dir: &tempfile::TempDir) -> Vec<std::path::PathBuf> {
        let Ok(slots) = fs::read_dir(dir.path().join(orden_base::paths::TRASH)) else {
            return Vec::new();
        };
        slots
            .filter_map(Result::ok)
            .filter(|slot| slot.path().is_dir())
            .flat_map(|slot| fs::read_dir(slot.path()).expect("a slot").filter_map(Result::ok))
            .map(|held| held.path())
            .collect()
    }
    #[test]
    fn a_save_over_a_file_that_is_not_words_keeps_its_bytes_in_recently_deleted() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "note.md");
        fs::write(&target, [0xff, 0xfe, 0x00, b'x']).expect("a file that is not words");
        write_note(target.clone(), "new\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"new\n");
        let kept = set_aside(&dir);
        assert_eq!(kept.len(), 1, "{kept:?}");
        assert_eq!(fs::read(&kept[0]).expect("the old bytes"), [0xff, 0xfe, 0x00, b'x']);
        let manifest = dir.path().join(orden_base::paths::TRASH).join("manifest.json");
        assert!(fs::read_to_string(manifest).expect("the manifest").contains("note.md"));
    }
    #[test]
    fn a_save_over_a_note_too_large_to_read_keeps_it_in_recently_deleted() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "huge.md");
        fs::File::create(&target)
            .and_then(|file| file.set_len(super::MOST_NOTE_BYTES + 1))
            .expect("a note past the limit");
        write_note(target.clone(), "small\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"small\n");
        let kept = set_aside(&dir);
        assert_eq!(kept.len(), 1, "{kept:?}");
        assert_eq!(fs::metadata(&kept[0]).expect("the old note").len(), super::MOST_NOTE_BYTES + 1);
    }
    #[test]
    fn a_save_over_words_an_empty_file_or_nothing_sets_nothing_aside() {
        let dir = tempfile::tempdir().expect("a temp folder");
        fs::write(path(&dir, "words.md"), "old words\n").expect("a note");
        fs::write(path(&dir, "empty.md"), "").expect("an empty note");
        for name in ["words.md", "empty.md", "none.md"] {
            write_note(path(&dir, name), "new\n".to_string()).expect("the write to land");
            assert_eq!(fs::read(path(&dir, name)).expect("the file back"), b"new\n");
        }
        assert!(!dir.path().join(orden_base::paths::TRASH).exists());
    }
    #[test]
    fn a_save_that_cannot_set_the_old_file_aside_writes_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        fs::write(dir.path().join(orden_base::paths::TRASH), "").expect("a trash that cannot hold");
        let target = path(&dir, "note.md");
        fs::write(&target, [0xff, b'x']).expect("a file that is not words");
        assert!(write_note(target.clone(), "new\n".to_string()).is_err());
        assert_eq!(fs::read(&target).expect("the file untouched"), [0xff, b'x']);
    }
    #[test]
    fn a_file_gone_before_it_could_be_set_aside_does_not_stop_the_save() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let gone = dir.path().join("gone.md");
        assert_eq!(super::aside_unless_gone(dir.path(), &gone), Ok(()));
        write_note(path(&dir, "gone.md"), "new\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&gone).expect("the file back"), b"new\n");
        assert!(set_aside(&dir).is_empty());
    }
    #[test]
    fn a_save_over_words_behind_a_mark_sets_nothing_aside() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "marked.md");
        fs::write(&target, b"\xEF\xBB\xBFold\n").expect("a marked note");
        write_note(target.clone(), "new\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"\xEF\xBB\xBFnew\n");
        assert!(set_aside(&dir).is_empty());
    }
    #[test]
    fn a_utf16_file_is_set_aside_once_and_the_next_save_keeps_nothing_more() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "wide.md");
        fs::write(&target, [0xff, 0xfe, b'h', 0, b'i', 0]).expect("a utf-16 file");
        write_note(target.clone(), "one\n".to_string()).expect("the first save");
        write_note(target.clone(), "two\n".to_string()).expect("the second save");
        assert_eq!(fs::read(&target).expect("the file back"), b"two\n");
        let kept = set_aside(&dir);
        assert_eq!(kept.len(), 1, "{kept:?}");
        assert_eq!(fs::read(&kept[0]).expect("the old bytes"), [0xff, 0xfe, b'h', 0, b'i', 0]);
    }
    #[cfg(unix)]
    #[test]
    fn a_save_over_a_link_still_replaces_the_link_and_sets_nothing_aside() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let elsewhere = tempfile::tempdir().expect("another folder");
        let linked = elsewhere.path().join("raw.md");
        fs::write(&linked, [0xff, b'x']).expect("a file that is not words");
        let target = path(&dir, "note.md");
        std::os::unix::fs::symlink(&linked, &target).expect("a link");
        write_note(target.clone(), "new\n".to_string()).expect("the write to land");
        assert!(!fs::symlink_metadata(&target).expect("the note").file_type().is_symlink());
        assert_eq!(fs::read(&target).expect("the file back"), b"new\n");
        assert_eq!(fs::read(&linked).expect("the linked file"), [0xff, b'x']);
        assert!(set_aside(&dir).is_empty());
    }
    #[test]
    fn a_name_windows_keeps_lands_when_it_arrived_and_not_when_it_is_new() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let from = dir.path().join("plain.md");
        fs::write(&from, "words").expect("the file");
        let to = dir.path().join("Con.md");
        assert!(super::renamed(&from, &to, false, false).is_err());
        assert!(!super::may_arrive(None));
        if cfg!(windows) {
            assert!(!super::may_arrive(Some(true)));
        } else {
            assert!(super::may_arrive(Some(true)));
            super::renamed_as(&from, &to, false, false, true).expect("it arrived under that name");
            assert!(to.exists());
        }
    }
    #[test]
    fn a_path_nobody_could_look_at_is_not_gone() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let file = dir.path().join("note.md");
        assert!(!super::there_or_unsure(&file));
        fs::write(&file, b"words").expect("the file");
        assert!(super::there_or_unsure(&file));
        assert!(
            !super::there_or_unsure(&file.join("under.md")),
            "a file where a folder was is gone too"
        );
        assert!(
            !super::there_or_unsure(&dir.path().join("x".repeat(300))),
            "a name no disk holds is nothing there"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let shut = dir.path().join("shut");
            fs::create_dir(&shut).expect("a folder");
            fs::set_permissions(&shut, fs::Permissions::from_mode(0o000)).expect("locked");
            if fs::read_dir(&shut).is_err() {
                assert!(super::there_or_unsure(&shut.join("note.md")));
                assert!(super::stamp_of(&shut.join("note.md")).is_err());
            }
            fs::set_permissions(&shut, fs::Permissions::from_mode(0o755)).expect("opened");
        }
        let (drive, link) = (dir.path().join("drive"), dir.path().join("link"));
        fs::create_dir(&drive).expect("a drive");
        orden_base::paths::link_to(&drive, &link);
        assert!(!super::there_or_unsure(&link.join("note.md")));
        fs::rename(&drive, dir.path().join("away")).expect("the drive went");
        assert!(super::there_or_unsure(&link.join("a").join("note.md")));
    }
    fn file_stamp(path: &str) -> Option<Stamp> {
        super::stamp_of(Path::new(path)).expect("a place that can be read")
    }
    #[test]
    fn a_name_is_taken_by_a_file_or_a_folder_and_free_otherwise() {
        let dir = tempfile::tempdir().expect("a temp folder");
        fs::write(dir.path().join("image.png"), PNG).expect("the picture");
        fs::create_dir(dir.path().join("assets")).expect("the folder");
        assert!(super::taken(&dir.path().join("image.png")));
        assert!(super::taken(&dir.path().join("assets")));
        assert!(!super::taken(&dir.path().join("image 2.png")));
    }
    #[test]
    fn copies_a_file_byte_for_byte() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("picture.png");
        fs::write(&source, PNG).expect("the picture");
        copied(&source, &dir.path().join("Copies/picture.png")).expect("the copy");
        assert_eq!(fs::read(dir.path().join("Copies/picture.png")).expect("the copy back"), PNG);
        assert_eq!(fs::read(&source).expect("the original"), PNG);
    }
    #[test]
    fn copies_a_folder_with_what_the_list_leaves_out() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Trip");
        fs::create_dir_all(source.join("assets")).expect("the folders");
        fs::write(source.join("Trip.md"), "# Trip").expect("the note");
        fs::write(source.join("assets/map.png"), PNG).expect("the picture");
        fs::write(source.join(".hidden"), "kept").expect("the dotted file");
        let target = dir.path().join("Trip copy");
        copied(&source, &target).expect("the copy");
        assert_eq!(fs::read_to_string(target.join("Trip.md")).expect("note"), "# Trip");
        assert_eq!(fs::read(target.join("assets/map.png")).expect("picture"), PNG);
        assert_eq!(fs::read_to_string(target.join(".hidden")).expect("dotted"), "kept");
    }
    #[test]
    fn copies_a_papers_highlights_with_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("paper.pdf");
        fs::write(&source, b"%PDF").expect("the paper");
        fs::write(dir.path().join("paper.pdf.highlights.json"), "[]").expect("highlights");
        copied(&source, &dir.path().join("paper copy.pdf")).expect("the copy");
        assert!(dir.path().join("paper copy.pdf.highlights.json").exists());
    }
    #[test]
    fn a_page_note_copied_never_takes_a_pdf_already_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        fs::create_dir_all(dir.path().join("A")).expect("A");
        fs::create_dir_all(dir.path().join("B")).expect("B");
        let source = dir.path().join("A/Report.pages");
        fs::write(&source, "{}").expect("the notebook");
        fs::write(dir.path().join("A/Report.pages.pdf"), b"%PDF ours").expect("its paper");
        let theirs = dir.path().join("B/Report.pages.pdf");
        fs::write(&theirs, b"%PDF theirs").expect("somebody's PDF");
        let error = copied(&source, &dir.path().join("B/Report.pages"))
            .expect_err("a name whose paper is taken to be refused");
        assert!(error.contains("already there"), "{error}");
        assert!(!dir.path().join("B/Report.pages").exists());
        assert_eq!(fs::read(&theirs).expect("theirs"), b"%PDF theirs");
    }
    #[test]
    fn a_pdf_copied_never_becomes_a_page_notes_paper() {
        let dir = tempfile::tempdir().expect("a temp folder");
        fs::create_dir_all(dir.path().join("A")).expect("A");
        fs::create_dir_all(dir.path().join("B")).expect("B");
        let source = dir.path().join("A/Report.pages.pdf");
        fs::write(&source, b"%PDF mine").expect("somebody's PDF");
        fs::write(dir.path().join("B/Report.pages"), "{}").expect("a notebook");
        let error = copied(&source, &dir.path().join("B/Report.pages.pdf"))
            .expect_err("a PDF a notebook would hold to be refused");
        assert!(error.contains("already there"), "{error}");
        assert!(!dir.path().join("B/Report.pages.pdf").exists());
    }
    #[test]
    fn a_pdf_copied_beside_a_page_note_of_its_name_is_refused() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Old.pdf");
        fs::write(&source, b"%PDF old").expect("a PDF");
        fs::write(dir.path().join("Report.pages"), "{}").expect("a notebook");
        let error = copied(&source, &dir.path().join("Report.pages.pdf"))
            .expect_err("a PDF a notebook would hold to be refused");
        assert!(error.contains("already there"), "{error}");
        assert!(!dir.path().join("Report.pages.pdf").exists());
    }
    #[test]
    fn copying_refuses_what_is_there_and_a_folder_into_itself() {
        let dir = tempfile::tempdir().expect("a temp folder");
        fs::write(dir.path().join("a.md"), "a").expect("a");
        fs::write(dir.path().join("b.md"), "b").expect("b");
        let error = copied(&dir.path().join("a.md"), &dir.path().join("b.md"))
            .expect_err("a taken name to be refused");
        assert!(error.contains("already lives there"), "{error}");
        assert_eq!(fs::read_to_string(dir.path().join("b.md")).expect("b"), "b");
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Trip");
        fs::create_dir_all(&source).expect("the folder");
        let error = copied(&source, &source.join("Trip")).expect_err("a copy into itself");
        assert!(error.contains("inside itself"), "{error}");
    }
    #[test]
    fn a_copy_that_cannot_finish_leaves_nothing_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Trip");
        fs::create_dir_all(source.join("assets")).expect("the folders");
        fs::write(source.join("Trip.md"), "# Trip").expect("a note");
        fs::write(source.join("assets/map.png"), PNG).expect("a picture");
        let held = source.join("assets/scan.png");
        fs::write(&held, PNG).expect("a picture nobody may read");
        let Some(_held) = orden_base::carry::unreadable(&held) else {
            return;
        };
        let target = dir.path().join("Trip copy");
        assert!(copied(&source, &target).is_err());
        assert!(!target.exists(), "half a folder was left behind");
        assert_eq!(fs::read(source.join("assets/map.png")).expect("the original"), PNG);
    }
    #[test]
    fn writes_bytes_untouched_into_the_folders_it_needs() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "picture.png");
        write_bytes(target.clone(), super::BASE64.encode(PNG)).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), PNG);
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "Exports/deep/picture.png");
        write_bytes(target.clone(), super::BASE64.encode(PNG)).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), PNG);
        let error = write_bytes("/".to_string(), super::BASE64.encode(PNG))
            .expect_err("a root that is not a file");
        assert!(error.contains("has no folder to write into"), "{error}");
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "picture.png");
        let error = write_bytes(target.clone(), "not base64!!".to_string())
            .expect_err("nonsense to be refused");
        assert!(error.contains("not base64"), "{error}");
        assert!(!std::path::Path::new(&target).exists(), "nothing was written");
    }
    #[test]
    fn leaves_no_temp_file_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        write_note(path(&dir, "note.md"), "hello".to_string()).expect("the write to land");
        write_bytes(path(&dir, "picture.png"), super::BASE64.encode(PNG)).expect("the write");
        let left: Vec<String> = fs::read_dir(dir.path())
            .expect("the folder")
            .filter_map(Result::ok)
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .filter(|name| name.ends_with(".orden.tmp"))
            .collect();
        assert!(left.is_empty(), "{left:?}");
    }
    #[test]
    fn every_save_is_the_same_file() {
        use std::io::{Read as _, Seek as _};

        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "Hackathon List.md");
        write_note(target.clone(), "# Hackathon List\n".to_string()).expect("the first save");
        let mut held = fs::File::open(&target).expect("a reader holding the note");
        let mut text = "# Hackathon List\n".to_string();
        for line in ["- one", "- two that is longer", "- 3"] {
            text.push_str(line);
            text.push('\n');
            write_note(target.clone(), text.clone()).expect("a save");
        }
        write_note(target.clone(), "short\n".to_string()).expect("a save that shrinks it");
        let mut through = String::new();
        held.rewind().expect("back to the start");
        held.read_to_string(&mut through).expect("the held file");
        assert_eq!(through, "short\n", "the held file is no longer the note");
        let left: Vec<String> = fs::read_dir(dir.path())
            .expect("the folder")
            .filter_map(Result::ok)
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(left, ["Hackathon List.md"]);
    }
    #[test]
    fn replaces_what_was_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "picture.png");
        write_bytes(target.clone(), super::BASE64.encode(b"old")).expect("the first write");
        write_bytes(target.clone(), super::BASE64.encode(PNG)).expect("the second write");
        assert_eq!(fs::read(&target).expect("the file back"), PNG);
    }
    #[test]
    fn keeps_the_line_endings_a_file_already_had() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "windows.md");
        fs::write(&target, b"one\r\ntwo\r\n").expect("the file to start out with CRLF");
        write_note(target.clone(), "one\ntwo!\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"one\r\ntwo!\r\n");
    }
    #[test]
    fn reads_a_note_past_its_mark_and_writes_the_mark_back() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "notepad.md");
        fs::write(&target, b"\xEF\xBB\xBF# Title\r\nwords\r\n").expect("a marked file");
        let read = super::words_of(std::path::Path::new(&target)).expect("the words");
        assert_eq!(read, "# Title\r\nwords\r\n");
        assert_eq!(
            super::words_stamped(std::path::Path::new(&target)).expect("the words").0,
            "# Title\r\nwords\r\n"
        );
        write_note(target.clone(), "# Title\nwords!\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"\xEF\xBB\xBF# Title\r\nwords!\r\n");
    }
    #[test]
    fn gives_a_file_with_no_mark_none() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "plain.md");
        write_note(target.clone(), "one\n".to_string()).expect("a new note");
        write_note(target.clone(), "two\n".to_string()).expect("a second write");
        assert_eq!(fs::read(&target).expect("the file back"), b"two\n");
        fs::write(&target, b"\xEF\xBB").expect("a file too short for one");
        write_note(target.clone(), "three\n".to_string()).expect("a third write");
        assert_eq!(fs::read(&target).expect("the file back"), b"three\n");
    }
    #[test]
    fn writes_newlines_as_they_were_and_never_doubles_a_carriage_return() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "unix.md");
        fs::write(&target, b"one\ntwo\n").expect("the file to start out with LF");
        write_note(target.clone(), "one\ntwo!\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"one\ntwo!\n");
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "fresh.md");
        write_note(target.clone(), "one\ntwo\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"one\ntwo\n");
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "mixed.md");
        fs::write(&target, b"one\r\n").expect("the file to start out with CRLF");
        write_note(target.clone(), "one\r\ntwo\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"one\r\ntwo\r\n");
    }
    #[test]
    fn reads_only_the_head_of_a_file_to_answer() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "long.md");
        let mut body = "x".repeat(super::HEAD * 2).into_bytes();
        body.extend_from_slice(b"\r\nafter\r\n");
        fs::write(&target, &body).expect("a long first line");
        assert!(!super::crlf(std::path::Path::new(&target)));
    }
    #[test]
    fn a_file_takes_the_times_it_is_handed() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("old.md");
        fs::write(&target, b"words").expect("the file");
        super::times_set(&target, 1_600_000_000_000, Some(1_500_000_000_000)).expect("the times");
        let data = fs::metadata(&target).expect("the file's data");
        assert_eq!(orden_base::clock::of(data.modified().ok()), 1_600_000_000_000);
        #[cfg(target_os = "macos")]
        assert_eq!(orden_base::clock::of(data.created().ok()), 1_500_000_000_000);
        assert_eq!(fs::read(&target).expect("the file back"), b"words");
    }
    #[test]
    fn stamps_a_file_and_nothing_else() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "watched.md");
        assert!(file_stamp(&target).is_none());
        fs::write(&target, b"words").expect("the file");
        let stamp = file_stamp(&target).expect("a file that is there");
        assert_eq!(stamp.len, 5);
        assert!(stamp.modified > 0);
        let dir = tempfile::tempdir().expect("a temp folder");
        let inside = path(&dir, "folder");
        fs::create_dir(&inside).expect("the folder");
        assert!(file_stamp(&inside).is_none());
    }
    #[test]
    fn a_respelling_is_a_name_beside_itself_that_reaches_the_same_entry() {
        fn asks<'a>(from: &'a str, to: &'a str) -> (&'a Path, &'a Path) {
            (Path::new(from), Path::new(to))
        }
        let same = |_: &Path, _: &Path| true;
        let other = |_: &Path, _: &Path| false;
        let (from, to) = asks("/s/idea.md", "/s/Idea.md");
        assert!(respelled(from, to, same));
        assert!(!respelled(from, to, other));
        let (from, to) = asks("/s/idea.md", "/s/in/Idea.md");
        assert!(!respelled(from, to, same));
        let (from, to) = asks("/s/idea.md", "/s/idea.md");
        assert!(!respelled(from, to, same));
    }
    #[test]
    fn respells_a_note_through_a_name_of_its_own() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let (from, to) = (dir.path().join("idea.md"), dir.path().join("Idea.md"));
        fs::write(&from, "words").expect("the note");
        move_entry(&from, &to, true).expect("the respelling");
        assert_eq!(fs::read_to_string(&to).expect("the note, renamed"), "words");
        let left: Vec<_> = fs::read_dir(dir.path()).expect("the folder").collect();
        assert_eq!(left.len(), 1, "nothing but the note is left behind");
    }
    #[test]
    fn respells_a_folder_with_everything_in_it() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let (from, to) = (dir.path().join("work"), dir.path().join("Work"));
        fs::create_dir(&from).expect("the folder");
        fs::write(from.join("plan.md"), "plan").expect("a note inside");
        move_entry(&from, &to, true).expect("the respelling");
        assert_eq!(fs::read_to_string(to.join("plan.md")).expect("the note"), "plan");
    }
    #[test]
    fn refuses_to_move_onto_another_note() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
        fs::write(&from, "a").expect("one note");
        fs::write(&to, "b").expect("another");
        assert!(move_entry(&from, &to, false).is_err());
        assert_eq!(fs::read_to_string(&to).expect("the other note"), "b");
    }
    #[test]
    fn a_hard_link_or_a_link_to_it_is_not_the_same_entry() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        let (one, other) = (dir.path().join("a.md"), dir.path().join("b.md"));
        fs::write(&one, "a").expect("the note");
        assert!(same_entry(&one, &one));
        fs::hard_link(&one, &other).expect("a second link");
        assert!(!same_entry(&one, &other));
        assert!(same_entry(dir.path(), dir.path()));
        let link = dir.path().join("link");
        if orden_base::paths::link_to(dir.path(), &link) {
            assert!(!same_entry(&link, dir.path()));
        }
    }
    #[cfg(unix)]
    fn ignores_case(dir: &tempfile::TempDir) -> bool {
        let probe = dir.path().join("case-probe");
        fs::write(&probe, "").expect("the probe");
        let answer = dir.path().join("CASE-PROBE").exists();
        fs::remove_file(&probe).expect("the probe, gone");
        answer
    }
    #[cfg(unix)]
    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .expect("the folder")
            .map(|entry| entry.expect("an entry").file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
    #[cfg(unix)]
    #[test]
    fn a_capital_is_changed_on_a_disk_that_ignores_case() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        if !ignores_case(&dir) {
            return;
        }
        let (from, to) = (dir.path().join("idea.md"), dir.path().join("Idea.md"));
        fs::write(&from, "words").expect("the note");
        assert!(respelled(&from, &to, same_entry));
        move_entry(&from, &to, true).expect("the rename");
        assert_eq!(names(dir.path()), ["Idea.md"]);
        assert_eq!(fs::read_to_string(&to).expect("the note"), "words");
    }
    #[cfg(unix)]
    #[test]
    fn a_folder_changes_its_capital_with_its_notes_in_it() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        if !ignores_case(&dir) {
            return;
        }
        let (from, to) = (dir.path().join("work"), dir.path().join("Work"));
        fs::create_dir(&from).expect("the folder");
        fs::write(from.join("plan.md"), "plan").expect("a note in it");
        assert!(respelled(&from, &to, same_entry));
        move_entry(&from, &to, true).expect("the rename");
        assert_eq!(names(dir.path()), ["Work"]);
        assert_eq!(fs::read_to_string(to.join("plan.md")).expect("the note"), "plan");
    }
    #[cfg(unix)]
    #[test]
    fn a_name_composed_another_way_is_the_same_note() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        if !ignores_case(&dir) {
            return;
        }
        let decomposed = dir.path().join("U\u{308}bersicht.md");
        let composed = dir.path().join("\u{dc}bersicht.md");
        fs::write(&decomposed, "overview").expect("the note");
        assert!(respelled(&decomposed, &composed, same_entry));
        move_entry(&decomposed, &composed, true).expect("the rename");
        assert_eq!(names(dir.path()).len(), 1);
        assert_eq!(fs::read_to_string(&composed).expect("the note"), "overview");
    }
    #[test]
    fn a_pdf_moved_alone_keeps_the_highlights_that_came_ahead_of_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = dir.path().join("A.pdf");
        let now = dir.path().join("B.pdf");
        fs::write(&was, "%PDF").expect("the PDF");
        fs::write(dir.path().join("B.pdf.highlights.json"), "{}").expect("its highlights");
        super::renamed(&was, &now, false, true).expect("the move");
        assert!(now.exists());
        assert_eq!(
            fs::read_to_string(dir.path().join("B.pdf.highlights.json")).expect("highlights"),
            "{}"
        );
    }
    #[test]
    fn a_file_moved_alone_takes_only_what_sync_does_not_carry() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let pdf = dir.path().join("A.pdf");
        fs::write(&pdf, "%PDF").expect("the PDF");
        fs::write(dir.path().join("A.pdf.highlights.json"), "{}").expect("its highlights");
        let note = dir.path().join("Lecture.pages");
        fs::write(&note, "{}").expect("the notebook");
        fs::write(dir.path().join("Lecture.pages.pdf"), "%PDF").expect("its paper");
        fs::write(dir.path().join("Lecture.pages.pdf.highlights.json"), "{}")
            .expect("the paper's highlights");
        super::renamed(&pdf, &dir.path().join("B.pdf"), false, true).expect("the PDF");
        super::renamed(&note, &dir.path().join("Week.pages"), false, true).expect("the note");
        assert!(dir.path().join("A.pdf.highlights.json").exists());
        assert!(!dir.path().join("B.pdf.highlights.json").exists());
        assert!(!dir.path().join("Lecture.pages.pdf").exists());
        assert!(dir.path().join("Week.pages.pdf").exists());
        assert!(dir.path().join("Lecture.pages.pdf.highlights.json").exists());
        assert!(!dir.path().join("Week.pages.pdf.highlights.json").exists());
    }
    #[test]
    fn a_file_moved_by_hand_takes_what_it_holds() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let pdf = dir.path().join("A.pdf");
        fs::write(&pdf, "%PDF").expect("the PDF");
        fs::write(dir.path().join("A.pdf.highlights.json"), "{}").expect("its highlights");
        super::renamed(&pdf, &dir.path().join("B.pdf"), false, false).expect("the move");
        assert!(!dir.path().join("A.pdf.highlights.json").exists());
        assert!(dir.path().join("B.pdf.highlights.json").exists());
    }
    #[test]
    fn a_page_note_is_refused_over_a_pdf_of_its_paper_name_however_it_moves() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = dir.path().join("X.pages");
        fs::write(&was, "{}").expect("the notebook");
        fs::write(dir.path().join("Y.pages.pdf"), "%PDF").expect("somebody's own PDF");
        for alone in [false, true] {
            assert!(super::renamed(&was, &dir.path().join("Y.pages"), false, alone).is_err());
            assert!(was.exists());
        }
    }
    #[test]
    fn a_device_name_is_never_given_to_a_note_or_a_folder() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Plan.md");
        std::fs::write(&note, "words").expect("a note");
        for name in ["nul.md", "CON .md", "COM¹.md", "conin$.md"] {
            assert!(renamed(&note, &dir.path().join(name), false, false).is_err(), "{name}");
            assert!(copied(&note, &dir.path().join(name)).is_err(), "{name}");
        }
        assert!(note.exists(), "left where it was");
        assert!(folder_made(&dir.path().join("Work/NUL/Notes")).is_err());
        assert!(!dir.path().join("Work").exists(), "nothing made on the way");
        folder_made(&dir.path().join("Work/Notes")).expect("an ordinary folder");
        let arrived = dir.path().join("aux.md");
        std::fs::write(&arrived, "kept").expect("a note from elsewhere");
        renamed(&arrived, &dir.path().join("Work/aux.md"), false, false).expect("moved");
        assert_eq!(std::fs::read_to_string(dir.path().join("Work/aux.md")).expect("there"), "kept");
    }
}
