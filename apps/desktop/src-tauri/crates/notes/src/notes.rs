use std::borrow::Cow;
use std::fs;
use std::io::{Read as _, Seek as _, SeekFrom, Write as _};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};
use tauri::ipc::Request;
use tauri::AppHandle;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub mod icloud;

use orden_base::carry::{
    copy_whole, into_itself, move_whole, remove_empty, rename_unsettled, respell, settled,
};
use orden_base::clock;
use orden_base::gone::{is_gone, leads_nowhere, says_gone};
use orden_base::mark::{look, FileMark, Looked};
use orden_base::paths::{
    at_most, below, below_spaces, cannot, chosen, claimed_as, copy_held, drop_held, if_there,
    in_spaces, is_pages, is_pdf, lands_free, made, made_new, move_with, named_for_every_machine,
    openable, opened_file, opened_to_pour, own_path, paper_in_the_way, parts_between, picked_write,
    pour_into, replace_if, same_entry, slashed, spaces_dir, within_reach, write_atomically,
    write_in_place, Put,
};
use orden_base::trees::trees_of;
use sha2::{Digest as _, Sha256};

use crate::aside::{aside_of, back_at, kept_aside};
use crate::encoding::{rewritten, words_in};
use crate::space_watch::ignored;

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
    words_in(&bytes).ok_or_else(|| cannot("read", target, &NOT_TEXT))
}
const NOT_TEXT: &str = "it is not text";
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
    orden_base::lane::off_the_runtime(move || looked_in(&app, &path)).await
}
pub(crate) fn looked_in(app: &AppHandle, path: &str) -> Result<Look, String> {
    let target = openable(app, path)?;
    #[cfg(target_os = "macos")]
    if icloud::fetched(app, &target).is_err() {
        return Ok(unopened(&target));
    }
    Ok(looked(&target))
}
#[tauri::command]
pub async fn put_back_note(app: AppHandle, path: String) -> Result<(), String> {
    trees_of(&app, &[&path]).held_off(move || back_at(&in_spaces(&app, &path)?)).await
}
pub fn looked(target: &Path) -> Look {
    looked_as(target, held)
}
fn looked_as(target: &Path, identity: Identity) -> Look {
    let Ok((bytes, token)) = read_at(target, identity) else {
        return unopened(target);
    };
    let token = Some(token);
    match bytes.as_deref().and_then(words_in) {
        Some(text) => Look::Text { text, token },
        None => Look::Unread { token },
    }
}
fn unopened(target: &Path) -> Look {
    if there_or_unsure(target) {
        Look::Unread { token: None }
    } else {
        Look::Gone
    }
}
fn holding(target: &Path, bytes: &[u8], identity: Identity) -> Look {
    let Ok(file) = opened_file(target) else { return unopened(target) };
    Look::Unread { token: Some(token_of(&held_by(&file, identity), &Sha256::digest(bytes))) }
}
fn token_of(Held(id): &Held, contents: &impl std::fmt::LowerHex) -> String {
    format!("{:x}.{contents:x}", Sha256::digest(id))
}
fn held_by(file: &fs::File, identity: Identity) -> Held {
    identity(file).unwrap_or_default()
}
pub fn read_at(target: &Path, identity: Identity) -> std::io::Result<Tokened> {
    let mut file = opened_file(target)?;
    let id = held_by(&file, identity);
    tokened(&mut file, &id)
}
pub type Tokened = (Option<Vec<u8>>, String);
fn tokened(file: &mut fs::File, id: &Held) -> std::io::Result<Tokened> {
    let size = file.metadata()?.len().min(MOST_NOTE_BYTES + 1);
    let mut bytes = Vec::with_capacity(usize::try_from(size).unwrap_or_default());
    (&mut *file).take(MOST_NOTE_BYTES + 1).read_to_end(&mut bytes)?;
    let mut hash = Sha256::new_with_prefix(&bytes);
    let whole = std::io::copy(file, &mut hash)? == 0
        && u64::try_from(bytes.len()).is_ok_and(|len| len <= MOST_NOTE_BYTES);
    Ok((whole.then_some(bytes), token_of(id, &hash.finalize())))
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
    match rename_unsettled(target, &aside) {
        Err(error) if says_gone(target, &error) => return Ok(None),
        Err(_) if kept_aside(target) => return Ok(None),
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
impl Was {
    fn stands_in(&self, now: &Look) -> bool {
        match (self, now) {
            (Self::Nothing(Nothing::None), Look::Gone) => true,
            (
                Self::Read { token },
                Look::Text { token: now, .. } | Look::Unread { token: now, .. },
            ) => token.is_some() && token == now,
            _ => false,
        }
    }
}
#[derive(Debug, PartialEq, Eq)]
pub enum Wrote<T = Look> {
    Landed(T),
    Changed,
}
impl<T> Wrote<T> {
    pub fn map<U>(self, told: impl FnOnce(T) -> U) -> Wrote<U> {
        match self {
            Self::Landed(one) => Wrote::Landed(told(one)),
            Self::Changed => Wrote::Changed,
        }
    }
}
fn landed_if(landed: bool, target: &Path, bytes: &[u8], identity: Identity) -> Wrote {
    if landed {
        Wrote::Landed(holding(target, bytes, identity))
    } else {
        Wrote::Changed
    }
}
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
pub struct Took<T = String> {
    pub took: Option<bool>,
    pub now: Look,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub made: Option<T>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<String>,
}
pub fn answered<T>(
    target: &Path,
    was: Option<&Was>,
    said: Result<Wrote<(Look, Option<T>)>, String>,
) -> Took<T> {
    let why = match said {
        Ok(Wrote::Landed((now, made))) => return Took { took: Some(true), now, made, why: None },
        Ok(Wrote::Changed) => None,
        Err(why) => Some(why),
    };
    let now = looked(target);
    let left = why.is_none() || was.is_some_and(|was| was.stands_in(&now));
    Took { took: left.then_some(false), now, made: None, why }
}
pub fn answered_over(target: &Path, was: &Was, said: Result<Wrote, String>) -> Took {
    answered(target, Some(was), said.map(|wrote| wrote.map(|now| (now, None))))
}
#[derive(serde::Deserialize)]
#[serde(untagged)]
pub enum Over {
    Fresh { fresh: String, taken: Option<Taken> },
    Was(Was),
}
#[tauri::command]
pub async fn write_note(
    app: AppHandle,
    path: String,
    content: String,
    arrived: Option<bool>,
    was: Over,
) -> Result<Took, String> {
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Took, String> {
            let target = chosen(&app, &path)?;
            let was = match was {
                Over::Was(was) => was,
                Over::Fresh { fresh, taken } => {
                    let top = chosen(&app, &fresh)?;
                    return Ok(fresh_answered(&target, &top, content.as_bytes(), taken));
                }
            };
            Ok(note_asked(&spaces_dir(&app)?, &target, &content, may_arrive(arrived), &was))
        })
        .await
}
pub(crate) fn note_asked(
    spaces: &Path,
    target: &Path,
    content: &str,
    arrived: bool,
    was: &Was,
) -> Took {
    let judged =
        if arrived || below(spaces, target).is_none() { Ok(()) } else { new_names_judged(target) };
    let said = judged.and_then(|()| written_if(spaces, target, content, was, held));
    answered_over(target, was, said)
}
pub fn fresh_answered(target: &Path, top: &Path, bytes: &[u8], taken: Option<Taken>) -> Took {
    let said = fresh_written(target, top, bytes, taken.unwrap_or_default()).map(|made| {
        made.map_or(Wrote::Changed, |made| {
            Wrote::Landed((holding(&top.with_file_name(&made), bytes, held), Some(made)))
        })
    });
    answered(target, None, said)
}
pub fn written_if(
    spaces: &Path,
    target: &Path,
    content: &str,
    was: &Was,
    identity: Identity,
) -> Result<Wrote, String> {
    let new = content.as_bytes();
    let link = || fs::symlink_metadata(target).is_ok_and(|meta| meta.is_symlink());
    let shape = |read: Option<&[u8]>| {
        let same_kind = read.and_then(|read| rewritten(read, content)).map(Cow::Owned);
        same_kind.or_else(|| link().then_some(Cow::Borrowed(new)))
    };
    let unfit = || {
        aside_unless_gone(spaces, target)?;
        Ok(landed_if(made_new(target, new)?, target, new, identity))
    };
    written_over(target, was, identity, new, shape, unfit)
}
fn written_over<'a>(
    target: &Path,
    was: &Was,
    identity: Identity,
    new: &[u8],
    shape: impl FnOnce(Option<&[u8]>) -> Option<Cow<'a, [u8]>>,
    unfit: impl FnOnce() -> Result<Wrote, String>,
) -> Result<Wrote, String> {
    let token = match was {
        Was::Nothing(Nothing::None) if kept_aside(target) => return Ok(Wrote::Changed),
        Was::Nothing(Nothing::None) => {
            return Ok(landed_if(made_new(target, new)?, target, new, identity));
        }
        Was::Read { token: None } => return Ok(Wrote::Changed),
        Was::Read { token: Some(token) } => token,
    };
    let pourable = opened_to_pour(target);
    let pours = pourable.is_some();
    let opened = pourable.map_or_else(|| opened_file(target), Ok);
    let Some(Seen { file, id, bytes }) = seen(target, token, opened, identity)? else {
        return Ok(Wrote::Changed);
    };
    let Some(body) = shape(bytes.as_deref()) else {
        drop(file);
        return unfit();
    };
    let still = || names(target, &id, identity);
    let put = if let Some(old) = bytes.as_deref().filter(|_| pours) {
        pour_into(target, file, old, &body, still)?
    } else {
        drop(file);
        let as_read = || matches!(seen(target, token, opened_file(target), identity), Ok(Some(_)));
        replace_if(target, &body, as_read)?
    };
    let landed = put == Put::Replaced || (put == Put::InPlace && still());
    Ok(landed_if(landed, target, &body, identity))
}
fn aside_unless_gone(spaces: &Path, target: &Path) -> Result<(), String> {
    crate::trash::set_aside(spaces, target).or_else(|refused| {
        if is_gone(target) {
            return Ok(());
        }
        Err(refused)
    })
}
#[derive(serde::Deserialize)]
struct Written {
    path: String,
    was: Over,
}
#[tauri::command]
pub async fn write_bytes(app: AppHandle, request: Request<'_>) -> Result<Took, String> {
    let (Written { path, was }, bytes) =
        orden_base::sent::raw_sent::<Written>(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    trees_of(&app, &[&path])
        .held_off(move || -> Result<Took, String> {
            let target = chosen(&app, &path)?;
            let was = match was {
                Over::Was(was) => was,
                Over::Fresh { fresh, taken } => {
                    let top = chosen(&app, &fresh)?;
                    let answer = fresh_answered(&target, &top, &bytes, taken);
                    if let Some(folder) = folder_begun(&top, &answer) {
                        within_reach(&app, &folder);
                    }
                    return Ok(answer);
                }
            };
            Ok(answered_over(&target, &was, bytes_over(&target, &bytes, &was, held)))
        })
        .await
}
fn folder_begun(top: &Path, answer: &Took) -> Option<PathBuf> {
    let (name, _) = answer.made.as_ref()?.split_once('/')?;
    Some(top.with_file_name(name))
}
#[derive(serde::Deserialize)]
struct Named {
    path: String,
}
#[tauri::command]
pub async fn write_own(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (Named { path }, bytes) =
        orden_base::sent::raw_sent::<Named>(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    trees_of(&app, &[&path])
        .held_off(move || write_file(&own_path(&app, &path)?, &path, &bytes))
        .await
}
#[derive(serde::Deserialize)]
struct LandedOn {
    path: String,
    was: Option<Stood>,
    whole: bool,
}
#[derive(serde::Deserialize)]
pub struct Stood {
    length: u64,
    end: Vec<u8>,
}
#[tauri::command]
pub async fn land_own(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let (LandedOn { path, was, whole }, bytes) =
        orden_base::sent::raw_sent::<LandedOn>(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    trees_of(&app, &[&path])
        .held_off(move || own_landed(&own_path(&app, &path)?, was.as_ref(), whole, &bytes))
        .await
}
fn own_landed(
    target: &Path,
    was: Option<&Stood>,
    whole: bool,
    bytes: &[u8],
) -> Result<bool, String> {
    let failed = |error: std::io::Error| cannot("save", target, &error);
    let in_use = || cannot("open", target, &"it is in use");
    let mut file =
        if is_gone(target) { None } else { Some(opened_to_pour(target).ok_or_else(in_use)?) };
    let stands = match (was, file.as_mut()) {
        (None, None) => true,
        (Some(was), Some(file)) => ends_so(file, was).map_err(failed)?,
        _ => false,
    };
    if !stands || bytes.is_empty() {
        return Ok(stands);
    }
    let Some(mut file) = file.filter(|_| !whole) else {
        return write_atomically(target, bytes).map(|()| true);
    };
    let added = file.write_all(bytes).and_then(|()| file.sync_all());
    added.map(|()| true).map_err(|error| {
        let _ = file.set_len(was.map_or(0, |was| was.length));
        failed(error)
    })
}
fn ends_so(file: &mut fs::File, was: &Stood) -> std::io::Result<bool> {
    if file.metadata()?.len() != was.length {
        return Ok(false);
    }
    let mut end = Vec::new();
    file.seek(SeekFrom::Start(was.length.saturating_sub(was.end.len() as u64)))?;
    file.read_to_end(&mut end)?;
    Ok(end == was.end)
}
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
pub struct Rewrote {
    size: usize,
    reads_as_sent: bool,
}
#[tauri::command]
pub async fn rewrite_own(
    app: AppHandle,
    from: String,
    to: String,
    content: String,
) -> Result<Option<Rewrote>, String> {
    trees_of(&app, &[&from, &to])
        .held_beside(move || {
            own_rewritten(&own_path(&app, &from)?, &own_path(&app, &to)?, &content)
        })
        .await
}
fn own_rewritten(from: &Path, to: &Path, content: &str) -> Result<Option<Rewrote>, String> {
    let read = at_most(from, MOST_NOTE_BYTES)?;
    let Some(bytes) = read.and_then(|read| rewritten(&read, content)) else { return Ok(None) };
    write_atomically(to, &bytes)?;
    let readable = u64::try_from(bytes.len()).is_ok_and(|size| size <= MOST_NOTE_BYTES);
    let reads_as_sent = readable && words_in(&bytes).is_some_and(|words| words == content);
    Ok(Some(Rewrote { size: bytes.len(), reads_as_sent }))
}
#[tauri::command]
pub async fn write_picked(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (Named { path }, bytes) =
        orden_base::sent::raw_sent::<Named>(request.headers(), request.body())?;
    let bytes = bytes.into_owned();
    trees_of(&app, &[&path])
        .held_off(move || picked_write(&app, &chosen(&app, &path)?, &bytes))
        .await
}
pub fn bytes_over(
    target: &Path,
    bytes: &[u8],
    was: &Was,
    identity: Identity,
) -> Result<Wrote, String> {
    let shape = |_: Option<&[u8]>| Some(Cow::Borrowed(bytes));
    written_over(target, was, identity, bytes, shape, || Ok(Wrote::Changed))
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
            let _ = remove_empty(&top);
        }
        inside?
    };
    Ok(made.map(|made| slashed(below(folder, &made).unwrap_or(&made))))
}
fn write_file(target: &Path, shown: &str, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or_else(|| format!("{shown} has no folder to write into"))?;
    made(parent)?;
    write_in_place(target, bytes)
}
#[tauri::command]
pub async fn delete_note(app: AppHandle, path: String, was: Was) -> Result<Took, String> {
    trees_of(&app, &[&path])
        .held_off(move || below_spaces(&app, &path).map(|target| deleted(&target, &was)))
        .await
}
pub(crate) fn deleted(target: &Path, was: &Was) -> Took {
    let said = match fs::symlink_metadata(target) {
        Err(error) if *was == Was::Nothing(Nothing::None) && says_gone(target, &error) => {
            stays_gone(target, Err(error))
                .map(Wrote::Landed)
                .map_err(|error| cannot("delete", target, &error))
        }
        _ => removed_if(target, was, held),
    };
    answered_over(target, was, said.map(|wrote| wrote.map(|()| Look::Gone)))
}
pub(crate) fn stays_gone(target: &Path, removed: std::io::Result<()>) -> std::io::Result<()> {
    match removed {
        Err(error) if !says_gone(target, &error) => Err(error),
        _ => settled(target),
    }
}
#[tauri::command]
pub async fn delete_own(app: AppHandle, path: String) -> Result<(), String> {
    trees_of(&app, &[&path])
        .held_beside(move || -> Result<(), String> {
            let own = own_path(&app, &path)?;
            stays_gone(&own, orden_base::kept::delete_own_file(&own))
                .map_err(|error| cannot("delete", &own, &error))
        })
        .await
}
pub fn removed_if(target: &Path, was: &Was, identity: Identity) -> Result<Wrote<()>, String> {
    let Some(aside) = taken_as_read(target, was, identity)? else {
        return Ok(Wrote::Changed);
    };
    orden_base::kept::delete_own_file(&aside)
        .map_err(|error| put_back(&aside, target, &cannot("delete", target, &error)))?;
    drop_held(target);
    settled(target).map(Wrote::Landed).map_err(|error| cannot("delete", target, &error))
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
            let source = below_spaces(&app, &from)?;
            let target = below_spaces(&app, &to)?;
            renamed_as(
                &spaces_dir(&app)?,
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
    renamed_as(Path::new(""), source, target, hold, alone, false)
}
pub(crate) fn renamed_as(
    base: &Path,
    source: &Path,
    target: &Path,
    hold: bool,
    alone: bool,
    arrived: bool,
) -> Result<(), String> {
    let respelling = respelled(source, target, same_entry);
    if !arrived {
        if source.file_name() != target.file_name() {
            named_for_every_machine(target)?;
        }
        target.parent().map_or(Ok(()), new_names_judged)?;
    }
    let holding = hold && is_pdf(target) && source.parent() == target.parent();
    let none = source.is_dir() || is_gone(source);
    let parts = if none { Vec::new() } else { parts_between(source, target, alone) };
    let free = |(own, lying): &(PathBuf, PathBuf)| lands_free(own, lying, false).unwrap_or(false);
    let left = is_pages(source) && is_pages(target) && !none && parts.iter().all(free);
    if let Some(there) = paper_in_the_way(source, target, same_entry).filter(|_| !holding && !left)
    {
        return Err(format!("{} is already there", there.display()));
    }
    if respelling {
        for (own, now) in parts.iter().filter(|(own, now)| same_entry(own, now)) {
            respell(own, now)?;
        }
        respell(source, target)?;
    } else {
        room_at(target)?;
        for (_, lying) in parts.iter().filter(|(own, _)| is_gone(own)) {
            orden_base::kept::delete_own_file(lying)
                .map_err(|error| cannot("rename", source, &error))?;
        }
        move_with(&parts, source, target, "rename")?;
    }
    crate::trash::folder_moved(base, source, target);
    Ok(())
}
pub(crate) fn respelled(source: &Path, target: &Path, same: impl Fn(&Path, &Path) -> bool) -> bool {
    source != target && source.parent() == target.parent() && same(source, target)
}
pub(crate) fn move_entry(source: &Path, target: &Path, respelling: bool) -> Result<(), String> {
    if respelling {
        return respell(source, target);
    }
    room_at(target)?;
    move_whole(source, target, "rename")
}
fn room_at(target: &Path) -> Result<(), String> {
    if there_or_unsure(target) {
        return Err("something already lives there".into());
    }
    target.parent().map_or(Ok(()), made)
}
#[tauri::command]
pub async fn copy_path(app: AppHandle, from: String, to: String) -> Result<(), String> {
    trees_of(&app, &[&from, &to])
        .held_off(move || -> Result<(), String> {
            let source = in_spaces(&app, &from)?;
            let target = below_spaces(&app, &to)?;
            copied(&source, &target)
        })
        .await
}
pub(crate) fn copied(source: &Path, target: &Path) -> Result<(), String> {
    named_for_every_machine(target)?;
    target.parent().map_or(Ok(()), new_names_judged)?;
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
            let target = chosen(&app, &path)?;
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
            fresh_folder_at(&in_spaces(&app, &path)?).map(|made| made.display().to_string())
        })
        .await
}
pub fn fresh_folder_at(wanted: &Path) -> Result<PathBuf, String> {
    named_for_every_machine(wanted)?;
    orden_base::paths::claimed(wanted, None, |_| false)
}
pub(crate) fn folder_made(target: &Path) -> Result<(), String> {
    new_names_judged(target)?;
    made(target)
}
fn new_names_judged(target: &Path) -> Result<(), String> {
    target.ancestors().take_while(|one| !one.exists()).try_for_each(named_for_every_machine)
}
#[tauri::command]
pub async fn delete_folder(app: AppHandle, path: String) -> Result<(), String> {
    let (trees, base) = (trees_of(&app, &[&path]), spaces_dir(&app)?);
    let target = move || own_path(&app, &path);
    crate::trash::folder_deleted(trees, base, target).await
}
#[tauri::command]
pub async fn remove_empty_folder(
    app: AppHandle,
    path: String,
) -> Result<Option<&'static str>, String> {
    trees_of(&app, &[&path]).held_off(move || emptied(&below_spaces(&app, &path)?)).await
}
pub(crate) fn emptied(target: &Path) -> Result<Option<&'static str>, String> {
    match stays_gone(target, remove_empty(target)) {
        Err(error) if error.kind() == std::io::ErrorKind::DirectoryNotEmpty => Ok(Some("filled")),
        Err(_) if fs::symlink_metadata(target).is_ok_and(|there| !there.is_dir()) => Ok(None),
        done => done.map(|()| None).map_err(|error| cannot("delete", target, &error)),
    }
}
#[derive(Clone, PartialEq, Eq, serde::Serialize)]
pub struct Stamp {
    pub modified: u64,
    pub created: u64,
    pub len: u64,
    pub mark: FileMark,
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
    orden_base::paths::stamped(target, times).map_err(|error| cannot("stamp", target, &error))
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
#[tauri::command(async)]
pub fn gone_from(app: AppHandle, path: String, names: Vec<String>) -> Result<Vec<String>, String> {
    Ok(gone_in(&openable(&app, &path)?, &names))
}
#[derive(serde::Serialize)]
pub struct InFolder {
    name: String,
    size: u64,
    mtime: u64,
    hidden: bool,
}
#[tauri::command(async)]
pub fn unshown_in(app: AppHandle, path: String) -> Result<Vec<InFolder>, String> {
    let folder = openable(&app, &path)?;
    unshown_of(&folder).map_err(|error| cannot("list", &folder, &error))
}
fn copied_picture(name: &str) -> bool {
    let stem = name.split_once('.').map_or(name, |(stem, _)| stem);
    stem.len() == 64 && stem.bytes().all(|one| one.is_ascii_hexdigit())
}
fn unshown_of(folder: &Path) -> std::io::Result<Vec<InFolder>> {
    let mut files = Vec::new();
    let listed = match fs::read_dir(folder) {
        Err(error) if leads_nowhere(&error) => return Ok(files),
        listed => listed?,
    };
    for entry in listed {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else { continue };
        let hidden = ignored(&name);
        if !hidden && !copied_picture(&name) {
            continue;
        }
        let looked = if_there(&entry.path(), fs::symlink_metadata(entry.path()))?;
        if let Some(meta) = looked.filter(fs::Metadata::is_file) {
            let mtime = clock::of(meta.modified().ok());
            files.push(InFolder { name, size: meta.len(), mtime, hidden });
        }
    }
    Ok(files)
}
pub(crate) fn gone_in(folder: &Path, names: &[String]) -> Vec<String> {
    let gone = orden_base::gone::gone_from(folder, names);
    gone.into_iter().filter(|name| !kept_aside(&folder.join(name))).cloned().collect()
}
pub(crate) fn there_or_unsure(target: &Path) -> bool {
    !is_gone(target) || kept_aside(target)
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
    let looked = if_there(target, look(target));
    let looked = looked.map_err(|error| cannot("read", target, &error))?;
    let Some(Looked { meta: data, mark }) = looked else { return Ok(None) };
    Ok(data.is_file().then(|| Stamp {
        modified: clock::of(data.modified().ok()),
        created: clock::of(data.created().ok()),
        len: data.len(),
        mark,
    }))
}
#[cfg(test)]
mod tests {
    use super::{copied, folder_made, move_entry, renamed, respelled, Stamp};
    use std::fs;
    use std::path::Path;

    #[test]
    fn a_read_goes_through_while_its_space_is_held() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Alpha").join("read.md");
        fs::create_dir_all(note.parent().expect("a folder")).expect("a space");
        orden_base::paths::put(&note, "words").expect("a note");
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
            super::Look::Text { token, .. } | super::Look::Unread { token, .. } => {
                super::Was::Read { token }
            }
            super::Look::Gone => super::Was::Read { token: None },
        }
    }
    fn landed(wrote: super::Wrote, at: &Path, identity: super::Identity) -> bool {
        let super::Wrote::Landed(now) = wrote else { return false };
        assert!(read_as(at, identity).stands_in(&now), "{now:?} is not what is there");
        true
    }
    #[test]
    fn a_file_whose_identity_cannot_be_had_is_known_by_its_bytes_alone() {
        use super::Wrote;
        let none: super::Identity = |_| None;
        let dir = tempfile::tempdir().expect("a temp folder");
        let file = |name: &str, bytes: &[u8]| {
            let at = dir.path().join(name);
            orden_base::paths::put(&at, bytes).expect("a file");
            at
        };
        let (a, b, c) = (file("a.md", b"words"), file("b.md", b"words"), file("c.md", b"words"));
        let odd = file("d.md", &[0x80]);
        assert!(matches!(read_as(&odd, none), super::Was::Read { token: Some(_) }));
        assert_eq!(read_as(&a, none), read_as(&b, none));
        let write = |at: &Path, was: &super::Was| {
            super::written_if(dir.path(), at, "mine", was, none).map(|now| landed(now, at, none))
        };
        let was = read_as(&a, none);
        orden_base::paths::put(&a, "wordz").expect("one byte changed in place");
        assert_eq!(write(&a, &was), Ok(false));
        assert_eq!(super::removed_if(&a, &was, none), Ok(Wrote::Changed));
        assert_eq!(fs::read(&a).expect("left"), b"wordz");
        assert_eq!(write(&b, &read_as(&c, none)), Ok(true));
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
            if one.file_name().to_string_lossy().ends_with(".orden-aside") {
                orden_base::paths::put(one.path(), "never read").expect("bytes nobody read");
            }
        }
    }
    fn taken_from_under(meddler: super::Identity, bin: bool) -> tempfile::TempDir {
        use super::Wrote;
        let dir = tempfile::tempdir().expect("a temp folder");
        HERE.with(|here| *here.borrow_mut() = dir.path().to_path_buf());
        let note = dir.path().join("a.md");
        orden_base::paths::put(&note, "words").expect("a note");
        LOOKS.with(|looks| looks.set(0));
        let was = read_as(&note, meddler);
        LOOKS.with(|looks| looks.set(0));
        let changed = if bin {
            let (base, kind) = (dir.path(), "note".to_owned());
            let binned = crate::trash::binned(base, &note, kind, false, false, Some(&was), meddler);
            matches!(binned, Ok(Wrote::Changed))
        } else {
            super::removed_if(&note, &was, meddler) == Ok(Wrote::Changed)
        };
        assert!(changed, "bin {bin}");
        dir
    }
    #[test]
    fn a_delete_or_bin_puts_back_what_it_took_unless_it_is_every_byte_of_the_file_read() {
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
                let dir = taken_from_under(meddler, bin);
                assert!(dir.path().join("a.md").is_file(), "meddler {at}, bin {bin}");
                let left = fs::read_dir(dir.path()).expect("the folder").count();
                assert_eq!(left, 1, "meddler {at}, bin {bin}: no hidden file, no bin");
            }
        }
    }
    #[test]
    fn a_remove_that_fails_names_the_note_and_not_the_hidden_name_it_was_held_under() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (aside, note) = (dir.path().join(".a.md.orden-aside"), dir.path().join("a.md"));
        orden_base::paths::put(&aside, "words").expect("a note held aside");
        orden_base::paths::put(&note, "theirs").expect("a new file at the name");
        let said = super::put_back(&aside, &note, &super::cannot("delete", &aside, &"busy"));
        assert_eq!(said, super::cannot("delete", &note, &"busy"));
        assert_eq!(fs::read(dir.path().join("a 2.md")).expect("the note, visible"), b"words");
    }
    #[test]
    fn a_take_that_does_not_match_and_finds_its_name_taken_puts_the_file_beside_it() {
        let meddler: super::Identity = |_| {
            let at = look();
            if at == 1 {
                let here = HERE.with(|here| here.borrow().clone());
                orden_base::paths::put(here.join("a.md"), "theirs")
                    .expect("a new file at the name");
            }
            Some(super::Held(if at == 0 { "read" } else { "another" }.to_owned()))
        };
        for bin in [false, true] {
            let dir = taken_from_under(meddler, bin);
            let theirs = fs::read(dir.path().join("a.md")).expect("the new file");
            assert_eq!(theirs, b"theirs", "bin {bin}");
            let beside = fs::read(dir.path().join("a 2.md")).expect("the taken file, visible");
            assert_eq!(beside, b"words", "bin {bin}");
            let left = fs::read_dir(dir.path()).expect("the folder").count();
            assert_eq!(left, 2, "bin {bin}: no hidden file, no bin");
        }
    }
    #[test]
    fn each_way_in_hands_its_was_on() {
        use super::{Over, Was};
        use orden_base::Held as _;
        let mut headers = tauri::http::HeaderMap::new();
        let args = r#"{"path":"/a.png","was":"none"}"#;
        headers.insert(orden_base::sent::ARGS_HEADER, args.parse().expect("a header"));
        let body = tauri::ipc::InvokeBody::Raw(PNG.to_vec());
        let (super::Written { was, .. }, _) =
            orden_base::sent::raw_sent::<super::Written>(&headers, &body).expect("understood");
        assert!(matches!(was, Over::Was(Was::Nothing(super::Nothing::None))));
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("a.md");
        orden_base::paths::put(&note, "words").expect("a note");
        let nothing = Was::Nothing(super::Nothing::None);
        assert_eq!(super::deleted(&note, &nothing).took, Some(false));
        assert!(note.exists());
        orden_base::kept::delete_own_file(&note).expect("another program");
        assert_eq!(super::deleted(&note, &nothing).took, Some(true));
        let broken = (dir.path().to_path_buf(), if cfg!(windows) { 1117 } else { 5 });
        orden_base::carry::UNFLUSHED.held().push(broken);
        let refused = super::deleted(&note, &nothing);
        assert!(refused.took == Some(false) && refused.why.is_some(), "{refused:?}");
        assert!(super::emptied(&note).is_err());
        assert!(crate::trash::gone_from(dir.path(), &note).is_err());
    }
    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff];
    fn path(dir: &tempfile::TempDir, name: &str) -> String {
        dir.path().join(name).to_string_lossy().to_string()
    }
    fn write_bytes(path: &str) -> Result<(), String> {
        super::write_file(Path::new(path), path, PNG)
    }
    fn write_note(path: String, content: String) -> Result<(), String> {
        let target = Path::new(&path);
        let was = match fs::symlink_metadata(target) {
            Ok(_) => read_as(target, super::held),
            Err(_) => super::Was::Nothing(super::Nothing::None),
        };
        let spaces = target.parent().expect("a folder");
        let wrote = super::written_if(spaces, target, &content, &was, super::held)?;
        landed(wrote, target, super::held).then_some(()).ok_or_else(|| "changed".to_string())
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
        orden_base::paths::put(&target, [0xff, 0x00, b'x']).expect("a file that is not words");
        write_note(target.clone(), "new\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"new\n");
        let kept = set_aside(&dir);
        assert_eq!(kept.len(), 1, "{kept:?}");
        assert_eq!(fs::read(&kept[0]).expect("the old bytes"), [0xff, 0x00, b'x']);
        let manifest = dir.path().join(orden_base::paths::TRASH).join("manifest.json");
        assert!(fs::read_to_string(manifest).expect("the manifest").contains("note.md"));
    }
    #[test]
    fn a_save_over_a_note_too_large_to_read_keeps_it_in_recently_deleted() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "huge.md");
        orden_base::paths::draft_file(&target)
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
        orden_base::paths::put(path(&dir, "words.md"), "old words\n").expect("a note");
        orden_base::paths::put(path(&dir, "empty.md"), "").expect("an empty note");
        for name in ["words.md", "empty.md", "none.md"] {
            write_note(path(&dir, name), "new\n".to_string()).expect("the write to land");
            assert_eq!(fs::read(path(&dir, name)).expect("the file back"), b"new\n");
        }
        assert!(!dir.path().join(orden_base::paths::TRASH).exists());
    }
    #[test]
    fn a_save_that_cannot_set_the_old_file_aside_writes_nothing() {
        let dir = tempfile::tempdir().expect("a temp folder");
        orden_base::paths::put(dir.path().join(orden_base::paths::TRASH), "")
            .expect("a trash that cannot hold");
        let target = path(&dir, "note.md");
        orden_base::paths::put(&target, [0xff, b'x']).expect("a file that is not words");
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
        orden_base::paths::put(&target, b"\xEF\xBB\xBFold\n").expect("a marked note");
        write_note(target.clone(), "new\n".to_string()).expect("the write to land");
        assert_eq!(fs::read(&target).expect("the file back"), b"\xEF\xBB\xBFnew\n");
        assert!(set_aside(&dir).is_empty());
    }
    #[test]
    fn a_note_keeps_its_encoding_until_it_says_what_that_cannot_and_then_is_set_aside_once() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "old.md");
        orden_base::paths::put(&target, b"Caf\xe9\r\n").expect("a windows-1252 file");
        let at = Path::new(&target);
        let save = |words: &str| {
            let was = read_as(at, super::held);
            let wrote = super::written_if(dir.path(), at, words, &was, super::held);
            wrote.map(|wrote| landed(wrote, at, super::held))
        };
        assert_eq!(super::words_of(at).as_deref(), Ok("Caf\u{e9}\r\n"));
        assert_eq!(save("Caf\u{e9} \u{20ac}2\n"), Ok(true));
        assert_eq!(fs::read(&target).expect("the file back"), b"Caf\xe9 \x802\r\n");
        assert_eq!(save("Caf\u{e9}s\n"), Ok(true));
        assert_eq!(fs::read(&target).expect("the file back"), b"Caf\xe9s\r\n");
        assert!(set_aside(&dir).is_empty());
        for words in ["Caf\u{e9} \u{2615}\n", "Caf\u{e9}\n"] {
            assert_eq!(save(words), Ok(true));
            assert_eq!(fs::read(&target).expect("the file back"), words.as_bytes());
        }
        let kept = set_aside(&dir);
        assert_eq!(kept.len(), 1, "{kept:?}");
        assert_eq!(fs::read(&kept[0]).expect("the old bytes"), b"Caf\xe9s\r\n");
    }
    #[test]
    fn a_kept_file_is_written_anew_in_its_own_encoding_or_not_at_all() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (old, new) = (dir.path().join("k1.md"), dir.path().join("k1~2.md"));
        orden_base::paths::put(&old, b"Caf\xe9\r\n").expect("a windows-1252 note");
        assert_eq!(super::own_rewritten(&old, &new, "Caf\u{e9} \u{2615}\n"), Ok(None));
        assert!(!new.exists());
        let wrote = |size, reads_as_sent| Ok(Some(super::Rewrote { size, reads_as_sent }));
        assert_eq!(super::own_rewritten(&old, &new, "Caf\u{e9}s\n"), wrote(7, false));
        assert_eq!(super::own_rewritten(&old, &new, "Caf\u{e9}s\r\n"), wrote(7, true));
        assert_eq!(fs::read(&new).expect("the new one"), b"Caf\xe9s\r\n");
        assert_eq!(fs::read(&old).expect("the old one"), b"Caf\xe9\r\n");
    }
    #[test]
    fn an_own_file_is_added_to_only_as_it_was_read() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let at = dir.path().join(".index.0.json");
        let stood = |length, end: &[u8]| Some(super::Stood { length, end: end.to_vec() });
        let land = |was: Option<super::Stood>, whole, bytes: &[u8]| {
            super::own_landed(&at, was.as_ref(), whole, bytes)
        };
        assert_eq!(land(stood(0, b""), false, b"lost"), Ok(false));
        assert_eq!(land(None, false, b""), Ok(true));
        assert!(!at.exists());
        assert_eq!(land(None, true, b"one\n"), Ok(true));
        assert_eq!(land(None, true, b"lost"), Ok(false));
        assert_eq!(land(stood(4, b"ne\n"), false, b"two\n"), Ok(true));
        for was in [stood(4, b"ne\n"), stood(8, b"no\n")] {
            assert_eq!(land(was, false, b"lost"), Ok(false));
        }
        assert_eq!(fs::read(&at).expect("the file"), b"one\ntwo\n");
        assert_eq!(land(stood(8, b"two\n"), false, b""), Ok(true));
        assert_eq!(land(stood(8, b"two\n"), true, b"three\n"), Ok(true));
        assert_eq!(fs::read(&at).expect("the file"), b"three\n");
    }
    #[cfg(unix)]
    #[test]
    fn a_save_over_a_link_still_replaces_the_link_and_sets_nothing_aside() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let elsewhere = tempfile::tempdir().expect("another folder");
        let linked = elsewhere.path().join("raw.md");
        orden_base::paths::put(&linked, [0xff, b'x']).expect("a file that is not words");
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
        orden_base::paths::put(&from, "words").expect("the file");
        let to = dir.path().join("Con.md");
        assert!(super::renamed(&from, &to, false, false).is_err());
        assert!(!super::may_arrive(None));
        if cfg!(windows) {
            assert!(!super::may_arrive(Some(true)));
        } else {
            assert!(super::may_arrive(Some(true)));
            super::renamed_as(dir.path(), &from, &to, false, false, true)
                .expect("it arrived under that name");
            assert!(to.exists());
        }
    }
    #[test]
    fn a_path_nobody_could_look_at_is_not_gone() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let file = dir.path().join("note.md");
        assert!(!super::there_or_unsure(&file));
        orden_base::paths::put(&file, b"words").expect("the file");
        assert!(super::there_or_unsure(&file));
        assert!(
            super::there_or_unsure(&file.join("under.md")),
            "a file where a folder was says nothing of what lay in it"
        );
        assert!(
            super::there_or_unsure(&dir.path().join("x".repeat(300))),
            "a name the disk refuses was not looked for"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let shut = dir.path().join("shut");
            fs::create_dir(&shut).expect("a folder");
            fs::set_permissions(&shut, fs::Permissions::from_mode(0o000)).expect("locked");
            assert!(super::there_or_unsure(&shut.join("note.md")));
            assert!(super::stamp_of(&shut.join("note.md")).is_err());
            fs::set_permissions(&shut, fs::Permissions::from_mode(0o755)).expect("opened");
        }
        let (drive, link) = (dir.path().join("drive"), dir.path().join("link"));
        fs::create_dir(&drive).expect("a drive");
        orden_base::paths::link_to(&drive, &link);
        assert!(!super::there_or_unsure(&link.join("note.md")));
        orden_base::carry::replace(&drive, &dir.path().join("away")).expect("the drive went");
        assert!(super::there_or_unsure(&link.join("a").join("note.md")));
    }
    fn file_stamp(path: &str) -> Option<Stamp> {
        super::stamp_of(Path::new(path)).expect("a place that can be read")
    }
    #[test]
    fn a_file_renamed_out_of_sight_keeps_the_size_and_time_the_space_listed() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let root = dir.path();
        orden_base::paths::put(root.join("a.md"), "words").expect("the note");
        fs::create_dir(root.join(".trash")).expect("a folder");
        assert!(
            super::unshown_of(root).expect("the folder").is_empty(),
            "what is shown is left out"
        );
        let listed = crate::space_watch::space_files(root).expect("the space").files;
        let was: Vec<_> = listed.iter().map(|one| (one.size, one.mtime)).collect();
        orden_base::carry::replace(&root.join("a.md"), &root.join(".a.md")).expect("renamed");
        let now = super::unshown_of(root).expect("the folder");
        let now: Vec<_> = now.iter().map(|one| (one.size, one.mtime)).collect();
        assert_eq!((was.len(), now), (1, was));
        let copy = format!("{}.md", "ab".repeat(32));
        orden_base::carry::replace(&root.join(".a.md"), &root.join(&copy)).expect("renamed");
        let now = super::unshown_of(root).expect("the folder");
        assert_eq!(
            now.iter().map(|one| (&one.name, one.hidden)).collect::<Vec<_>>(),
            [(&copy, false)]
        );
        assert!(super::unshown_of(&root.join(&copy)).is_ok_and(|all| all.is_empty()));
        assert!(super::unshown_of(&root.join("assets")).is_ok_and(|all| all.is_empty()));
    }
    #[test]
    fn a_name_is_taken_by_a_file_or_a_folder_and_free_otherwise() {
        let dir = tempfile::tempdir().expect("a temp folder");
        orden_base::paths::put(dir.path().join("image.png"), PNG).expect("the picture");
        fs::create_dir(dir.path().join("assets")).expect("the folder");
        assert!(super::taken(&dir.path().join("image.png")));
        assert!(super::taken(&dir.path().join("assets")));
        assert!(!super::taken(&dir.path().join("image 2.png")));
    }
    #[test]
    fn copies_a_folder_with_what_the_list_leaves_out() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Trip");
        fs::create_dir_all(source.join("assets")).expect("the folders");
        orden_base::paths::put(source.join("Trip.md"), "# Trip").expect("the note");
        orden_base::paths::put(source.join("assets/map.png"), PNG).expect("the picture");
        orden_base::paths::put(source.join(".hidden"), "kept").expect("the dotted file");
        let target = dir.path().join("Trip copy");
        copied(&source, &target).expect("the copy");
        assert_eq!(fs::read_to_string(target.join("Trip.md")).expect("note"), "# Trip");
        assert_eq!(fs::read(target.join("assets/map.png")).expect("picture"), PNG);
        assert_eq!(fs::read_to_string(target.join(".hidden")).expect("dotted"), "kept");
    }
    #[test]
    fn a_copy_that_cannot_finish_leaves_nothing_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let source = dir.path().join("Trip");
        fs::create_dir_all(source.join("assets")).expect("the folders");
        orden_base::paths::put(source.join("Trip.md"), "# Trip").expect("a note");
        orden_base::paths::put(source.join("assets/map.png"), PNG).expect("a picture");
        let held = source.join("assets/scan.png");
        orden_base::paths::put(&held, PNG).expect("a picture nobody may read");
        let _held = orden_base::carry::unreadable(&held);
        let target = dir.path().join("Trip copy");
        assert!(copied(&source, &target).is_err());
        assert!(!target.exists(), "half a folder was left behind");
        assert_eq!(fs::read(source.join("assets/map.png")).expect("the original"), PNG);
    }
    #[test]
    fn writes_bytes_untouched_into_the_folders_it_needs() {
        let dir = tempfile::tempdir().expect("a temp folder");
        for name in ["picture.png", "Exports/deep/picture.png"] {
            write_bytes(&path(&dir, name)).expect("the write to land");
            assert_eq!(fs::read(dir.path().join(name)).expect("the file back"), PNG);
        }
        let error = write_bytes("/").expect_err("a root that is not a file");
        assert!(error.contains("has no folder to write into"), "{error}");
    }
    #[test]
    fn the_folder_made_for_an_export_beside_one_of_its_name_is_the_one_its_other_files_go_into() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let top = dir.path().join("Trip");
        fs::create_dir(&top).expect("one of its name");
        let begun = |target: &Path, top: &Path| {
            super::folder_begun(top, &super::fresh_answered(target, top, PNG, None))
        };
        assert_eq!(begun(&top.join("info.json"), &top), Some(dir.path().join("Trip 2")));
        assert_eq!(begun(&top, &top), None);
    }
    #[test]
    fn leaves_no_temp_file_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        write_note(path(&dir, "note.md"), "hello".to_string()).expect("the write to land");
        write_bytes(&path(&dir, "picture.png")).expect("the write");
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

        let data = tempfile::tempdir().expect("a data folder");
        orden_base::pours::start(data.path(), Box::new(|_, _| Ok(None))).expect("started");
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
    fn reads_a_note_past_its_mark_and_writes_the_mark_back() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = path(&dir, "notepad.md");
        orden_base::paths::put(&target, b"\xEF\xBB\xBF# Title\r\nwords\r\n")
            .expect("a marked file");
        let read = super::words_of(std::path::Path::new(&target)).expect("the words");
        assert_eq!(read, "# Title\r\nwords\r\n");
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
        orden_base::paths::put(&target, b"\xEF\xBB").expect("a file too short for one");
        write_note(target.clone(), "three\n".to_string()).expect("a third write");
        assert_eq!(fs::read(&target).expect("the file back"), b"three\n");
    }
    #[test]
    fn a_file_takes_the_times_it_is_handed() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("old.md");
        orden_base::paths::put(&target, b"words").expect("the file");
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
        orden_base::paths::put(&target, b"words").expect("the file");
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
        orden_base::paths::put(&from, "words").expect("the note");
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
        orden_base::paths::put(from.join("plan.md"), "plan").expect("a note inside");
        move_entry(&from, &to, true).expect("the respelling");
        assert_eq!(fs::read_to_string(to.join("plan.md")).expect("the note"), "plan");
    }
    #[test]
    fn refuses_to_move_onto_another_note() {
        let dir = tempfile::tempdir().expect("a temp dir");
        let (from, to) = (dir.path().join("a.md"), dir.path().join("b.md"));
        orden_base::paths::put(&from, "a").expect("one note");
        orden_base::paths::put(&to, "b").expect("another");
        assert!(move_entry(&from, &to, false).is_err());
        assert_eq!(fs::read_to_string(&to).expect("the other note"), "b");
        orden_base::carry::replace(&to, &super::aside_of(&to).expect("a hidden name"))
            .expect("held aside");
        assert!(move_entry(&from, &to, false).is_err());
        assert!(from.exists() && !to.exists());
    }
    #[test]
    fn a_hard_link_or_a_link_to_it_is_not_the_same_entry() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        let (one, other) = (dir.path().join("a.md"), dir.path().join("b.md"));
        orden_base::paths::put(&one, "a").expect("the note");
        assert!(same_entry(&one, &one));
        fs::hard_link(&one, &other).expect("a second link");
        assert!(!same_entry(&one, &other));
        assert!(same_entry(dir.path(), dir.path()));
        let link = dir.path().join("link");
        orden_base::paths::link_to(dir.path(), &link);
        assert!(!same_entry(&link, dir.path()));
    }
    #[cfg(target_os = "macos")]
    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .expect("the folder")
            .map(|entry| entry.expect("an entry").file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn a_capital_is_changed_on_a_disk_that_ignores_case() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        let (from, to) = (dir.path().join("idea.md"), dir.path().join("Idea.md"));
        orden_base::paths::put(&from, "words").expect("the note");
        assert!(respelled(&from, &to, same_entry));
        move_entry(&from, &to, true).expect("the rename");
        assert_eq!(names(dir.path()), ["Idea.md"]);
        assert_eq!(fs::read_to_string(&to).expect("the note"), "words");
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn a_folder_changes_its_capital_with_its_notes_in_it() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        let (from, to) = (dir.path().join("work"), dir.path().join("Work"));
        fs::create_dir(&from).expect("the folder");
        orden_base::paths::put(from.join("plan.md"), "plan").expect("a note in it");
        assert!(respelled(&from, &to, same_entry));
        move_entry(&from, &to, true).expect("the rename");
        assert_eq!(names(dir.path()), ["Work"]);
        assert_eq!(fs::read_to_string(to.join("plan.md")).expect("the note"), "plan");
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn a_name_composed_another_way_is_the_same_note() {
        use super::same_entry;

        let dir = tempfile::tempdir().expect("a temp dir");
        let decomposed = dir.path().join("U\u{308}bersicht.md");
        let composed = dir.path().join("\u{dc}bersicht.md");
        orden_base::paths::put(&decomposed, "overview").expect("the note");
        assert!(respelled(&decomposed, &composed, same_entry));
        move_entry(&decomposed, &composed, true).expect("the rename");
        assert_eq!(names(dir.path()).len(), 1);
        assert_eq!(fs::read_to_string(&composed).expect("the note"), "overview");
    }
    const WITH_PARTS: [(&str, &[&str]); 2] =
        [("pdf", &["", ".highlights.json"]), ("pages", &["", ".pdf", ".pdf.highlights.json"])];
    fn is_whole(at: &Path, parts: &[&str]) -> bool {
        parts.iter().all(|part| {
            let words = fs::read_to_string(format!("{}{part}", at.display()));
            words.is_ok_and(|words| words == format!("words{part}"))
        })
    }
    fn with_parts(dir: &Path, kind: &str, parts: &[&str]) -> std::path::PathBuf {
        let at = dir.join(format!("x.{kind}"));
        for part in parts {
            orden_base::paths::put(format!("{}{part}", at.display()), format!("words{part}"))
                .expect("a part");
        }
        at
    }
    #[test]
    fn a_file_renamed_is_whole_at_one_of_its_names_wherever_a_stop_falls() {
        use orden_base::carry::STOP_AFTER;

        for ((kind, parts), after) in
            WITH_PARTS.into_iter().flat_map(|one| (0..20).map(move |after| (one, after)))
        {
            let dir = tempfile::tempdir().expect("a temp folder");
            let was = with_parts(dir.path(), kind, parts);
            let now = dir.path().join(format!("y.{kind}"));
            STOP_AFTER.set(after);
            let ended = std::panic::catch_unwind(|| renamed(&was, &now, false, false));
            STOP_AFTER.set(usize::MAX);
            let said = format!("{kind}, stopped after {after}");
            assert!(if after < 2 { ended.is_err() } else { after < 19 || ended.is_ok() }, "{said}");
            assert_ne!(was.exists(), now.exists(), "{said}");
            if was.exists() {
                assert!(is_whole(&was, parts), "{said}: not whole at its old name");
                renamed(&was, &now, false, false).expect("once more");
            }
            assert!(is_whole(&now, parts), "{said}: not whole at its new name");
        }
    }
    #[test]
    fn a_page_note_never_takes_the_highlights_of_a_pdf_that_only_looks_like_its_paper() {
        for own in [None, Some("mine"), Some("linked")] {
            let dir = tempfile::tempdir().expect("a temp folder");
            let was = with_parts(dir.path(), "pages", &["", ".pdf"]);
            let marks = dir.path().join("x.pages.pdf.highlights.json");
            match own {
                Some("linked") if cfg!(windows) => continue,
                Some("linked") => orden_base::paths::link_to(&dir.path().join("away/m"), &marks),
                Some(words) => orden_base::paths::put(&marks, words).expect("its highlights"),
                None => {}
            }
            let paper = dir.path().join("y.pages.pdf");
            let theirs = dir.path().join("y.pages.pdf.highlights.json");
            orden_base::paths::put(&paper, "words.pdf").expect("the same PDF");
            orden_base::paths::put(&theirs, "theirs").expect("its own highlights");
            assert!(renamed(&was, &dir.path().join("y.pages"), false, false).is_err(), "{own:?}");
            assert!(was.exists() && paper.exists(), "{own:?}");
            assert_eq!(fs::read_to_string(&theirs).expect("kept"), "theirs", "{own:?}");
        }
    }
    #[test]
    fn a_pdf_renamed_to_a_page_note_never_takes_a_pdf_for_its_paper() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = with_parts(dir.path(), "pdf", &["", ".highlights.json"]);
        let theirs = dir.path().join("y.pages.pdf");
        orden_base::paths::put(&theirs, "theirs").expect("somebody's own PDF");
        assert!(renamed(&was, &dir.path().join("y.pages"), false, false).is_err());
        assert!(was.exists() && theirs.exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_link_to_a_paper_is_no_copy_of_it() {
        let parts = ["", ".pdf", ".pdf.highlights.json"];
        for linked in [".pdf", ".pdf.highlights.json"] {
            let dir = tempfile::tempdir().expect("a temp folder");
            let was = with_parts(dir.path(), "pages", &parts);
            let link = dir.path().join(format!("y.pages{linked}"));
            orden_base::paths::link_to(&dir.path().join(format!("x.pages{linked}")), &link);
            let now = dir.path().join("y.pages");
            let at = if renamed(&was, &now, false, false).is_ok() { now } else { was };
            assert!(is_whole(&at, &parts), "{linked}");
        }
    }
    #[cfg(unix)]
    #[test]
    fn a_rename_that_is_refused_removes_only_what_it_made() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = with_parts(dir.path(), "pages", &["", ".pdf"]);
        let marks = dir.path().join("x.pages.pdf.highlights.json");
        orden_base::paths::link_to(&dir.path().join("away/m"), &marks);
        let (now, paper) = (dir.path().join("y.pages"), dir.path().join("y.pages.pdf"));
        assert!(renamed(&was, &now, false, false).is_err());
        assert!(!paper.exists(), "a copy was left");
        orden_base::paths::put(&paper, "words.pdf").expect("the same PDF");
        assert!(renamed(&was, &now, false, false).is_err());
        assert!(was.exists() && paper.exists(), "a PDF it did not make");
    }
    #[test]
    fn a_pdf_moved_never_shows_highlights_left_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = with_parts(dir.path(), "pdf", &[""]);
        let left = dir.path().join("y.pdf.highlights.json");
        orden_base::paths::put(&left, "old").expect("leftovers");
        renamed(&was, &dir.path().join("y.pdf"), false, false).expect("moved");
        assert!(!left.exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_file_with_a_part_nobody_could_look_at_is_not_renamed() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = with_parts(dir.path(), "pdf", &[""]);
        let marks = dir.path().join("x.pdf.highlights.json");
        orden_base::paths::link_to(&dir.path().join("away/marks"), &marks);
        assert!(renamed(&was, &dir.path().join("y.pdf"), false, false).is_err());
        assert!(was.exists() && fs::symlink_metadata(&marks).is_ok());
    }
    #[test]
    fn a_file_whose_capitals_alone_change_keeps_its_parts() {
        let marks = ".highlights.json";
        for (kind, parts) in
            [("pdf", &["", marks][..]), ("pages", &["", ".pdf", ".pdf.highlights.json"])]
        {
            for linked in [false, true] {
                let dir = tempfile::tempdir().expect("a temp folder");
                let at = |name: &str| dir.path().join(name);
                for part in parts {
                    let own = at(&format!("x.{kind}{part}"));
                    orden_base::paths::put(&own, format!("words{part}")).expect("a part");
                    if linked && part.ends_with(marks) {
                        fs::hard_link(&own, at("second")).expect("a second link");
                    }
                }
                for [was, now] in [["x", "X"], ["X", "x"]] {
                    let [was, now] = [was, now].map(|name| format!("{name}.{kind}"));
                    renamed(&at(&was), &at(&now), false, false).expect("renamed");
                    for part in parts {
                        let words = fs::read_to_string(at(&format!("{now}{part}")));
                        let kept = words.is_ok_and(|words| words == format!("words{part}"));
                        assert!(kept, "{now}{part}, linked: {linked}");
                    }
                }
            }
        }
    }
    #[test]
    fn a_folder_whose_capitals_alone_change_keeps_what_lies_beside_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        for kind in ["pdf", "pages"] {
            let was = dir.path().join(format!("x.{kind}"));
            fs::create_dir(&was).expect("a folder");
            let inside = was.join("a.pdf.highlights.json");
            orden_base::paths::put(&inside, "in it").expect("highlights in it");
            renamed(&was, &dir.path().join(format!("X.{kind}")), false, false).expect("renamed");
            let now = dir.path().join(format!("X.{kind}/a.pdf.highlights.json"));
            assert_eq!(fs::read_to_string(now).expect("still in it"), "in it");
        }
    }
    #[test]
    fn a_pdf_moved_alone_keeps_the_highlights_that_came_ahead_of_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = dir.path().join("A.pdf");
        let now = dir.path().join("B.pdf");
        orden_base::paths::put(&was, "%PDF").expect("the PDF");
        orden_base::paths::put(dir.path().join("B.pdf.highlights.json"), "{}")
            .expect("its highlights");
        super::renamed(&was, &now, false, true).expect("the move");
        assert!(now.exists());
        assert_eq!(
            fs::read_to_string(dir.path().join("B.pdf.highlights.json")).expect("highlights"),
            "{}"
        );
    }
    #[test]
    fn a_page_note_is_refused_over_a_pdf_of_its_paper_name_however_it_moves() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let was = dir.path().join("X.pages");
        orden_base::paths::put(&was, "{}").expect("the notebook");
        orden_base::paths::put(dir.path().join("Y.pages.pdf"), "%PDF").expect("somebody's own PDF");
        for alone in [false, true] {
            assert!(super::renamed(&was, &dir.path().join("Y.pages"), false, alone).is_err());
            assert!(was.exists());
        }
    }
    #[test]
    fn a_device_name_is_never_given_to_a_note_or_a_folder() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let note = dir.path().join("Plan.md");
        orden_base::paths::put(&note, "words").expect("a note");
        for name in ["nul.md", "CON .md", "COM¹.md", "conin$.md"] {
            assert!(renamed(&note, &dir.path().join(name), false, false).is_err(), "{name}");
            assert!(copied(&note, &dir.path().join(name)).is_err(), "{name}");
        }
        assert!(note.exists(), "left where it was");
        assert!(folder_made(&dir.path().join("Work/NUL/Notes")).is_err());
        assert!(!dir.path().join("Work").exists(), "nothing made on the way");
        folder_made(&dir.path().join("Work/Notes")).expect("an ordinary folder");
        let arrived = dir.path().join("aux.md");
        orden_base::paths::put(&arrived, "kept").expect("a note from elsewhere");
        renamed(&arrived, &dir.path().join("Work/aux.md"), false, false).expect("moved");
        assert_eq!(std::fs::read_to_string(dir.path().join("Work/aux.md")).expect("there"), "kept");
    }
}
