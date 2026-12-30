use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::fmt::Display;
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

use crate::gone::{is_gone, says_gone};
#[cfg(desktop)]
use crate::kept::Word;
use crate::mark::{look_at, FileMark};
use crate::{carry::raw, Held as _};

pub const MARKDOWN: [&str; 4] = ["md", "markdown", "mdown", "mkd"];
pub const TRASH: &str = ".trash";
pub const ORDEN_DIR: &str = ".orden";
pub const WORK_DIR: &str = ".work";
const PADS: &str = ".pads";
pub const MAX_DEPTH: usize = 32;
static WRITES: AtomicU64 = AtomicU64::new(0);
pub const HIGHLIGHTS: &str = ".highlights.json";
pub const RESERVED: [&str; 32] = [
    "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "COM0", "COM1", "COM2", "COM3", "COM4",
    "COM5", "COM6", "COM7", "COM8", "COM9", "COM¹", "COM²", "COM³", "LPT0", "LPT1", "LPT2", "LPT3",
    "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9", "LPT¹", "LPT²", "LPT³",
];
pub fn is_reserved(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).trim_end_matches(' ');
    RESERVED.contains(&stem.to_ascii_uppercase().as_str())
}
pub fn named_for_every_machine(target: &Path) -> Result<(), String> {
    match target.file_name().and_then(OsStr::to_str) {
        Some(name) if is_reserved(name) => Err(format!(
            "{name} is a name Windows keeps for a device, so a note or folder cannot be called it"
        )),
        _ => Ok(()),
    }
}
pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .is_some_and(|extension| MARKDOWN.contains(&extension.to_lowercase().as_str()))
}
fn ends_in(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .is_some_and(|extension| extensions.iter().any(|one| extension.eq_ignore_ascii_case(one)))
}
pub fn is_pdf(path: &Path) -> bool {
    ends_in(path, &["pdf"])
}
pub fn is_canvas(path: &Path) -> bool {
    ends_in(path, &["canvas"])
}
pub fn is_pages(path: &Path) -> bool {
    ends_in(path, &["pages"])
}
pub fn is_base(path: &Path) -> bool {
    ends_in(path, &["base"])
}
pub fn is_chat(path: &Path) -> bool {
    ends_in(path, &["chat"])
}
pub fn is_term(path: &Path) -> bool {
    ends_in(path, &["term"])
}
pub fn is_html(path: &Path) -> bool {
    ends_in(path, &["html", "htm"])
}
pub fn is_shortcut(path: &Path) -> bool {
    ends_in(path, &["url", "webloc"])
}
pub fn highlights_of(pdf: &Path) -> PathBuf {
    let mut name = pdf.file_name().unwrap_or_default().to_os_string();
    name.push(HIGHLIGHTS);
    pdf.with_file_name(name)
}
pub fn paper_of(pages: &Path) -> PathBuf {
    let mut name = pages.file_name().unwrap_or_default().to_os_string();
    name.push(".pdf");
    pages.with_file_name(name)
}
pub fn held_paper(pdf: &Path) -> bool {
    paper_holder(pdf).is_some_and(|holder| {
        let paper = paper_of(&holder);
        paper == pdf || same_entry(&paper, pdf)
    })
}
fn paper_holder(pdf: &Path) -> Option<PathBuf> {
    if !is_pdf(pdf) {
        return None;
    }
    let holder = pdf.with_extension("");
    holds_paper(&holder).then_some(holder)
}
fn holds_paper(path: &Path) -> bool {
    is_pages(path) && path.is_file()
}
pub fn taken(path: &Path, is_file: bool) -> bool {
    path.exists()
        || (is_file
            && (paper_holder(path).is_some()
                || parts_between(path, path, false).iter().any(|(part, _)| part.exists())))
}
pub fn paper_in_the_way(
    from: &Path,
    to: &Path,
    same: impl Fn(&Path, &Path) -> bool,
) -> Option<PathBuf> {
    if !is_pages(to) {
        return paper_holder(to);
    }
    if from.is_dir() {
        return None;
    }
    let there = paper_of(to);
    if is_gone(&there) {
        return None;
    }
    let own = is_pages(from) && {
        let paper = paper_of(from);
        paper == there || (paper.parent() == there.parent() && same(&paper, &there))
    };
    (!own).then_some(there)
}
pub fn parts_between(from: &Path, to: &Path, alone: bool) -> Vec<(PathBuf, PathBuf)> {
    let parts = |of: &Path| {
        let paged = is_pages(from) && is_pages(to);
        let mut all = if paged { vec![paper_of(of)] } else { Vec::new() };
        if !alone && (paged || is_pdf(from)) {
            all.push(highlights_of(all.first().map_or(of, PathBuf::as_path)));
        }
        all
    };
    parts(from).into_iter().zip(parts(to)).collect()
}
pub fn move_with(
    parts: &[(PathBuf, PathBuf)],
    from: &Path,
    to: &Path,
    verb: &str,
) -> Result<(), String> {
    let there = |(own, _): &&(PathBuf, PathBuf)| !from.is_dir() && !own.is_dir() && !is_gone(own);
    let parts: Vec<_> = parts.iter().filter(there).collect();
    let mut spare = Vec::new();
    let copied = parts.iter().try_for_each(|(own, copy)| {
        crate::pours::finish_in(own).map_err(|error| cannot(verb, own, &error))?;
        if !is_copy(own, copy) {
            crate::carry::copy_over(own, copy)?;
            spare.push(copy);
        }
        Ok(())
    });
    let done = copied.and_then(|()| crate::carry::move_whole(from, to, verb));
    if done.is_ok() {
        spare = parts.iter().map(|(own, _)| own).collect();
    }
    for one in spare {
        let _ = raw::remove_file(one);
    }
    done
}
fn there(path: &Path) -> std::io::Result<bool> {
    if_there(path, fs::symlink_metadata(path)).map(|one| one.is_some())
}
fn is_copy(own: &Path, other: &Path) -> bool {
    fs::symlink_metadata(other).is_ok_and(|kind| kind.is_file())
        && !same_entry(own, other)
        && same_bytes(own, other).unwrap_or(false)
}
pub fn lands_free(own: &Path, lying: &Path, joins: bool) -> std::io::Result<bool> {
    Ok(!there(lying)? || if there(own)? { is_copy(own, lying) } else { joins })
}
pub fn fits(held: &Path, spot: &Path, rejoins: bool) -> std::io::Result<bool> {
    if there(spot)? || paper_holder(spot).is_some() {
        return Ok(false);
    }
    for (own, lying) in parts_between(held, spot, false) {
        let joins = rejoins && own.to_string_lossy().ends_with(HIGHLIGHTS);
        if !lands_free(&own, &lying, joins)? {
            return Ok(false);
        }
    }
    Ok(true)
}
pub fn copy_held(from: &Path, to: &Path) {
    if is_pages(from) {
        if !holds_paper(from) {
            return;
        }
        let paper = paper_of(from);
        let copied = paper_of(to);
        if paper.exists() && crate::carry::copy_whole(&paper, &copied).is_ok() {
            copy_held(&paper, &copied);
        }
        return;
    }
    if !is_pdf(from) {
        return;
    }
    let source = highlights_of(from);
    if source.exists() {
        if crate::pours::finish_in(&source).is_ok() {
            let _ = crate::carry::copy_over(&source, &highlights_of(to));
        }
    } else if is_gone(&source) {
        let _ = raw::remove_file(&highlights_of(to));
    }
}
pub fn drop_held(file: &Path) {
    if is_pages(file) {
        let paper = paper_of(file);
        if raw::remove_file(&paper).is_ok() {
            drop_held(&paper);
        }
    } else if is_pdf(file) {
        let _ = raw::remove_file(&highlights_of(file));
    }
}
pub fn cannot(verb: &str, path: &Path, error: &impl Display) -> String {
    format!("could not {verb} {}: {error}", path.display())
}
pub fn if_there<T>(path: &Path, got: std::io::Result<T>) -> std::io::Result<Option<T>> {
    match got {
        Err(error) if says_gone(path, &error) => Ok(None),
        got => got.map(Some),
    }
}
pub fn unless_missing(path: &Path, removed: std::io::Result<()>) -> std::io::Result<()> {
    if_there(path, removed).map(|_| ())
}
pub fn made(dir: &Path) -> Result<(), String> {
    let new: Vec<_> = dir.ancestors().take_while(|one| !one.exists()).collect();
    fs::create_dir_all(dir).map_err(|error| cannot("create", dir, &error))?;
    new.iter().rev().try_for_each(|one| crate::carry::settled(one)).map_err(|error| {
        for one in &new {
            let _ = raw::remove_dir(one);
        }
        cannot("create", dir, &error)
    })
}
pub fn made_private(dir: PathBuf) -> Result<PathBuf, String> {
    made(&dir)?;
    let _ = with_mode(&dir, 0o700);
    Ok(dir)
}
#[cfg(unix)]
pub fn with_mode(path: &Path, mode: u32) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt as _;
    fs::set_permissions(path, fs::Permissions::from_mode(mode))
}
#[cfg(not(unix))]
pub fn with_mode(_: &Path, _: u32) -> std::io::Result<()> {
    Ok(())
}
pub const SPACES_DIR: &str = "ORDEN_SPACES_DIR";
pub fn folder_named(said: Option<&OsStr>) -> Option<PathBuf> {
    let path = PathBuf::from(said?);
    path.is_absolute().then_some(path)
}
#[cfg(desktop)]
pub const SPACES: &str = "Spaces";
#[cfg(desktop)]
pub static SPACES_KEPT: Word = Word::new("spaces-folder");
#[cfg(desktop)]
pub static SPACES_TAKEN: Word = Word::new(".taken-in");
#[cfg(desktop)]
pub static SPACES_OUTSIDE: Mutex<Option<PathBuf>> = Mutex::new(None);
#[cfg(desktop)]
static SPACES_CHOSEN: Mutex<Option<PathBuf>> = Mutex::new(None);
pub fn spaces_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(named) = folder_named(std::env::var_os(SPACES_DIR).as_deref()) {
        return Ok(named);
    }
    default_spaces(app)
}
#[cfg(desktop)]
fn default_spaces(_app: &AppHandle) -> Result<PathBuf, String> {
    SPACES_CHOSEN.held().clone().ok_or_else(|| "the spaces folder is not decided yet".to_string())
}
#[cfg(desktop)]
pub fn own_spaces(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join(SPACES))
}
#[cfg(desktop)]
pub fn spaces_moved(app: &AppHandle, to: PathBuf) {
    let _ = app.asset_protocol_scope().allow_directory(&to, true);
    *SPACES_CHOSEN.held() = Some(to);
}
#[cfg(desktop)]
pub fn decide_spaces(app: &AppHandle) {
    if folder_named(std::env::var_os(SPACES_DIR).as_deref()).is_some() {
        return;
    }
    match chosen_spaces(app) {
        Ok(chosen) => {
            *SPACES_CHOSEN.held() = Some(chosen);
        }
        Err(error) => crate::logs::say(app, "error", &format!("the spaces folder: {error}")),
    }
}
#[cfg(desktop)]
fn chosen_spaces(app: &AppHandle) -> Result<PathBuf, String> {
    let settings = config_dir(app)?;
    let kept = SPACES_KEPT.read(&settings);
    let said = kept.as_ref().ok().and_then(Option::as_deref);
    let fresh = own_spaces(app)?;
    let formers = crate::former_spaces::formers(app, &fresh);
    let (chosen, outside) = spaces_at(said, fresh, &formers);
    if let Err(error) = &kept {
        crate::logs::say(app, "error", &format!("the spaces folder: {error}"));
    } else if folder_named(said.map(OsStr::new)).is_none() {
        if let Some(said) = said {
            let named =
                format!("the spaces folder: {said:?} names no folder, so it is chosen anew");
            crate::logs::say(app, "warn", &named);
        }
        if outside.is_none() && SPACES_TAKEN.read(&chosen).is_ok() {
            let _ = SPACES_KEPT.keep(&settings, &chosen.to_string_lossy());
        }
    }
    *SPACES_OUTSIDE.held() = outside;
    Ok(chosen)
}
#[cfg(desktop)]
fn spaces_at(
    said: Option<&str>,
    fresh: PathBuf,
    formers: &[PathBuf],
) -> (PathBuf, Option<PathBuf>) {
    let outside = outside_folder(said, &fresh, formers);
    let named = folder_named(said.map(OsStr::new)).filter(|_| outside.is_none());
    let taken = SPACES_TAKEN.read(&fresh);
    let settled = named.as_ref().is_some_and(|named| same_path(named, &fresh));
    if settled || !matches!(taken, Ok(None)) {
        let taken = taken.ok().flatten().map(PathBuf::from).filter(|_| !settled);
        return (fresh, outside.or(taken));
    }
    let holds = |folder: &Path| fs::read_dir(folder).map(|mut all| all.next().is_some());
    let in_use = named.is_none() && holds(&fresh).unwrap_or(false);
    let former = formers.iter().find(|former| match &named {
        Some(named) => same_path(named, former),
        None => former.is_dir() && holds(former).unwrap_or(true),
    });
    match former.filter(|_| !in_use) {
        Some(former) => (former.clone(), outside.or(Some(former.clone()))),
        None => (fresh, outside),
    }
}
#[cfg(mobile)]
fn default_spaces(app: &AppHandle) -> Result<PathBuf, String> {
    crate::former_spaces::spaces(app)
}
#[cfg(desktop)]
fn outside_folder(said: Option<&str>, fresh: &Path, formers: &[PathBuf]) -> Option<PathBuf> {
    let named = folder_named(said.map(str::trim).map(OsStr::new))?;
    let former = || formers.iter().any(|one| same_path(one, &named));
    (!same_path(fresh, &named) && !former()).then_some(named)
}
pub fn spaces_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = spaces_dir(app)?;
    made(&dir)?;
    Ok(dir)
}
fn found(what: &str, dir: tauri::Result<PathBuf>) -> Result<PathBuf, String> {
    dir.map_err(|error| format!("could not find the {what} folder: {error}"))
}
pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    found("app's data", app.path().app_local_data_dir())
}
pub const MCP_OFFERED: &str = "mcp-offered";
pub fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    found("settings", app.path().app_config_dir())
}
pub fn log_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = found("log", app.path().app_log_dir())?;
    made(&dir)?;
    Ok(dir)
}
pub fn folded(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out
}
pub fn lies(root: &Path, path: &Path) -> Place {
    lies_as(NAMING, root, path)
}
fn lies_as(naming: Naming, root: &Path, path: &Path) -> Place {
    let (root, path) = (folded(root), folded(path));
    if root.as_os_str().is_empty() {
        return Place::Unsure;
    }
    let last = path.components().count();
    let mut rest = path.components();
    for (at, ours) in root.components().enumerate() {
        let Some(mine) = rest.next() else {
            return Place::Out;
        };
        if !same_part(naming, ours, mine, at + 1 == last) {
            let alias = unspoken(naming, ours) || unspoken(naming, mine) || shared_from_here(&path);
            return if alias { Place::Unsure } else { Place::Out };
        }
    }
    if rest.any(|part| unspoken(naming, part)) {
        Place::Unsure
    } else {
        Place::In
    }
}
pub fn slashed(relative: &Path) -> String {
    let parts: Vec<_> =
        relative.components().map(|part| part.as_os_str().to_string_lossy()).collect();
    parts.join("/")
}
pub fn lies_in(root: &Path, path: &Path) -> bool {
    match lies(root, path) {
        Place::In => true,
        Place::Out | Place::Unsure => false,
    }
}
pub fn same_path(one: &Path, other: &Path) -> bool {
    lies_in(one, other) && lies_in(other, one)
}
pub fn below<'a>(root: &Path, path: &'a Path) -> Option<&'a Path> {
    let root = folded(root);
    let last = path.components().count();
    let mut rest = path.components();
    for (at, ours) in root.components().enumerate() {
        rest.next().filter(|mine| same_part(NAMING, ours, *mine, at + 1 == last))?;
    }
    let climbs = rest.clone().any(|part| part == Component::ParentDir);
    (!root.as_os_str().is_empty() && !climbs).then_some(rest.as_path())
}
pub fn stays_in_space(spaces: &Path, target: &Path) -> Result<(), String> {
    let Some(space) = space_root(spaces, target) else {
        return Ok(());
    };
    let target = folded(target);
    match target.parent() {
        Some(folder) => really_under(&space, folder),
        None => Ok(()),
    }
}
pub fn really_under(space: &Path, folder: &Path) -> Result<(), String> {
    let Some(there) = folder.ancestors().find(|one| one.symlink_metadata().is_ok()) else {
        return Ok(());
    };
    if there == space {
        return Ok(());
    }
    match lies(space, there) {
        Place::Out => Ok(()),
        Place::In | Place::Unsure => match crate::real::real_inside(space, there) {
            Some(_) => Ok(()),
            None => Err(format!("{} goes through a link out of its space", folder.display())),
        },
    }
}
pub fn space_root(spaces: &Path, path: &Path) -> Option<PathBuf> {
    let spaces = folded(spaces);
    let path = folded(path);
    [spaces.join(ORDEN_DIR).join(WORK_DIR), spaces]
        .iter()
        .find_map(|home| Some(home.join(below(home, &path)?.components().next()?)))
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Naming {
    Exact,
    Cased,
    Win32,
}
const NAMING: Naming = if cfg!(windows) {
    Naming::Win32
} else if cfg!(target_os = "macos") {
    Naming::Cased
} else {
    Naming::Exact
};
fn name_key(naming: Naming, name: &str, last: bool) -> String {
    match naming {
        Naming::Exact => name.to_owned(),
        Naming::Cased => upcased(name),
        Naming::Win32 => upcased(win32_name(name, last)),
    }
}
fn win32_name(name: &str, last: bool) -> &str {
    if name.chars().all(|one| one == '.') {
        name
    } else if last {
        name.trim_end_matches(['.', ' '])
    } else {
        name.strip_suffix('.').unwrap_or(name)
    }
}
fn upcased(name: &str) -> String {
    name.chars()
        .map(|one| {
            let mut upper = one.to_uppercase();
            match (upper.next(), upper.next()) {
                (Some(only), None) => only,
                _ => one,
            }
        })
        .collect()
}
fn same_part(naming: Naming, one: Component, other: Component, last: bool) -> bool {
    if naming == Naming::Exact {
        return one == other;
    }
    let key = |part: Component| name_key(naming, &part.as_os_str().to_string_lossy(), last);
    key(one) == key(other)
}
fn unspoken(naming: Naming, part: Component) -> bool {
    match part {
        Component::Normal(name) if naming == Naming::Win32 => {
            let name = name.to_string_lossy();
            name.contains(':') || short_alias(&name)
        }
        _ => false,
    }
}
fn short_alias(name: &str) -> bool {
    let (stem, extension) = name.rsplit_once('.').unwrap_or((name, ""));
    let Some((_, number)) = stem.rsplit_once('~') else {
        return false;
    };
    stem.chars().count() <= 8
        && extension.chars().count() <= 3
        && !number.is_empty()
        && number.chars().all(|one| one.is_ascii_digit())
}
#[cfg_attr(test, derive(PartialEq, Eq))]
#[derive(Clone, Copy, Debug)]
pub enum Place {
    In,
    Out,
    Unsure,
}
pub struct Rooted {
    spelled: PathBuf,
    real: PathBuf,
    looped: bool,
}
impl Rooted {
    pub fn of(path: &Path) -> Self {
        Self::found(path, real(path))
    }
    pub fn found(path: &Path, real: PathBuf) -> Self {
        Self::served(path, real, served_from_here)
    }
    fn served(path: &Path, real: PathBuf, here: impl FnOnce(&Path) -> Option<bool>) -> Self {
        let looped = on_a_share(&real) && here(&real) != Some(false);
        Self { spelled: path.to_path_buf(), real, looped }
    }
    pub fn spelled(&self) -> &Path {
        &self.spelled
    }
    pub fn real(&self) -> &Path {
        &self.real
    }
    pub fn unread(&self) -> Option<&'static str> {
        if self.looped {
            return Some(NO_NAME);
        }
        unnamed(&self.real)
    }
    pub fn within(&self, root: &Rooted) -> Place {
        if unnamed(&self.real).is_some() || self.looped {
            return Place::Unsure;
        }
        match (lies(&root.spelled, &self.spelled), lies(&root.real, &self.real)) {
            (Place::In, Place::In) => Place::In,
            (Place::Out | Place::Unsure, Place::Out | Place::Unsure) => Place::Out,
            (Place::In, Place::Out | Place::Unsure) | (Place::Out | Place::Unsure, Place::In) => {
                Place::Unsure
            }
        }
    }
    pub fn clear_of(&self, root: &Rooted) -> bool {
        match self.within(root) {
            Place::Out => true,
            Place::In | Place::Unsure => false,
        }
    }
}
pub fn placed(root: &Path, path: &Path) -> Place {
    Rooted::of(path).within(&Rooted::of(root))
}
const NO_NAME: &str = "is not a file name";
pub fn unnamed(path: &Path) -> Option<&'static str> {
    if path.components().any(|part| unspoken(NAMING, part)) || shared_from_here(path) {
        return Some(NO_NAME);
    }
    if cfg!(windows) && path.components().any(stripped_by_win32) {
        return Some(
            "ends a name in a dot or a space, which Windows drops: it would reach another file",
        );
    }
    None
}
fn stripped_by_win32(part: Component) -> bool {
    matches!(part, Component::Normal(name) if name.to_string_lossy().ends_with(['.', ' ']))
}
fn shared_from_here(path: &Path) -> bool {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return false;
    };
    let host = match prefix.kind() {
        Prefix::UNC(host, _) | Prefix::VerbatimUNC(host, _) => host,
        Prefix::DeviceNS(device) if device.eq_ignore_ascii_case("UNC") => {
            match parts.find(|part| matches!(part, Component::Normal(_))) {
                Some(host) => host.as_os_str(),
                None => return false,
            }
        }
        _ => return false,
    };
    this_computer(&host.to_string_lossy(), &std::env::var("COMPUTERNAME").unwrap_or_default())
}
fn this_computer(host: &str, named: &str) -> bool {
    let host = host.to_ascii_lowercase();
    let first = host.split('.').next().unwrap_or_default();
    let ip = host.trim_start_matches('[').trim_end_matches(']').parse::<std::net::IpAddr>();
    ip.is_ok_and(|ip| ip.is_loopback() || ip.is_unspecified())
        || ["localhost", ".", "?", "0--1.ipv6-literal.net"].contains(&host.as_str())
        || first == "localhost"
        || (!named.is_empty() && first.eq_ignore_ascii_case(named))
}
fn on_a_share(path: &Path) -> bool {
    matches!(
        path.components().next(),
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::UNC(..) | Prefix::VerbatimUNC(..))
    )
}
#[cfg(windows)]
fn served_from_here(path: &Path) -> Option<bool> {
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND};
    use windows::Win32::Storage::FileSystem::{FileRemoteProtocolInfo, FILE_REMOTE_PROTOCOL_INFO};

    let missing = |error: &std::io::Error| {
        [ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND]
            .iter()
            .any(|code| error.raw_os_error() == i32::try_from(code.0).ok())
    };
    let mut held = path.ancestors();
    let open = loop {
        match looked_at(held.next()?, 0) {
            Ok(open) => break open,
            Err(error) if missing(&error) => {}
            Err(_) => return None,
        }
    };
    let said: FILE_REMOTE_PROTOCOL_INFO = told(&open, FileRemoteProtocolInfo)?;
    looped_by(said.Protocol, said.Flags)
}
#[cfg(windows)]
fn looped_by(protocol: u32, flags: u32) -> Option<bool> {
    const WNNC_NET_SMB: u32 = 0x0002_0000;
    const WNNC_NET_9P: u32 = 0x0048_0000;
    const REMOTE_PROTOCOL_INFO_FLAG_LOOPBACK: u32 = 1;
    match protocol {
        WNNC_NET_SMB => Some(flags & REMOTE_PROTOCOL_INFO_FLAG_LOOPBACK != 0),
        WNNC_NET_9P => Some(false),
        _ => None,
    }
}
#[cfg(not(windows))]
fn served_from_here(_path: &Path) -> Option<bool> {
    None
}
pub fn path_key(path: &Path) -> String {
    path_key_as(NAMING, path)
}
fn path_key_as(naming: Naming, path: &Path) -> String {
    let path = folded(path);
    let last = path.components().count();
    path.components()
        .enumerate()
        .map(|(at, part)| name_key(naming, &part.as_os_str().to_string_lossy(), at + 1 == last))
        .collect::<Vec<_>>()
        .join("\u{0}")
}
pub fn in_spaces(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    judged(&spaces_dir(app)?, path)
}
pub fn walked_in_spaces(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    walked(&spaces_dir(app)?, path)
}
fn walked(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = judged(root, path)?;
    match space_root(root, &target) {
        Some(space) => really_under(&space, &target).map(|()| target),
        None => Ok(target),
    }
}
fn judged(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = judged_as(NAMING, root, path)?;
    stays_in_space(root, &target)?;
    Ok(target)
}
pub fn below_spaces(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    judged_below(&spaces_dir(app)?, path)
}
fn judged_below(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = judged(root, path)?;
    let holds = [root, &root.join(ORDEN_DIR)].into_iter().any(|one| lies_in(&target, one));
    if holds || judged_space(root, path).is_ok() {
        return Err(format!("{path} is not in a space"));
    }
    Ok(target)
}
pub fn own_path(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    judged_own(&spaces_dir(app)?, path)
}
pub fn judged_half_space(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = judged_own(root, path)?;
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    let directly_inside = target.parent().is_some_and(|parent| same_path(root, parent));
    let real = std::fs::symlink_metadata(&target).is_ok_and(|there| there.is_dir());
    if directly_inside && real && name.starts_with('.') && name.ends_with(".orden.tmp") {
        return Ok(target);
    }
    Err(format!("{path} is not a space"))
}
fn judged_own(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = judged_below(root, path)?;
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    if name.ends_with(".orden.tmp") || lies_in(&root.join(ORDEN_DIR), &target) {
        return Ok(target);
    }
    Err(format!("{path} is not Orden's own"))
}
pub fn not_thrown_away(spaces: &Path, path: &Path) -> bool {
    not_thrown_away_as(NAMING, spaces, path)
}
fn not_thrown_away_as(naming: Naming, spaces: &Path, path: &Path) -> bool {
    match (lies_as(naming, spaces, path), lies_as(naming, &spaces.join(TRASH), path)) {
        (Place::In, Place::Out | Place::Unsure) => true,
        (Place::In, Place::In) | (Place::Out | Place::Unsure, _) => false,
    }
}
fn judged_as(naming: Naming, root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = folded(Path::new(path));
    if !not_thrown_away_as(naming, root, &target) {
        return Err(format!("{path} is outside the notes folder"));
    }
    if naming == Naming::Win32
        && target.components().any(
            |part| matches!(part, Component::Normal(name) if name.to_string_lossy().contains(':')),
        )
    {
        return Err(format!("{path} is not a file name"));
    }
    Ok(target)
}
pub fn a_space(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    space_or_pad(&spaces_dir(app)?, path)
}
fn space_or_pad(root: &Path, path: &str) -> Result<PathBuf, String> {
    judged_space(root, path).or_else(|refused| in_orden_dir(root, PADS, path).ok_or(refused))
}
pub fn in_orden_dir(root: &Path, home: &str, path: &str) -> Option<PathBuf> {
    let target = folded(Path::new(path));
    let directly_inside = same_path(&root.join(ORDEN_DIR).join(home), target.parent()?);
    let hidden = target.file_name()?.to_str().is_none_or(|name| name.starts_with('.'));
    (directly_inside && !hidden).then_some(target)
}
pub fn judged_space(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = folded(Path::new(path));
    let directly_inside = target.parent().is_some_and(|parent| same_path(root, parent));
    let hidden =
        target.file_name().and_then(OsStr::to_str).is_some_and(|name| name.starts_with('.'));
    if !directly_inside || hidden {
        return Err(format!("{path} is not a space"));
    }
    Ok(target)
}
pub fn openable(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    past_spaces(app, path, |target| is_own_file(app, target))
}
pub fn chosen(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    past_spaces(app, path, |target| {
        is_own_file(app, target)
            || app.try_state::<Picked>().is_some_and(|picked| picked.reach(target))
    })
}
fn past_spaces(
    app: &AppHandle,
    path: &str,
    beyond: impl FnOnce(&Path) -> bool,
) -> Result<PathBuf, String> {
    judged_beyond(&spaces_dir(app)?, path, beyond)
}
fn judged_beyond(
    root: &Path,
    path: &str,
    beyond: impl FnOnce(&Path) -> bool,
) -> Result<PathBuf, String> {
    let target = folded(Path::new(path));
    if !lies_in(root, &target) && beyond(&target) {
        Ok(target)
    } else {
        judged(root, path)
    }
}
pub const CUSTOM_CSS_FILE: &str = "custom.css";
pub const SNIPPETS_FILE: &str = "snippets.json";
pub const SCRATCHPAD_FILE: &str = "Scratchpad.md";
fn is_own_file(app: &AppHandle, target: &Path) -> bool {
    config_dir(app).is_ok_and(|dir| {
        [CUSTOM_CSS_FILE, SNIPPETS_FILE, SCRATCHPAD_FILE]
            .iter()
            .any(|own| same_path(&dir.join(own), target))
    })
}
#[derive(Default)]
pub struct Picked(Mutex<PickedPlaces>);
#[derive(Default)]
struct PickedPlaces {
    reach: HashSet<PathBuf>,
    seen: HashMap<PathBuf, FileMark>,
}
fn standing(target: &Path) -> Option<FileMark> {
    look_at(target).ok().map(|there| there.mark)
}
impl Picked {
    fn add(&self, path: &Path) {
        let path = folded(path);
        let seen = path.clone();
        let reach = if path.is_dir() {
            path
        } else {
            match path.parent().map(folded) {
                Some(folder) if a_shareable_folder(&folder) => folder,
                _ => path,
            }
        };
        let mut places = self.0.held();
        places.reach.insert(reach);
        match standing(&seen) {
            Some(now) => places.seen.insert(seen, now),
            None => places.seen.remove(&seen),
        };
    }
    fn reach(&self, target: &Path) -> bool {
        self.0.held().reach.iter().any(|one| lies_in(one, target))
    }
    fn write(&self, target: &Path, bytes: &[u8]) -> Result<(), String> {
        let seen = self.0.held().seen.remove(target);
        if let Some(parent) = target.parent() {
            made(parent)?;
        }
        let picked = seen.filter(|_| standing(target).is_some());
        let landed = match &picked {
            Some(seen) => {
                replace_if(target, bytes, || standing(target).as_ref() == Some(seen))?
                    == Put::Replaced
            }
            None => made_new(target, bytes)?,
        };
        if landed {
            return Ok(());
        }
        let why = if picked.is_some() { "it changed meanwhile" } else { "it is already there" };
        Err(cannot("write", target, &why))
    }
}
pub fn picked_write(app: &AppHandle, target: &Path, bytes: &[u8]) -> Result<(), String> {
    app.state::<Picked>().write(target, bytes)
}
pub fn within_reach(app: &AppHandle, reach: &Path) {
    if let Some(picked) = app.try_state::<Picked>() {
        picked.0.held().reach.insert(folded(reach));
    }
}
pub fn hear_picks(app: &AppHandle) {
    let heard = app.clone();
    app.asset_protocol_scope().listen(move |event| {
        if let tauri::scope::fs::Event::PathAllowed(path) = event {
            if let Some(picked) = heard.try_state::<Picked>() {
                picked.add(path);
            }
        }
    });
}
fn a_shareable_folder(folder: &Path) -> bool {
    folder.parent().is_some_and(|above| !above.as_os_str().is_empty())
}
#[derive(Default)]
pub struct Seen(HashSet<PathBuf>);
impl Seen {
    pub fn first_time(&mut self, dir: &Path) -> bool {
        self.0.insert(fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf()))
    }
}
#[must_use]
pub fn folder_key(path: &str) -> String {
    folder_key_as(NAMING, path)
}
fn folder_key_as(naming: Naming, path: &str) -> String {
    let spelled = if naming == Naming::Exact { path.to_owned() } else { path.to_lowercase() };
    format!("{:016x}", fnv1a(spelled.as_bytes()))
}
pub fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0000_0100_0000_01b3)
    })
}
pub fn kept_folder(root: &Path, path: &str) -> PathBuf {
    kept_folder_named(root, &folder_key(path), path)
}
fn kept_folder_named(root: &Path, name: &str, path: &str) -> PathBuf {
    let dir = root.join(name);
    let was = root.join(folder_key_as(Naming::Cased, path));
    if !dir.exists() && fs::read_to_string(was.join(ORIGIN)).is_ok_and(|origin| origin == path) {
        let _ = crate::carry::rename_new(&was, &dir);
    }
    dir
}
pub const ORIGIN: &str = "origin.txt";
pub fn relative_to(root: &Path, path: &Path) -> String {
    below(root, path).unwrap_or(path).to_string_lossy().replace('\\', "/")
}
pub fn opened_file(path: &Path) -> std::io::Result<fs::File> {
    crate::pours::finish_at(path)?;
    opened(path, false)
}
pub fn opened_to_pour(path: &Path) -> Option<fs::File> {
    crate::pours::finish_at(path).ok()?;
    opened_as_left(path, true).ok()
}
fn opened_whole(path: &Path, limit: usize) -> std::io::Result<Option<(fs::File, Vec<u8>)>> {
    crate::pours::finish_at(path)?;
    Ok(whole_as_left(path, limit, true).ok())
}
fn opened_as_left(path: &Path, pour: bool) -> std::io::Result<fs::File> {
    if fs::symlink_metadata(path)?.is_file() {
        opened(path, pour)
    } else {
        Err(std::io::Error::other("not a plain file"))
    }
}
pub(crate) fn whole_as_left(
    path: &Path,
    limit: usize,
    pour: bool,
) -> std::io::Result<(fs::File, Vec<u8>)> {
    let (mut file, mut bytes) = (opened_as_left(path, pour)?, Vec::new());
    (&mut file).take(limit as u64 + 1).read_to_end(&mut bytes)?;
    Ok((file, bytes))
}
fn opened(path: &Path, pour: bool) -> std::io::Result<fs::File> {
    let mut options = raw::opening();
    options.read(true).write(pour);
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.custom_flags(libc::O_NONBLOCK | if pour { libc::O_NOFOLLOW } else { 0 });
    }
    let file = options.open(path)?;
    if file.metadata()?.is_file() {
        Ok(file)
    } else {
        Err(std::io::Error::other("not a file that can be read"))
    }
}
pub const MOST_PICTURE: u64 = 24 * 1024 * 1024;
pub fn at_most(target: &Path, limit: u64) -> Result<Option<Vec<u8>>, String> {
    let read = || {
        let file = opened_file(target)?;
        let size = file.metadata()?.len();
        if size > limit {
            return Ok(None);
        }
        let mut bytes = Vec::with_capacity(usize::try_from(size).unwrap_or_default());
        file.take(limit.saturating_add(1)).read_to_end(&mut bytes)?;
        Ok(u64::try_from(bytes.len()).is_ok_and(|read| read <= limit).then_some(bytes))
    };
    read().map_err(|error: std::io::Error| cannot("read", target, &error))
}
pub fn same_bytes(one: &Path, other: &Path) -> std::io::Result<bool> {
    let (mut one, mut other) = (fs::File::open(one)?, fs::File::open(other)?);
    let next = |file: &mut fs::File| -> std::io::Result<Vec<u8>> {
        let mut piece = Vec::new();
        file.take(1 << 16).read_to_end(&mut piece)?;
        Ok(piece)
    };
    loop {
        let piece = next(&mut one)?;
        if piece != next(&mut other)? {
            return Ok(false);
        }
        if piece.is_empty() {
            return Ok(true);
        }
    }
}
pub fn piece_of(target: &Path, start: u64, most: u64) -> Result<Vec<u8>, String> {
    let read = || {
        let mut file = opened_file(target)?;
        file.seek(SeekFrom::Start(start))?;
        let mut bytes = Vec::new();
        file.take(most).read_to_end(&mut bytes)?;
        Ok(bytes)
    };
    read().map_err(|error: std::io::Error| cannot("read", target, &error))
}
pub fn write_atomically(target: &Path, bytes: &[u8]) -> Result<(), String> {
    written(target, bytes, false)
}
#[cfg_attr(mobile, allow(dead_code))]
pub fn write_privately(target: &Path, bytes: &[u8]) -> Result<(), String> {
    written(target, bytes, true)
}
pub fn write_into_draft(target: &Path, bytes: &[u8]) -> Result<(), String> {
    draft_file(target)
        .and_then(|mut file| file.write_all(bytes).and_then(|()| file.sync_all()))
        .map_err(|error| cannot("write", target, &error))
}
pub fn draft_file(target: impl AsRef<Path>) -> std::io::Result<fs::File> {
    raw::opening().write(true).create(true).truncate(true).open(target)
}
pub fn added_to(own: impl AsRef<Path>) -> std::io::Result<fs::File> {
    raw::opening().create(true).append(true).open(own)
}
pub fn open_again(own: impl AsRef<Path>) -> std::io::Result<fs::File> {
    raw::opening().read(true).append(true).open(own)
}
pub fn lock_file(own: impl AsRef<Path>) -> std::io::Result<fs::File> {
    raw::opening().read(true).write(true).create(true).truncate(false).open(own)
}
#[cfg(target_os = "linux")]
pub fn itself(path: &Path) -> std::io::Result<fs::File> {
    use std::os::unix::fs::OpenOptionsExt as _;
    raw::opening().read(true).custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW).open(path)
}
pub fn stamped(path: impl AsRef<Path>, times: fs::FileTimes) -> std::io::Result<()> {
    #[cfg(windows)]
    let mut options = raw::opening();
    #[cfg(windows)]
    let file = {
        use std::os::windows::fs::OpenOptionsExt as _;
        options.access_mode(windows::Win32::Storage::FileSystem::FILE_WRITE_ATTRIBUTES.0).open(path)
    };
    #[cfg(not(windows))]
    let file = fs::File::open(path);
    file?.set_times(times)
}
pub fn write_in_place(target: &Path, bytes: &[u8]) -> Result<(), String> {
    into_place(target, bytes, |file| poured(file, bytes, cfg!(windows)))
}
fn into_place(
    target: &Path,
    bytes: &[u8],
    pour: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
) -> Result<(), String> {
    let opened = opened_whole(target, crate::pours::MOST);
    let Some((file, old)) = opened.map_err(|error| cannot("save", target, &error))? else {
        return write_atomically(target, bytes);
    };
    match into_file(target, file, &old, bytes, pour, || true)? {
        Put::Changed => write_atomically(target, bytes),
        Put::InPlace | Put::Replaced => Ok(()),
    }
}
#[derive(Debug, PartialEq, Eq)]
pub enum Put {
    InPlace,
    Replaced,
    Changed,
}
pub fn pour_into(
    target: &Path,
    file: fs::File,
    old: &[u8],
    bytes: &[u8],
    still: impl Fn() -> bool,
) -> Result<Put, String> {
    into_file(target, file, old, bytes, |file| poured(file, bytes, cfg!(windows)), still)
}
fn holds(file: &mut fs::File, old: &[u8]) -> bool {
    let mut now = Vec::with_capacity(old.len());
    let read = file.rewind().and_then(|()| file.take(old.len() as u64 + 1).read_to_end(&mut now));
    read.is_ok() && now == old
}
fn into_file(
    target: &Path,
    mut file: fs::File,
    old: &[u8],
    bytes: &[u8],
    pour: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
    still: impl Fn() -> bool,
) -> Result<Put, String> {
    let Some(log) = crate::pours::begun(target, old, bytes) else {
        return replace_if(target, bytes, move || still() && holds(&mut file, old));
    };
    if !still() || !holds(&mut file, old) {
        crate::pours::ended(&log);
        return Ok(Put::Changed);
    }
    let Err(error) = file.rewind().and_then(|()| pour(&mut file)) else {
        drop(file);
        crate::pours::ended(&log);
        return Ok(Put::InPlace);
    };
    let torn = file.rewind().and_then(|()| poured(&mut file, old, true)).is_err();
    let ours = move || still() && (torn || holds(&mut file, old));
    let saved = match replace_if(target, bytes, ours) {
        Ok(Put::Changed) => Err(cannot("save", target, &error)),
        saved => saved,
    };
    if torn && saved.is_err() {
        crate::pours::waits(log, target);
    } else {
        crate::pours::ended(&log);
    }
    saved
}
pub(crate) trait Pourable: Write {
    fn size(&self) -> std::io::Result<u64>;
    fn shrink(&mut self, to: u64) -> std::io::Result<()>;
    fn sync(&mut self) -> std::io::Result<()>;
}
impl Pourable for fs::File {
    fn size(&self) -> std::io::Result<u64> {
        self.metadata().map(|meta| meta.len())
    }
    fn shrink(&mut self, to: u64) -> std::io::Result<()> {
        self.set_len(to)
    }
    fn sync(&mut self) -> std::io::Result<()> {
        self.sync_all()
    }
}
pub(crate) fn poured(
    file: &mut impl Pourable,
    bytes: &[u8],
    shrink_first: bool,
) -> std::io::Result<()> {
    let length = bytes.len() as u64;
    if shrink_first && file.size()? > length {
        file.shrink(length)?;
    }
    file.write_all(bytes)?;
    if !shrink_first && file.size()? > length {
        file.shrink(length)?;
    }
    file.sync()
}
fn written(target: &Path, bytes: &[u8], private: bool) -> Result<(), String> {
    let Err(error) = replaced(target, bytes, private)? else { return Ok(()) };
    let held = if held_open(&error) { opened_whole(target, crate::pours::MOST) } else { Ok(None) };
    let unsaved = |error| cannot("save", target, &error);
    let Some((file, old)) = held.map_err(unsaved)? else { return Err(unsaved(error)) };
    match pour_into(target, file, &old, bytes, || true)? {
        Put::Changed => Err(unsaved(error)),
        Put::InPlace | Put::Replaced => Ok(()),
    }
}
pub fn replace_if(
    target: &Path,
    bytes: &[u8],
    still: impl FnOnce() -> bool,
) -> Result<Put, String> {
    let temp = staged(target, bytes, false)?;
    if !still() {
        return Ok(Put::Changed);
    }
    let done = crate::carry::replace(&temp, target);
    done.map(|()| Put::Replaced).map_err(|error| cannot("save", target, &error))
}
pub(crate) fn replaced(
    target: &Path,
    bytes: &[u8],
    private: bool,
) -> Result<std::io::Result<()>, String> {
    Ok(crate::carry::replace(&staged(target, bytes, private)?, target))
}
pub(crate) fn held_open(error: &std::io::Error) -> bool {
    cfg!(windows) && matches!(error.raw_os_error(), Some(5 | 32 | 33))
}
pub(crate) fn temp_beside(target: &Path) -> Result<PathBuf, String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("{} has no folder to write into", target.display()))?;
    Ok(parent.join(format!(
        ".{}.{}-{}.orden.tmp",
        temp_stem(target),
        std::process::id(),
        WRITES.fetch_add(1, Ordering::Relaxed)
    )))
}
pub struct Draft(PathBuf);
impl Draft {
    pub fn beside(target: &Path) -> Result<Self, String> {
        temp_beside(target).map(Self)
    }
    pub fn alone(name: &str, bytes: &[u8]) -> std::io::Result<Self> {
        let path = std::env::temp_dir().join(name);
        let mut file = made_for(true).create_new(true).open(&path)?;
        let draft = Self(path);
        file.write_all(bytes)?;
        Ok(draft)
    }
}
impl std::ops::Deref for Draft {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}
impl Drop for Draft {
    fn drop(&mut self) {
        let _ = raw::remove_file(&self.0);
    }
}
fn staged(target: &Path, bytes: &[u8], private: bool) -> Result<Draft, String> {
    let temp = Draft::beside(target)?;
    spill(&temp, bytes, private).map(|()| temp)
}
const TEMP_STEM: usize = 64;
fn temp_stem(target: &Path) -> &str {
    crate::letters::within(target.file_name().and_then(OsStr::to_str).unwrap_or("file"), TEMP_STEM)
}
fn made_for(private: bool) -> fs::OpenOptions {
    let mut options = raw::opening();
    options.write(true);
    #[cfg(unix)]
    if private {
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    }
    #[cfg(not(unix))]
    let _ = private;
    options
}
fn spill(temp: &Path, bytes: &[u8], private: bool) -> Result<(), String> {
    let opened = made_for(private).create(true).truncate(true).open(temp);
    let mut file = opened.map_err(|error| cannot("write", temp, &error))?;
    file.write_all(bytes).map_err(|error| cannot("write", temp, &error))?;
    file.sync_all().map_err(|error| cannot("finish writing", temp, &error))
}
pub fn free_spot(path: &Path, is_file: bool) -> PathBuf {
    first_spot(path, is_file, |one| !taken(one, is_file))
}
pub fn first_spot(path: &Path, is_file: bool, fits: impl Fn(&Path) -> bool) -> PathBuf {
    if fits(path) {
        return path.to_path_buf();
    }
    let parent = path.parent().map_or_else(PathBuf::new, Path::to_path_buf);
    let file_name =
        path.file_name().map_or_else(String::new, |name| name.to_string_lossy().to_string());
    let dot = file_name.rfind('.').filter(|&dot| is_file && dot > 0);
    let (stem, extension) =
        dot.and_then(|dot| file_name.split_at_checked(dot)).unwrap_or((&file_name, ""));
    let mut counter = 2;
    loop {
        let candidate = parent.join(format!("{stem} {counter}{extension}"));
        if fits(&candidate) {
            return candidate;
        }
        counter += 1;
    }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Taken {
    #[default]
    Next,
    Refuse,
}
fn landed(target: &Path, made: std::io::Result<()>) -> Result<bool, String> {
    match made {
        Ok(()) => {
            crate::pours::replaced(target);
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(_) if fs::symlink_metadata(target).is_ok() => Ok(false),
        Err(error) => Err(cannot("create", target, &error)),
    }
}
pub fn made_new(target: &Path, bytes: &[u8]) -> Result<bool, String> {
    let temp = staged(target, bytes, false)?;
    landed(target, crate::carry::rename_new(&temp, target))
}
pub fn claimed(
    path: &Path,
    bytes: Option<&[u8]>,
    ours: impl Fn(&Path) -> bool,
) -> Result<PathBuf, String> {
    claimed_as(path, bytes, Taken::Next, ours)?
        .ok_or_else(|| format!("{} is already there", path.display()))
}
pub fn claimed_as(
    path: &Path,
    bytes: Option<&[u8]>,
    taken_then: Taken,
    ours: impl Fn(&Path) -> bool,
) -> Result<Option<PathBuf>, String> {
    let temp = bytes.map(|bytes| staged(path, bytes, false)).transpose()?;
    let failed = std::cell::Cell::new(None);
    let refused = std::cell::Cell::new(false);
    let held = || match taken_then {
        Taken::Next => false,
        Taken::Refuse => {
            refused.set(true);
            true
        }
    };
    let spot = first_spot(path, temp.is_some(), |one| {
        if ours(one) {
            return true;
        }
        if temp.is_some() && taken(one, true) {
            return held();
        }
        let made = match &temp {
            Some(temp) => crate::carry::rename_new(temp, one),
            None => fs::create_dir(one).and_then(|()| {
                crate::carry::settled(one).inspect_err(|_| drop(raw::remove_dir(one)))
            }),
        };
        match landed(one, made) {
            Ok(true) => true,
            Ok(false) => held(),
            Err(error) => {
                failed.set(Some(error));
                true
            }
        }
    });
    match failed.into_inner() {
        Some(error) => Err(error),
        None => Ok((!refused.get()).then_some(spot)),
    }
}
#[cfg(any(test, feature = "testing"))]
pub fn put(target: impl AsRef<Path>, bytes: impl AsRef<[u8]>) -> std::io::Result<()> {
    draft_file(target)?.write_all(bytes.as_ref())
}
#[cfg(any(test, feature = "testing"))]
pub fn file_link(target: &Path, link: &Path) -> bool {
    #[cfg(unix)]
    let made = std::os::unix::fs::symlink(target, link);
    #[cfg(windows)]
    let made = std::os::windows::fs::symlink_file(target, link);
    made.is_ok()
}
#[cfg(all(any(test, feature = "testing"), unix))]
pub fn link_to(target: &Path, link: &Path) {
    std::os::unix::fs::symlink(target, link).expect("a link");
}
#[cfg(all(any(test, feature = "testing"), windows))]
pub fn link_to(target: &Path, link: &Path) {
    if std::os::windows::fs::symlink_dir(target, link).is_ok() {
        return;
    }
    let made = crate::outside::command("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(link)
        .arg(target)
        .output()
        .expect("cmd");
    assert!(made.status.success(), "{made:?}");
}
pub fn own_folders(app: &AppHandle) -> Vec<PathBuf> {
    let paths = app.path();
    [
        paths.app_config_dir(),
        paths.app_data_dir(),
        paths.app_local_data_dir(),
        paths.app_cache_dir(),
        paths.app_log_dir(),
    ]
    .into_iter()
    .flatten()
    .collect()
}
pub fn real_entry(path: &Path) -> PathBuf {
    match (path.parent(), path.file_name()) {
        (Some(folder), Some(name)) => real(folder).join(name),
        _ => real(path),
    }
}
pub fn real(path: &Path) -> PathBuf {
    real_past(path, 40)
}
fn real_past(path: &Path, links: u8) -> PathBuf {
    let mut rest = Vec::new();
    let mut at = path;
    loop {
        let found = fs::canonicalize(at).ok().or_else(|| {
            let target = fs::read_link(at).ok().filter(|_| links > 0)?;
            Some(real_past(&at.parent()?.join(target), links - 1))
        });
        if let Some(found) = found {
            return rest
                .iter()
                .rev()
                .fold(found, |whole, part: &std::ffi::OsString| whole.join(part));
        }
        match (at.parent(), at.file_name()) {
            (Some(parent), Some(name)) => {
                rest.push(name.to_os_string());
                at = parent;
            }
            _ => return path.to_path_buf(),
        }
    }
}
#[cfg(unix)]
pub fn disk_of(path: &Path) -> Option<u64> {
    use std::os::unix::fs::MetadataExt as _;

    path.ancestors().find_map(|one| fs::metadata(one).ok()).map(|one| one.dev())
}
#[cfg(windows)]
pub fn disk_of(_: &Path) -> Option<u64> {
    None
}
#[cfg(unix)]
pub fn same_entry(one: &Path, other: &Path) -> bool {
    use std::os::unix::fs::MetadataExt as _;

    match (fs::symlink_metadata(one), fs::symlink_metadata(other)) {
        (Ok(one), Ok(other)) => {
            one.dev() == other.dev()
                && one.ino() == other.ino()
                && (one.is_dir() || one.nlink() == 1)
        }
        _ => false,
    }
}
#[cfg(windows)]
pub fn same_entry(one: &Path, other: &Path) -> bool {
    use windows::Win32::Storage::FileSystem::{
        FileIdInfo, FileStandardInfo, FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_INFO,
        FILE_STANDARD_INFO,
    };
    let entry = |path: &Path| {
        let open = looked_at(path, FILE_FLAG_OPEN_REPARSE_POINT.0).ok()?;
        let kind: FILE_STANDARD_INFO = told(&open, FileStandardInfo)?;
        let alone = kind.Directory.as_bool() || kind.NumberOfLinks == 1;
        alone.then(|| told::<FILE_ID_INFO>(&open, FileIdInfo))
    };
    match (entry(one), entry(other)) {
        (Some(None), Some(None)) => same_real_name(one, other),
        (Some(one), Some(other)) => one == other,
        _ => false,
    }
}
#[cfg(any(windows, test))]
fn same_real_name(one: &Path, other: &Path) -> bool {
    let real = |path: &Path| fs::canonicalize(path).ok().filter(|_| !path.is_symlink());
    real(one).is_some_and(|one| real(other) == Some(one))
}
#[cfg(windows)]
pub(crate) fn looked_at(path: &Path, more: u32) -> std::io::Result<fs::File> {
    use std::os::windows::fs::OpenOptionsExt as _;
    use windows::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_READ_ATTRIBUTES};

    raw::opening()
        .access_mode(FILE_READ_ATTRIBUTES.0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | more)
        .open(path)
}
#[cfg(windows)]
#[allow(unsafe_code)]
pub(crate) fn told<T: Default>(
    open: &fs::File,
    what: windows::Win32::Storage::FileSystem::FILE_INFO_BY_HANDLE_CLASS,
) -> Option<T> {
    use std::os::windows::io::AsRawHandle as _;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::GetFileInformationByHandleEx;
    #[repr(C, align(8))]
    struct Said<T>(T);

    let mut said = Said(T::default());
    let size = u32::try_from(std::mem::size_of::<T>()).ok()?;
    let into = std::ptr::from_mut(&mut said.0).cast::<std::ffi::c_void>();
    unsafe { GetFileInformationByHandleEx(HANDLE(open.as_raw_handle()), what, into, size) }.ok()?;
    Some(said.0)
}
#[cfg(all(any(test, feature = "testing"), any(target_os = "linux", target_os = "macos")))]
pub fn pipe_in(folder: &Path) -> PathBuf {
    let pipe = folder.join("pipe.txt");
    let made = crate::outside::command("mkfifo").arg(&pipe).status().expect("mkfifo ran");
    assert!(made.success());
    pipe
}
#[cfg(test)]
mod tests {
    use super::{
        a_shareable_folder, at_most, copy_held, drop_held, fnv1a, folded, folder_key,
        folder_key_as, folder_named, free_spot, held_paper, highlights_of, is_base, is_canvas,
        is_markdown, is_pages, is_pdf, is_shortcut, judged, judged_as, judged_below, judged_beyond,
        judged_own, judged_space, kept_folder_named, lies, lies_as, move_with, paper_of,
        parts_between, path_key_as, piece_of, same_path, space_or_pad, space_root,
        stripped_by_win32, this_computer, unspoken, upcased, write_atomically, Naming, Picked, Place,
        ORIGIN,
    };
    #[cfg(unix)]
    use super::{link_to, stays_in_space, walked};
    use std::ffi::OsStr;
    use std::path::{Component, Path, PathBuf};

    #[test]
    fn a_path_key_is_one_folder_however_it_is_spelled() {
        let key = |naming, path: &str| path_key_as(naming, Path::new(path));
        assert_eq!(key(Naming::Cased, "/Users/a/Photos"), key(Naming::Cased, "/users/A/photos"));
        assert_eq!(key(Naming::Win32, "/Users/a/Photos."), key(Naming::Win32, "/users/a/photos"));
        assert_eq!(key(Naming::Exact, "/a/./b/../c"), key(Naming::Exact, "/a/c"));
        assert_ne!(key(Naming::Exact, "/a/Photos"), key(Naming::Exact, "/a/photos"));
        assert_ne!(key(Naming::Cased, "/a/b"), key(Naming::Cased, "/a/bc"));
        assert_ne!(key(Naming::Cased, "/a/b/c"), key(Naming::Cased, "/a/b"));
    }
    #[test]
    fn a_stream_or_an_alias_is_not_spoken_on_windows() {
        let unsaid =
            |naming, path: &str| Path::new(path).components().any(|part| unspoken(naming, part));
        assert!(unsaid(Naming::Win32, "/a/b.txt:hidden"));
        assert!(unsaid(Naming::Win32, "/a/PROGRA~1/b"));
        assert!(!unsaid(Naming::Win32, "/a/Program Files/b"));
        assert!(!unsaid(Naming::Exact, "/a/b.txt:hidden"));
    }
    #[test]
    fn a_name_windows_would_cut_short_is_known() {
        let normal = |name: &'static str| Component::Normal(name.as_ref());
        for name in ["a.", "a ", "a. .", "..."] {
            assert!(stripped_by_win32(normal(name)), "{name:?}");
        }
        for name in ["a", "a.b", " a", ".a"] {
            assert!(!stripped_by_win32(normal(name)), "{name:?}");
        }
        assert!(!stripped_by_win32(Component::ParentDir));
        assert!(!stripped_by_win32(Component::CurDir));
    }
    #[test]
    fn a_share_of_this_computer_is_known_by_any_of_its_names() {
        for host in ["localhost", "LOCALHOST", "127.0.0.1", "127.1.2.3", "[::1]", "::1", ".", "?"] {
            assert!(this_computer(host, "DESK-7"), "{host}");
        }
        for host in ["0--1.ipv6-literal.net", "desk-7", "Desk-7.home.lan", "0.0.0.0"] {
            assert!(this_computer(host, "DESK-7"), "{host}");
        }
        for host in ["nas", "192.168.1.20", "desk-70", "desk"] {
            assert!(!this_computer(host, "DESK-7"), "{host}");
        }
        assert!(!this_computer("desk-7", ""));
    }
    #[cfg(windows)]
    #[test]
    fn a_path_through_a_share_of_this_computer_is_not_a_name() {
        for path in [
            r"\\localhost\C$\Users\a.md",
            r"\\127.0.0.1\C$\Users\a.md",
            r"\\?\UNC\localhost\C$\Users\a.md",
            r"\\.\UNC\localhost\C$\Users\a.md",
        ] {
            assert_eq!(super::unnamed(Path::new(path)), Some("is not a file name"), "{path}");
        }
        for path in [r"\\nas\share\a.md", r"\\?\UNC\nas\share\a.md", r"C:\Users\a.md"] {
            assert_eq!(super::unnamed(Path::new(path)), None, "{path}");
        }
    }
    #[cfg(windows)]
    #[test]
    fn the_system_says_a_share_of_this_computer_is_here_by_every_name() {
        struct Shared(String);
        impl Drop for Shared {
            fn drop(&mut self) {
                let undo = ["share", &self.0, "/delete", "/y"];
                let _ = std::process::Command::new("net").args(undo).output();
            }
        }
        let dir = tempfile::tempdir().expect("a folder");
        let shared = Shared(format!("here{}", std::process::id()));
        let given = format!("{}={}", shared.0, dir.path().display());
        let done = std::process::Command::new("net")
            .args(["share", &given, "/grant:everyone,full"])
            .output()
            .expect("net");
        assert!(done.status.success(), "{}", String::from_utf8_lossy(&done.stderr));
        let socket = std::net::UdpSocket::bind("0.0.0.0:0").expect("a socket");
        socket.connect("192.0.2.1:9").expect("a route");
        let address = socket.local_addr().expect("an address").ip().to_string();
        let named = std::env::var("COMPUTERNAME").expect("a computer name");
        std::fs::create_dir(dir.path().join("a")).expect("a folder in the share");
        crate::paths::put(dir.path().join("a").join("b.md"), "b").expect("a note in the share");
        for host in ["localhost", "127.0.0.1", &address, &named] {
            let share = PathBuf::from(format!(r"\\?\UNC\{host}\{}\", shared.0));
            for tail in ["", r"a\b.md", r"a\gone\new.md"] {
                let at = share.join(tail);
                assert_eq!(super::served_from_here(&at), Some(true), "{}", at.display());
            }
            for tail in ["a", r"a\b.md"] {
                let (near, far) = (dir.path().join(tail), share.join(tail));
                assert!(super::same_entry(&near, &far), "{}", far.display());
            }
            assert!(!super::same_entry(&dir.path().join("a"), &share), "{host}");
        }
    }
    #[test]
    fn a_disk_that_gives_no_file_id_is_asked_for_the_real_name() {
        use super::same_real_name;

        let dir = tempfile::tempdir().expect("a folder");
        let at = |name: &str| dir.path().join(name);
        crate::paths::put(at("a.md"), "a").expect("a note");
        std::fs::create_dir(at("folder")).expect("a folder in it");
        std::fs::hard_link(at("a.md"), at("b.md")).expect("a second name");
        super::link_to(&at("folder"), &at("link"));
        assert!(same_real_name(&at("a.md"), &at("a.md")));
        #[cfg(windows)]
        assert!(same_real_name(&at("a.md"), &at("A.md")));
        assert!(!same_real_name(&at("a.md"), &at("b.md")));
        assert!(!same_real_name(&at("folder"), &at("link")));
        assert!(!same_real_name(&at("gone"), &at("gone")));
    }
    #[cfg(windows)]
    #[test]
    fn only_an_smb_share_without_loopback_or_a_wsl_share_is_elsewhere() {
        let smb = 0x0002_0000;
        assert_eq!(super::looped_by(smb, 0x31), Some(true));
        assert_eq!(super::looped_by(smb, 0x30), Some(false));
        assert_eq!(super::looped_by(0x0048_0000, 0), Some(false), "wsl 9p");
        for (protocol, kind) in [(0x002E_0000, "dav"), (0x0036_0000, "rdp"), (0, "unnamed")] {
            assert_eq!(super::looped_by(protocol, 0), None, "{kind}");
        }
    }
    #[cfg(windows)]
    #[test]
    fn a_share_is_this_computer_unless_the_system_says_it_is_another() {
        use super::{Place, Rooted};
        let fence = Rooted::served(Path::new(r"C:\Users\me"), r"\\?\C:\Users\me".into(), |_| {
            panic!("a disk of this computer is not asked")
        });
        for (spelled, real) in [
            (r"N:\Users\me\a.md", r"\\?\UNC\nas\music\Users\me\a.md"),
            (r"\\nas\music\Users\me\a.md", r"\\nas\music\Users\me\a.md"),
        ] {
            let asked = |answer: Option<bool>| {
                Rooted::served(Path::new(spelled), real.into(), |asked| {
                    assert_eq!(asked, Path::new(real), "{real}");
                    answer
                })
            };
            assert_eq!(asked(Some(false)).within(&fence), Place::Out, "{real}");
            assert_eq!(asked(Some(false)).unread(), None, "{real}");
            for here in [Some(true), None] {
                assert_eq!(asked(here).within(&fence), Place::Unsure, "{real} {here:?}");
                assert_eq!(asked(here).unread(), Some("is not a file name"), "{real} {here:?}");
            }
        }
    }
    #[test]
    fn a_device_name_is_reserved_however_it_is_written() {
        for name in ["COM¹", "LPT².md", "CONIN$", "conout$.md", "CON .md", "COM0"] {
            assert!(super::is_reserved(name), "{name}");
        }
        for name in ["CONSOLE.md", "COM10", "Con Law.md"] {
            assert!(!super::is_reserved(name), "{name}");
        }
    }
    #[test]
    fn reads_a_file_whole_and_stops_at_the_ceiling() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("shot.png");
        crate::paths::put(&target, b"a picture").expect("the file");
        assert_eq!(at_most(&target, 64), Ok(Some(b"a picture".to_vec())));
        assert_eq!(at_most(&target, 9), Ok(Some(b"a picture".to_vec())));
        assert_eq!(at_most(&target, 8), Ok(None));
        assert!(at_most(&dir.path().join("gone.png"), 64).is_err());
        assert_eq!(piece_of(&target, 2, 4), Ok(b"pict".to_vec()));
        assert_eq!(piece_of(&target, 6, 64), Ok(b"ure".to_vec()));
        assert_eq!(piece_of(&target, 9, 64), Ok(Vec::new()));
        assert!(piece_of(&dir.path().join("gone.png"), 0, 64).is_err());
    }
    fn path(parts: &[&str]) -> PathBuf {
        parts.iter().collect()
    }
    #[test]
    fn a_variable_says_where_the_spaces_are_and_wins() {
        let absolute = if cfg!(windows) {
            path(&[r"C:\", "probe", "notes"])
        } else {
            path(&["/", "probe", "notes"])
        };
        let said = folder_named(Some(absolute.as_os_str())).expect("an absolute path");
        assert_eq!(said, absolute);
        assert!(!said.ends_with("Orden"));
    }
    #[cfg(desktop)]
    #[test]
    fn a_new_install_keeps_its_spaces_in_app_data_and_nobody_s_move() {
        let root = |parts: &[&str]| {
            let mut all = vec![if cfg!(windows) { r"C:\" } else { "/" }];
            all.extend_from_slice(parts);
            path(&all)
        };
        let fresh = root(&["data", "so.orden.Orden", "Spaces"]);
        let former = root(&["home", "Documents", "Former"]);
        for said in [None, Some(""), Some("Spaces"), fresh.to_str()] {
            let at = super::spaces_at(said, fresh.clone(), std::slice::from_ref(&former));
            assert_eq!(at, (fresh.clone(), None));
        }
    }
    #[cfg(desktop)]
    #[test]
    fn notes_kept_under_the_former_name_open_until_this_name_holds_some() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let fresh = dir.path().join("so.orden.Orden").join("Spaces");
        let formers =
            [dir.path().join("ch.emilvinu.nib").join("Spaces"), dir.path().join("Documents")];
        let at = || super::spaces_at(None, fresh.clone(), &formers).0;
        std::fs::create_dir_all(&formers[0]).expect("an empty folder");
        assert_eq!(at(), fresh);
        for one in formers.iter().rev() {
            std::fs::create_dir_all(one.join("Work")).expect("a space");
            assert_eq!(&at(), one);
        }
        std::fs::create_dir_all(fresh.join("Work")).expect("a space");
        assert_eq!(at(), fresh);
    }
    #[cfg(desktop)]
    #[test]
    fn the_folder_in_documents_is_used_until_a_whole_copy_says_it_came_from_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let (fresh, former) = (dir.path().join("Spaces"), dir.path().join("Former"));
        let vault = dir.path().join("Vault");
        let at = |said: Option<&Path>| {
            let said = said.map(|said| said.to_string_lossy().to_string());
            super::spaces_at(said.as_deref(), fresh.clone(), std::slice::from_ref(&former))
        };
        std::fs::create_dir_all(former.join("Work")).expect("the folder in Documents");
        std::fs::create_dir_all(&fresh).expect("an empty folder");
        let old = (former.clone(), Some(former.clone()));
        assert_eq!(at(None), old);
        assert_eq!(at(Some(&former)), old);
        assert_eq!(at(Some(&vault)), (former.clone(), Some(vault.clone())));
        std::fs::create_dir_all(fresh.join("Work")).expect("a space");
        assert_eq!(at(None), (fresh.clone(), None));
        assert_eq!(at(Some(&former)), old);
        super::SPACES_TAKEN.keep(&fresh, &former.to_string_lossy()).expect("a whole copy");
        assert_eq!(at(None), (fresh.clone(), Some(former.clone())));
        assert_eq!(at(Some(&former)), (fresh.clone(), Some(former.clone())));
        assert_eq!(at(Some(&vault)), (fresh.clone(), Some(vault.clone())));
        assert_eq!(at(Some(&fresh)), (fresh.clone(), None));
        crate::kept::delete_own_file(super::SPACES_TAKEN.at(&fresh)).expect("the file");
        std::fs::create_dir(super::SPACES_TAKEN.at(&fresh)).expect("one that cannot be read");
        assert_eq!(at(Some(&former)), (fresh.clone(), None));
    }
    #[cfg(desktop)]
    #[test]
    fn a_kept_answer_naming_somebody_else_s_folder_is_outside() {
        let root = |parts: &[&str]| {
            let mut all = vec![if cfg!(windows) { r"C:\" } else { "/" }];
            all.extend_from_slice(parts);
            path(&all)
        };
        let fresh = root(&["data", "so.orden.Orden", "Spaces"]);
        let former = root(&["home", "Documents", "Former"]);
        let formers = std::slice::from_ref(&former);
        let said = |at: &Path| format!("{}\n", at.to_string_lossy());
        let outside = |said: Option<&str>| super::outside_folder(said, &fresh, formers);
        assert_eq!(outside(Some(&said(&fresh))), None);
        assert_eq!(outside(Some(&said(&former))), None);
        assert_eq!(outside(Some("Spaces")), None);
        assert_eq!(outside(None), None);
        let vault = root(&["home", "Obsidian", "Vault"]);
        assert_eq!(outside(Some(&said(&vault))), Some(vault.clone()));
        let within = root(&["home", "Documents", "Former", "Work"]);
        assert_eq!(outside(Some(&said(&within))), Some(within));
        assert_eq!(super::outside_folder(Some(&said(&former)), &fresh, &[]), Some(former.clone()));
    }
    #[test]
    fn a_variable_that_names_no_absolute_folder_is_ignored() {
        assert!(folder_named(None).is_none());
        assert!(folder_named(Some(OsStr::new(""))).is_none());
        assert!(folder_named(Some(OsStr::new("notes"))).is_none());
        assert!(folder_named(Some(OsStr::new("./notes"))).is_none());
        assert!(folder_named(Some(OsStr::new("../notes"))).is_none());
        assert!(folder_named(Some(OsStr::new("Documents/Orden"))).is_none());
    }
    #[test]
    fn orden_s_own_folders_are_every_folder_the_app_keeps_for_itself() {
        let source = include_str!("paths.rs");
        let body = source
            .split("pub fn own_folders")
            .nth(1)
            .and_then(|rest| rest.split("\n}\n").next())
            .expect("own_folders");
        for kept in
            ["app_config_dir", "app_data_dir", "app_local_data_dir", "app_cache_dir", "app_log_dir"]
        {
            assert!(body.contains(kept), "{kept}");
        }
    }
    #[test]
    fn folds_a_path_down_to_where_it_points() {
        assert_eq!(folded(&path(&["a", ".", "b"])), path(&["a", "b"]));
        assert_eq!(folded(&path(&["a", "b", "..", "c"])), path(&["a", "c"]));
        assert_eq!(folded(&path(&["a", "..", "..", "b"])), path(&["b"]));
    }
    fn inside(root: &Path, path: &Path) -> bool {
        lies(root, path) == Place::In
    }
    #[test]
    fn a_path_is_inside_the_folder_it_starts_with() {
        let root = path(&["notes", "Orden"]);
        assert!(inside(&root, &root));
        assert!(inside(&root, &path(&["notes", "Orden", "Work", "a.md"])));
        assert!(!inside(&root, &path(&["notes", "Nibble", "a.md"])));
        assert!(!inside(&root, &path(&["notes"])));
    }
    #[test]
    fn climbing_out_of_the_folder_does_not_count_as_inside() {
        let root = path(&["notes", "Orden"]);
        assert!(!inside(&root, &path(&["notes", "Orden", "..", "secret.md"])));
        assert!(!inside(&root, &path(&["notes", "Orden", "Work", "..", "..", "secret.md"])));
        assert!(inside(&root, &path(&["notes", "Orden", "Work", "..", "Home", "a.md"])));
    }
    #[test]
    fn nothing_is_inside_a_folder_with_no_name() {
        assert_eq!(lies(Path::new(""), &path(&["a"])), Place::Unsure);
    }
    #[test]
    fn the_gate_takes_a_path_inside_the_spaces_folder_and_nothing_else() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str]| judged(&root, &path(one).to_string_lossy());
        let note = ["Documents", "Orden", "Work", "a.md"];
        assert_eq!(said(&note), Ok(path(&note)));
        assert!(said(&["Documents", "Orden"]).is_ok());
        assert!(said(&["Documents", "Secrets", "a.md"]).is_err());
        assert!(said(&["Documents", "Nibble", "a.md"]).is_err());
        assert!(said(&["Documents"]).is_err());
        assert!(judged(&root, "").is_err());
    }
    #[test]
    fn neither_a_space_nor_what_holds_the_spaces_is_moved_or_taken_away_as_a_folder() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str]| judged_below(&root, &path(one).to_string_lossy());
        assert!(said(&["Documents", "Orden"]).is_err());
        assert!(said(&["Documents", "Orden", "Work", ".."]).is_err());
        assert!(said(&["Documents", "Orden", ".orden"]).is_err());
        assert!(said(&["Documents", "Orden", ".orden", "Work", "Work"]).is_ok());
        assert!(said(&["Documents", "Orden", ".orden", ".work", "Work"]).is_ok());
        assert!(said(&["Documents", "Orden", "Work"]).is_err());
        assert!(said(&["Documents", "Orden", "Work", "Old", ".."]).is_err());
        assert!(said(&["Documents", "Orden", "Work", "Old"]).is_ok());
        assert!(said(&["Documents", "Orden", ".moving"]).is_ok());
        let own = |one: &[&str]| judged_own(&root, &path(one).to_string_lossy()).is_ok();
        assert!(own(&["Documents", "Orden", ".orden", ".work", "Work"]));
        assert!(own(&["Documents", "Orden", "Work", ".1-2.orden.tmp"]));
        assert!(!own(&["Documents", "Orden", "Work", "Old"]));
        assert!(!own(&["Documents", "Orden", ".orden"]));
    }
    #[test]
    fn the_gate_refuses_a_path_that_climbs_out_of_the_spaces_folder() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str]| judged(&root, &path(one).to_string_lossy());
        assert!(said(&["Documents", "Orden", "..", "secret.md"]).is_err());
        assert!(said(&["Documents", "Orden", "Work", "..", "..", "..", "secret.md"]).is_err());
        assert!(said(&["Documents", "Orden", "Work", "..", "Home", "a.md"]).is_ok());
    }
    #[test]
    fn the_gate_refuses_the_trash_it_stands_beside() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str]| judged(&root, &path(one).to_string_lossy());
        assert!(said(&[".trash"]).is_err());
        assert!(said(&["Documents", "Orden", ".trash"]).is_err());
        assert!(said(&["Documents", "Orden", ".trash", "1-0", "a.md"]).is_err());
        assert!(said(&["Documents", "Orden", ".trashy.md"]).is_ok());
    }
    #[test]
    fn the_gate_refuses_a_stream_only_where_a_colon_is_one() {
        let root = path(&["Documents", "Orden"]);
        let said = |naming| {
            judged_as(
                naming,
                &root,
                &path(&["Documents", "Orden", "Work", "a.md:x.md"]).to_string_lossy(),
            )
        };
        assert!(said(Naming::Win32).is_err());
        assert!(said(Naming::Cased).is_ok());
        assert!(said(Naming::Exact).is_ok());
    }
    #[test]
    fn the_gate_refuses_the_trash_however_the_file_system_spells_it() {
        let root = path(&["Documents", "Orden"]);
        let said = |naming, one: &[&str]| {
            let mut parts = vec!["Documents", "Orden"];
            parts.extend_from_slice(one);
            judged_as(naming, &root, &path(&parts).to_string_lossy())
        };
        for naming in [Naming::Cased, Naming::Win32] {
            for trash in [&[".TRASH", "1-0", "a.md"][..], &[".Trash"], &[".tra\u{17f}h"]] {
                assert!(said(naming, trash).is_err(), "{naming:?} {trash:?}");
            }
            assert!(said(naming, &["Work", "Plan.md"]).is_ok(), "{naming:?}");
            assert!(said(naming, &[".trashy.md"]).is_ok(), "{naming:?}");
        }
        for trash in [
            &[".trash."][..],
            &[".trash "],
            &[".trash. ."],
            &[".trash.", "x.md"],
            &[".trash::$INDEX_ALLOCATION"],
            &[".trash:x"],
            &["TRASH~1", "1-0", "a.md"],
            &["Work", "Plan.md:hidden"],
        ] {
            assert!(said(Naming::Win32, trash).is_err(), "{trash:?}");
        }
        assert!(said(Naming::Win32, &["...", "a.md"]).is_ok());
        assert!(said(Naming::Exact, &[".TRASH", "a.md"]).is_ok());
        assert!(said(Naming::Exact, &[".trash.", "a.md"]).is_ok());
    }
    #[test]
    fn a_short_name_in_the_folder_guarded_is_no_bar() {
        let root = path(&["Users", "RUNNER~1", "Temp", "Orden"]);
        let under = path(&["Users", "RUNNER~1", "Temp", "Orden", "Work", "Plan.md"]);
        let alias = path(&["Users", "RUNNER~1", "Temp", "Orden", "WORK~1", "Plan.md"]);
        let stream = path(&["Users", "RUNNER~1", "Temp", "Orden", "Plan.md:hidden"]);
        let beside = path(&["Users", "RUNNER~1", "Temp", "Else"]);
        let other = path(&["Users", "runneradmin", "Temp", "Orden"]);
        for (path, place) in [
            (&under, Place::In),
            (&root, Place::In),
            (&alias, Place::Unsure),
            (&stream, Place::Unsure),
            (&beside, Place::Out),
            (&other, Place::Unsure),
        ] {
            assert_eq!(lies_as(Naming::Win32, &root, path), place, "{}", path.display());
        }
        assert_eq!(lies_as(Naming::Win32, &other, &under), Place::Unsure);
        assert_eq!(lies_as(Naming::Win32, &under, &root), Place::Out);
    }
    #[cfg(windows)]
    #[test]
    fn spaces_on_a_share_of_this_computer_are_read_and_their_trash_is_not() {
        for root in [r"\\localhost\notes\Orden", r"\\?\UNC\localhost\notes\Orden"] {
            let root = Path::new(root);
            let said =
                |one: &str| judged_as(Naming::Win32, root, &format!(r"{}\{one}", root.display()));
            assert!(said(r"Work\Plan.md").is_ok(), "{}", root.display());
            assert!(said(r".trash\1-0\a.md").is_err(), "{}", root.display());
            assert!(judged_below(root, &root.join(r"Work\Old").to_string_lossy()).is_ok());
            assert!(judged_below(root, &root.join("Work").to_string_lossy()).is_err());
        }
    }
    #[test]
    fn containment_folds_case_no_wider_than_the_file_system() {
        let root = path(&["Users", "kim", "Orden"]);
        let kelvin = path(&["Users", "\u{212a}im", "Orden", "x.md"]);
        let upper = path(&["Users", "KIM", "Orden", "x.md"]);
        assert_eq!(lies_as(Naming::Win32, &root, &kelvin), Place::Out);
        assert_eq!(lies_as(Naming::Win32, &root, &upper), Place::In);
        assert_eq!(lies_as(Naming::Exact, &root, &upper), Place::Out);
        assert_eq!(upcased("stra\u{df}e"), "STRA\u{df}E");
    }
    #[test]
    fn a_space_is_a_folder_directly_inside_the_spaces_folder() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str]| judged_space(&root, &path(one).to_string_lossy());
        assert!(said(&["Documents", "Orden", "Work"]).is_ok());
        assert!(said(&["Documents", "Orden", "Work", "2026"]).is_err());
        assert!(said(&["Documents", "Orden"]).is_err());
        assert!(said(&["Documents"]).is_err());
        assert!(said(&["Documents", "Orden", ".trash"]).is_err());
    }
    #[test]
    fn the_folder_of_a_scratchpad_is_followed_like_a_space_and_nothing_beside_it_is() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str]| {
            let inside = path(&["Documents", "Orden", ".orden"]).join(one.iter().collect::<PathBuf>());
            space_or_pad(&root, &inside.to_string_lossy()).is_ok()
        };
        assert!(said(&[".pads", "ida"]));
        assert!(!said(&[".pads"]));
        assert!(!said(&[".pads", ".ida"]));
        assert!(!said(&[".pads", "ida", "More"]));
        assert!(!said(&[".pads", "..", "ida"]));
        assert!(!said(&["Notes"]));
        assert!(space_or_pad(&root, &root.join("Work").to_string_lossy()).is_ok());
        assert!(judged_space(&root, &root.join(".orden/.pads/ida").to_string_lossy()).is_err());
    }
    #[test]
    fn a_space_outside_ascii_is_a_space_like_any_other() {
        let root = path(&["Documents", "Orden"]);
        assert!(judged(&root, &path(&["Documents", "Orden", "メモ", "考え.md"]).to_string_lossy())
            .is_ok());
        assert!(judged_space(
            &root,
            &path(&["Documents", "Orden", "Ideen über alles"]).to_string_lossy()
        )
        .is_ok());
        assert!(judged(&root, &path(&["Documents", "メモ", "考え.md"]).to_string_lossy()).is_err());
    }
    #[test]
    fn the_top_of_a_disk_is_not_a_folder_a_pick_shares() {
        assert!(a_shareable_folder(&path(&["Users", "me", "Notes"])));
        if cfg!(windows) {
            assert!(!a_shareable_folder(Path::new(r"C:\")));
            assert!(!a_shareable_folder(Path::new(r"\\server\share")));
            assert!(a_shareable_folder(Path::new(r"C:\Notes")));
        } else {
            assert!(!a_shareable_folder(Path::new("/")));
            assert!(a_shareable_folder(Path::new("/Notes")));
        }
        assert!(!a_shareable_folder(Path::new("")));
        assert!(!a_shareable_folder(Path::new("Idea.md")));
    }
    #[test]
    fn nothing_outside_the_spaces_is_let_in_unless_the_way_in_says_so() {
        let root = path(&["Documents", "Orden"]);
        let said = |one: &[&str], beyond: bool| {
            judged_beyond(&root, &path(one).to_string_lossy(), |_| beyond)
        };
        let outside = ["Downloads", "Idea.md"];
        assert!(said(&outside, false).is_err());
        assert_eq!(said(&outside, true), Ok(path(&outside)));
        let note = ["Documents", "Orden", "Work", "a.md"];
        assert_eq!(said(&note, false), Ok(path(&note)));
        assert!(said(&["Documents", "Orden", ".trash", "1-0", "a.md"], true).is_err());
        assert!(said(&["Documents", "Orden", "..", "Downloads", "Idea.md"], false).is_err());
    }
    #[test]
    fn a_path_is_the_same_place_however_it_was_spelled() {
        let file = path(&["config", "custom.css"]);
        assert!(same_path(&file, &path(&["config", ".", "custom.css"])));
        assert!(!same_path(&file, &path(&["config", "custom.css", "x"])));
        assert!(!same_path(&file, &path(&["config"])));
    }
    #[test]
    fn a_pick_reaches_its_own_folder_and_no_further() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let desk = dir.path().join("Desktop");
        std::fs::create_dir_all(&desk).expect("a folder");
        let picked = Picked::default();
        assert!(!picked.reach(&desk.join("Idea.md")));
        picked.add(&desk.join("Idea.md"));
        assert!(picked.reach(&desk.join("Idea.md")));
        assert!(picked.reach(&desk.join("assets").join("one.png")));
        assert!(!picked.reach(&dir.path().join("Elsewhere.md")));
        assert!(!picked.reach(&desk.join("..").join("Elsewhere.md")));
        let bundle = dir.path().join("Idea.textbundle");
        std::fs::create_dir_all(&bundle).expect("a picked folder");
        picked.add(&bundle);
        assert!(picked.reach(&bundle.join("text.md")));
        assert!(!picked.reach(&dir.path().join("Other.md")));
    }
    #[test]
    fn a_picked_file_is_written_only_as_it_was_picked_and_what_was_not_picked_only_where_nothing_is(
    ) {
        let dir = tempfile::tempdir().expect("a temp folder");
        let [out, beside] = ["Plan.pdf", "Other.pdf"].map(|name| dir.path().join(name));
        super::put(&beside, "theirs").expect("a file beside");
        super::put(&out, "old").expect("a file to replace");
        let picked = Picked::default();
        picked.add(&out);
        assert_eq!(picked.write(&out, b"mine"), Ok(()));
        assert!(picked.write(&out, b"mine again").is_err());
        picked.add(&out);
        assert!(picked.write(&beside, b"mine").is_err());
        super::put(&out, "theirs, since").expect("another program");
        assert!(picked.write(&out, b"mine").is_err());
        assert_eq!(std::fs::read(&out).expect("words"), b"theirs, since");
        picked.add(&out);
        assert_eq!(picked.write(&out, b"mine"), Ok(()));
        assert_eq!(std::fs::read(&beside).expect("words"), b"theirs");
    }
    #[test]
    fn names_the_space_a_folder_belongs_to() {
        let spaces = path(&["Documents", "Orden"]);
        let space = path(&["Documents", "Orden", "Notes"]);
        assert_eq!(space_root(&spaces, &space), Some(space.clone()));
        assert_eq!(space_root(&spaces, &space.join("Work")), Some(space.clone()));
        assert_eq!(space_root(&spaces, &space.join("Work").join("2026")), Some(space.clone()));
        assert_eq!(space_root(&spaces, &space.join("Work").join("..")), Some(space));
    }
    #[test]
    fn a_working_folder_of_a_kept_space_is_a_space_of_its_own() {
        let spaces = path(&["Documents", "Orden"]);
        let working = path(&["Documents", "Orden", ".orden", ".work", "Notes"]);
        assert_eq!(space_root(&spaces, &working), Some(working.clone()));
        #[cfg(any(windows, target_os = "macos"))]
        assert_eq!(
            space_root(&spaces, &path(&["documents", "orden", ".ORDEN", ".WORK", "Notes", "a.md"])),
            Some(working.clone())
        );
        assert_eq!(space_root(&spaces, &working.join("Work").join("Plan.md")), Some(working));
        assert_eq!(
            space_root(&spaces, &path(&["Documents", "Orden", ".orden", "Notes"])),
            Some(path(&["Documents", "Orden", ".orden"]))
        );
    }
    #[test]
    fn nothing_outside_the_spaces_folder_belongs_to_a_space() {
        let spaces = path(&["Documents", "Orden"]);
        assert_eq!(space_root(&spaces, &path(&["elsewhere", "notes"])), None);
        assert_eq!(space_root(&spaces, &spaces), None);
    }
    #[test]
    #[cfg(windows)]
    fn windows_paths_differ_in_case_without_differing_in_meaning() {
        assert!(inside(
            Path::new(r"C:\Users\me\Documents\Orden"),
            Path::new(r"c:\users\me\documents\orden\Work\a.md")
        ));
    }
    #[test]
    fn names_a_note_by_its_extension() {
        assert!(is_markdown(Path::new("a/b.md")));
        assert!(is_markdown(Path::new("a/b.MARKDOWN")));
        assert!(!is_markdown(Path::new("a/b.txt")));
        assert!(!is_markdown(Path::new("a/b")));
    }
    #[test]
    fn an_atomic_write_leaves_the_file_and_nothing_else() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("Note.md");
        write_atomically(&target, b"first").expect("the first write");
        write_atomically(&target, b"second").expect("the second write");
        assert_eq!(std::fs::read_to_string(&target).expect("the note"), "second");
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .expect("the folder")
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(left, vec!["Note.md".to_string()]);
    }
    struct Mapped(Vec<u8>);
    impl std::io::Write for Mapped {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            let end = bytes.len().min(self.0.len());
            self.0[..end].copy_from_slice(&bytes[..end]);
            self.0.extend_from_slice(&bytes[end..]);
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    impl super::Pourable for Mapped {
        fn size(&self) -> std::io::Result<u64> {
            Ok(self.0.len() as u64)
        }
        fn shrink(&mut self, _to: u64) -> std::io::Result<()> {
            Err(std::io::Error::other("the file is mapped"))
        }
        fn sync(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    #[test]
    fn a_file_that_may_not_shrink_keeps_its_old_text() {
        let mut file = Mapped(b"a first, longer version".to_vec());
        assert!(super::poured(&mut file, b"second", true).is_err());
        assert_eq!(file.0, b"a first, longer version");
    }
    #[test]
    fn a_file_that_may_not_shrink_still_takes_a_longer_text() {
        let mut file = Mapped(b"short".to_vec());
        super::poured(&mut file, b"a longer one", true).expect("the write");
        assert_eq!(file.0, b"a longer one");
    }
    #[test]
    fn off_windows_the_write_comes_before_the_shrink() {
        let mut file = Mapped(b"a first, longer version".to_vec());
        assert!(super::poured(&mut file, b"second", false).is_err());
        assert_eq!(file.0, b"secondt, longer version");
    }
    #[test]
    fn a_draft_in_the_temp_folder_is_the_run_s_own_and_goes_with_it() {
        let name = format!("orden-draft-{}.html", std::process::id());
        let draft = super::Draft::alone(&name, b"words").expect("a new file");
        assert!(super::Draft::alone(&name, b"again").is_err(), "never written over");
        assert_eq!(std::fs::read_to_string(&*draft).expect("the file"), "words");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let mode = std::fs::metadata(&*draft).expect("its mode").permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        let path = draft.to_path_buf();
        drop(draft);
        assert!(!path.exists());
    }
    #[test]
    fn either_order_leaves_exactly_the_new_text() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("Note.md");
        for shrink_first in [true, false] {
            crate::paths::put(&target, "a first, longer version").expect("the old text");
            let mut file =
                crate::carry::raw::opening().write(true).open(&target).expect("the note");
            super::poured(&mut file, b"second", shrink_first).expect("the write");
            drop(file);
            assert_eq!(std::fs::read_to_string(&target).expect("the note"), "second");
        }
    }
    fn pouring() {
        static STARTED: std::sync::Once = std::sync::Once::new();
        STARTED.call_once(|| {
            let data = std::env::temp_dir().join(format!("orden-pours-{}", std::process::id()));
            let keep = |target: &Path, _: &[u8]| {
                let room = !target.ends_with("Full.md");
                room.then_some(None).ok_or_else(|| "the disk is full".to_owned())
            };
            crate::pours::start(&data, Box::new(keep)).expect("a folder for the logs");
        });
    }
    #[test]
    fn a_torn_note_moves_and_copies_as_its_new_text_or_not_at_all() {
        pouring();
        let ways: [fn(&Path, &Path) -> bool; 4] = [
            |from, to| crate::carry::move_whole(from, to, "move").is_ok(),
            |from, to| crate::carry::copy_whole(from, to).is_ok(),
            |from, to| crate::carry::copy_kept(from, to).is_ok(),
            |from, to| crate::carry::respell(from, to).is_ok(),
        ];
        for (way, taken) in ways.into_iter().enumerate() {
            for (name, whole) in [("Full.md", false), ("Note.md", true)] {
                for folder in [false, true] {
                    let dir = tempfile::tempdir().expect("a temp folder");
                    let (box_, away) = (dir.path().join("Box"), dir.path().join("Away"));
                    std::fs::create_dir(&box_).expect("a folder");
                    let target = box_.join(name);
                    let log = crate::pours::begun(&target, b"the old", b"a new text");
                    crate::paths::put(&target, "a neold").expect("what the cut left");
                    crate::pours::waits(log.expect("a log"), &target);
                    let from = if folder { &box_ } else { &target };
                    assert_eq!(taken(from, &away), whole, "{way} {name} {folder}");
                    let there = if folder { away.join(name) } else { away };
                    let text = std::fs::read_to_string(there).ok();
                    assert_eq!(text.as_deref(), whole.then_some("a new text"), "{way} {name}");
                    assert!(whole || target.exists(), "{way} {name}");
                }
            }
        }
    }
    #[test]
    fn a_torn_note_is_finished_before_anything_reads_it() {
        pouring();
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("Note.md");
        let log = crate::pours::begun(&target, b"the old", b"a new text").expect("a log");
        crate::paths::put(&target, "a neold").expect("what the cut left");
        crate::pours::waits(log, &target);
        assert_eq!(super::at_most(&target, 64), Ok(Some(b"a new text".to_vec())));
        assert_eq!(crate::pours::left_in(dir.path()).len(), 0);
    }
    #[cfg(unix)]
    #[test]
    fn a_torn_note_that_cannot_be_finished_is_neither_read_nor_saved_and_a_whole_one_is_read() {
        use std::os::unix::fs::PermissionsExt as _;
        pouring();
        for (now, whole) in [("a neold", false), ("theirs", true), ("a new text", true)] {
            let dir = tempfile::tempdir().expect("a temp folder");
            let target = dir.path().join("Note.md");
            let log = crate::pours::begun(&target, b"the old", b"a new text").expect("a log");
            crate::paths::put(&target, now).expect("what the cut left");
            let may = |mode| {
                std::fs::set_permissions(&target, std::fs::Permissions::from_mode(mode))
                    .expect("the mode");
            };
            may(0o444);
            crate::pours::waits(log.clone(), &target);
            assert_eq!(super::at_most(&target, 64).is_ok(), whole, "{now}");
            assert_eq!(log.exists(), !whole, "{now}");
            if !whole {
                assert!(super::opened_to_pour(&target).is_none());
                assert!(super::write_in_place(&target, b"a later text").is_err());
                assert_eq!(std::fs::read_to_string(&target).expect("the note"), now);
                may(0o644);
                assert_eq!(super::at_most(&target, 64), Ok(Some(b"a new text".to_vec())));
            }
        }
    }
    #[test]
    fn a_file_that_lands_whole_ends_the_log_of_its_path() {
        pouring();
        let lands: [fn(&Path) -> bool; 2] = [
            |target| write_atomically(target, b"a neold").is_ok(),
            |target| super::made_new(target, b"a neold") == Ok(true),
        ];
        for land in lands {
            let dir = tempfile::tempdir().expect("a temp folder");
            let target = dir.path().join("Note.md");
            let log = crate::pours::begun(&target, b"the old", b"a new text").expect("a log");
            crate::pours::waits(log.clone(), &target);
            assert!(land(&target));
            assert!(!log.exists());
            assert_eq!(super::at_most(&target, 64), Ok(Some(b"a neold".to_vec())));
        }
    }
    #[test]
    fn a_write_that_fails_replaces_the_note_whole() {
        use std::io::Write as _;
        pouring();
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("Note.md");
        crate::paths::put(&target, "a first, longer version").expect("the old text");
        super::into_place(&target, b"second", |file| {
            file.write_all(b"sec")?;
            Err(std::io::Error::other("the file is mapped"))
        })
        .expect("the note replaced");
        assert_eq!(std::fs::read_to_string(&target).expect("the note"), "second");
        assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 1);
    }
    #[test]
    fn a_failed_pour_replaces_the_note_only_while_the_path_names_the_file() {
        use std::io::Write as _;
        pouring();
        let dir = tempfile::tempdir().expect("a temp folder");
        let (target, moved) = (dir.path().join("Note.md"), dir.path().join("Title.md"));
        let old = b"a first, longer version";
        crate::paths::put(&target, old).expect("the old text");
        let pour = |file: &mut std::fs::File| {
            file.write_all(b"sec")?;
            Err(std::io::Error::other("the file is mapped"))
        };
        let renamed = |file: &mut std::fs::File| {
            crate::carry::replace(&target, &moved).expect("the note renamed");
            pour(file)
        };
        let open = || super::opened(&target, true).expect("the note");
        let named = || target.exists();
        assert!(super::into_file(&target, open(), old, b"second", renamed, named).is_err());
        assert_eq!(std::fs::read(&moved).expect("the renamed note"), old);
        assert!(!target.exists() && !crate::pours::log_at(&target).exists());
        crate::carry::replace(&moved, &target).expect("the name back");
        let looks = std::cell::Cell::new(0);
        let theirs = || {
            looks.set(looks.get() + 1);
            looks.get() == 1 || crate::paths::put(&target, "theirs").is_ok()
        };
        assert!(super::into_file(&target, open(), old, b"second", pour, theirs).is_err());
        assert_eq!(std::fs::read(&target).expect("the note"), b"theirs");
        crate::paths::put(&target, old).expect("the old text again");
        let landed = super::into_file(&target, open(), old, b"second", pour, named);
        assert_eq!(landed, Ok(super::Put::Replaced));
        assert_eq!(std::fs::read_to_string(&target).expect("the note"), "second");
        assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 1);
    }
    #[test]
    fn what_another_program_writes_while_a_save_gets_ready_is_not_written_over() {
        pouring();
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("Note.md");
        crate::paths::put(&target, "the old").expect("the old text");
        let file = super::opened(&target, true).expect("the note");
        let theirs = || {
            assert!(crate::pours::log_at(&target).exists(), "looked before the log was down");
            crate::paths::put(&target, "theirs!").is_ok()
        };
        let saved = super::pour_into(&target, file, b"the old", b"ours", theirs);
        assert_eq!(saved, Ok(super::Put::Changed));
        assert_eq!(std::fs::read_to_string(&target).expect("the note"), "theirs!");
        assert!(!crate::pours::log_at(&target).exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_pipe_named_like_a_note_is_neither_waited_on_nor_written_into() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let pipe = super::pipe_in(dir.path());
        let (said, heard) = std::sync::mpsc::channel();
        let read = pipe.clone();
        crate::lane::aside(move || {
            let _ = said.send(super::at_most(&read, 1024).is_err());
        });
        assert_eq!(heard.recv_timeout(std::time::Duration::from_secs(5)), Ok(true));
        let (said, heard) = std::sync::mpsc::channel();
        let written = pipe.clone();
        crate::lane::aside(move || {
            let _ = said.send(super::write_in_place(&written, b"text").is_ok());
        });
        assert_eq!(heard.recv_timeout(std::time::Duration::from_secs(5)), Ok(true));
        assert_eq!(std::fs::read(&pipe).expect("the note"), b"text");
    }
    #[cfg(unix)]
    #[test]
    fn a_save_that_fails_leaves_the_old_text_or_a_log_that_brings_the_new_one() {
        use std::io::Write as _;
        use std::os::unix::fs::PermissionsExt as _;
        pouring();
        let table = [(true, "old", 0, "old"), (false, "sed", 1, "second")];
        for (writable, after, logs, finished) in table {
            let dir = tempfile::tempdir().expect("a temp folder");
            let target = dir.path().join("Note.md");
            crate::paths::put(&target, "old").expect("the old text");
            let may = |mode| {
                std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(mode))
                    .expect("the mode");
            };
            let left = || crate::pours::left_in(dir.path());
            let mut options = crate::carry::raw::opening();
            let file = options.read(true).write(writable).open(&target).expect("the note");
            let pour = |_: &mut std::fs::File| {
                assert!(crate::pours::log_at(&target).exists(), "poured without a log");
                may(0o555);
                crate::carry::raw::opening().write(true).open(&target)?.write_all(b"se")?;
                Err(std::io::Error::other("the file is mapped"))
            };
            let saved = super::into_file(&target, file, b"old", b"second", pour, || true);
            may(0o755);
            assert!(saved.is_err());
            assert_eq!(std::fs::read_to_string(&target).expect("the note"), after);
            assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 1);
            assert_eq!(left().len(), logs);
            crate::pours::finish(&left());
            assert_eq!(std::fs::read_to_string(&target).expect("the note"), finished);
            assert_eq!(left().len(), 0);
        }
    }
    #[test]
    fn an_in_place_write_keeps_the_file() {
        use std::io::{Read as _, Seek as _};

        pouring();
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("Note.md");
        super::write_in_place(&target, b"a first, longer version").expect("the first write");
        let mut held = std::fs::File::open(&target).expect("a reader holding the note");
        super::write_in_place(&target, b"second").expect("the second write");
        let mut through = String::new();
        held.rewind().expect("back to the start");
        held.read_to_string(&mut through).expect("the held file");
        assert_eq!(through, "second");
        let left: Vec<_> = std::fs::read_dir(dir.path())
            .expect("the folder")
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(left, vec!["Note.md".to_string()]);
    }
    #[test]
    #[cfg(unix)]
    fn an_in_place_write_never_writes_through_a_link() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let outside = dir.path().join("outside.md");
        let link = dir.path().join("Note.md");
        crate::paths::put(&outside, "untouched").expect("a file the link points at");
        std::os::unix::fs::symlink(&outside, &link).expect("a link");
        super::write_in_place(&link, b"words").expect("the write");
        assert_eq!(std::fs::read_to_string(&outside).expect("the far file"), "untouched");
        assert_eq!(std::fs::read_to_string(&link).expect("the note"), "words");
        assert!(!std::fs::symlink_metadata(&link).expect("the note").file_type().is_symlink());
    }
    #[test]
    #[cfg(unix)]
    fn a_private_file_is_the_owners_alone() {
        use std::os::unix::fs::PermissionsExt as _;

        let dir = tempfile::tempdir().expect("a temp folder");
        let secret = dir.path().join("automation.json");
        super::write_privately(&secret, b"{}").expect("the private write");
        let mode = std::fs::metadata(&secret).expect("the file").permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }
    #[test]
    #[cfg(windows)]
    fn a_write_lands_past_a_reader_that_holds_the_file_without_sharing_its_deletion() {
        use std::os::windows::fs::OpenOptionsExt as _;

        pouring();
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join("automation.json");
        crate::paths::put(&target, b"{\"port\":0,\"secret\":\"long enough\"}")
            .expect("the harness's file");
        let held = crate::carry::raw::opening()
            .read(true)
            .share_mode(0x1 | 0x2)
            .open(&target)
            .expect("the reader's handle");
        super::write_privately(&target, b"{\"port\":1}").expect("the write past the reader");
        drop(held);
        assert_eq!(std::fs::read(&target).expect("the file"), b"{\"port\":1}");
        let left: Vec<_> = std::fs::read_dir(dir.path()).expect("the folder").flatten().collect();
        assert_eq!(left.len(), 1, "the staged copy is left behind");
    }
    #[test]
    fn a_note_with_the_longest_name_a_disk_allows_can_be_saved() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let target = dir.path().join(format!("{}.md", "a".repeat(240)));
        write_atomically(&target, b"words").expect("the write to land");
        assert_eq!(std::fs::read(&target).expect("the note"), b"words");
    }
    #[test]
    fn a_temp_file_is_named_after_the_front_of_the_note() {
        assert_eq!(super::temp_stem(Path::new("dir/Idea.md")), "Idea.md");
        let long = "\u{1F600}".repeat(40);
        let stem = super::temp_stem(Path::new(&long));
        assert!(stem.len() <= 64, "{} bytes", stem.len());
        assert_eq!(stem, "\u{1F600}".repeat(16));
    }
    #[test]
    fn numbering_goes_before_the_extension_for_files() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        crate::paths::put(here.join("Idea.md"), "").expect("a note");
        crate::paths::put(here.join("Idea 2.md"), "").expect("a second note");
        std::fs::create_dir_all(here.join("Notes")).expect("a folder");
        assert_eq!(free_spot(&here.join("Idea.md"), true), here.join("Idea 3.md"));
        assert_eq!(free_spot(&here.join("Notes"), false), here.join("Notes 2"));
        assert_eq!(free_spot(&here.join("New.md"), true), here.join("New.md"));
    }
    #[test]
    fn names_a_pdf_by_its_extension() {
        assert!(is_pdf(Path::new("a/paper.pdf")));
        assert!(is_pdf(Path::new("a/paper.PDF")));
        assert!(!is_pdf(Path::new("a/paper.pdf.md")));
        assert!(!is_pdf(Path::new("a/paper")));
    }
    #[test]
    fn names_a_canvas_by_its_extension() {
        assert!(is_canvas(Path::new("a/Board.canvas")));
        assert!(is_canvas(Path::new("a/Board.CANVAS")));
        assert!(!is_canvas(Path::new("a/Board.canvas.md")));
        assert!(!is_canvas(Path::new("a/Board")));
        assert!(!is_markdown(Path::new("a/Board.canvas")));
    }
    #[test]
    fn names_a_page_note_by_its_extension() {
        assert!(is_pages(Path::new("a/Journal.pages")));
        assert!(is_pages(Path::new("a/Journal.PAGES")));
        assert!(!is_pages(Path::new("a/Journal.pages.md")));
        assert!(!is_pages(Path::new("a/Journal")));
        assert!(is_base(Path::new("a/Bugs.base")));
        assert!(is_base(Path::new("a/Bugs.BASE")));
        assert!(!is_base(Path::new("a/Bugs.base.md")));
        assert!(!is_canvas(Path::new("a/Journal.pages")));
        assert!(!is_markdown(Path::new("a/Journal.pages")));
    }
    #[test]
    fn names_a_website_by_its_extension() {
        assert!(is_shortcut(Path::new("a/Svelte docs.url")));
        assert!(is_shortcut(Path::new("a/Svelte docs.URL")));
        assert!(is_shortcut(Path::new("a/Safari page.webloc")));
        assert!(!is_shortcut(Path::new("a/Svelte docs.url.md")));
        assert!(!is_shortcut(Path::new("a/Svelte docs")));
        assert!(!is_markdown(Path::new("a/Svelte docs.url")));
        assert!(!is_canvas(Path::new("a/Svelte docs.url")));
        assert!(!is_pages(Path::new("a/Svelte docs.url")));
    }
    #[test]
    fn highlights_sit_beside_the_pdf_under_its_whole_name() {
        assert_eq!(
            highlights_of(&path(&["Orden", "Notes", "paper.pdf"])),
            path(&["Orden", "Notes", "paper.pdf.highlights.json"])
        );
        assert_ne!(highlights_of(Path::new("paper.pdf")), highlights_of(Path::new("paper.PDF")));
    }
    #[test]
    fn a_sidecar_never_leaves_the_folder_its_pdf_is_in() {
        let root = path(&["Documents", "Orden"]);
        let pdf = root.join("Notes").join("paper.pdf");
        assert_eq!(highlights_of(&pdf).parent(), pdf.parent());
        assert!(inside(&root, &highlights_of(&pdf)));
        assert!(!inside(&root, &folded(&root.join("..").join("secret.pdf"))));
    }
    #[test]
    fn the_sidecar_follows_the_pdf_and_goes_with_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let was = here.join("paper.pdf");
        let now = here.join("Reading").join("renamed.pdf");
        std::fs::create_dir_all(here.join("Reading")).expect("a folder");
        crate::paths::put(&was, b"%PDF-1.4").expect("a pdf");
        crate::paths::put(highlights_of(&was), "{}").expect("its highlights");
        move_with(&parts_between(&was, &now, false), &was, &now, "move").expect("the move");
        assert!(!highlights_of(&was).exists());
        assert!(highlights_of(&now).exists());
        drop_held(&now);
        assert!(!highlights_of(&now).exists());
    }
    #[test]
    fn a_pdf_moved_where_old_highlights_lie_brings_its_own() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let was = here.join("paper.pdf");
        let now = here.join("renamed.pdf");
        crate::paths::put(&was, b"%PDF-1.4").expect("a pdf");
        crate::paths::put(highlights_of(&was), "mine").expect("its highlights");
        crate::paths::put(highlights_of(&now), "left over").expect("highlights of a PDF gone");
        move_with(&parts_between(&was, &now, false), &was, &now, "move").expect("the move");
        assert!(!highlights_of(&was).exists());
        assert_eq!(std::fs::read_to_string(highlights_of(&now)).expect("its own"), "mine");
    }
    #[test]
    fn a_page_notes_paper_never_goes_over_a_pdf_already_there() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let lecture = here.join("Lecture.pages");
        let report = here.join("Report.pages");
        crate::paths::put(&lecture, "{}").expect("a notebook");
        crate::paths::put(paper_of(&lecture), b"%PDF lecture").expect("its paper");
        crate::paths::put(paper_of(&report), b"%PDF mine").expect("somebody's own PDF");
        let never = |_: &Path, _: &Path| false;
        assert_eq!(super::paper_in_the_way(&lecture, &report, never), Some(paper_of(&report)));
        assert_eq!(free_spot(&here.join("Report.pages"), true), here.join("Report 2.pages"));
    }
    #[test]
    fn a_page_note_respelled_is_not_in_its_own_way() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let lecture = here.join("Lecture.pages");
        crate::paths::put(paper_of(&lecture), b"%PDF").expect("its paper");
        let same = |_: &Path, _: &Path| true;
        assert_eq!(super::paper_in_the_way(&lecture, &here.join("lecture.pages"), same), None);
        assert_eq!(super::paper_in_the_way(&lecture, &here.join("Elsewhere.pages"), same), None);
        assert_eq!(
            super::paper_in_the_way(&here.join("Idea.md"), &here.join("Note.md"), same),
            None
        );
    }
    #[test]
    fn a_pdf_arriving_never_shows_highlights_left_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let plain = here.join("A.pdf");
        crate::paths::put(&plain, b"%PDF a").expect("a PDF with no highlights");
        let copy = here.join("C.pdf");
        crate::paths::put(highlights_of(&copy), "[\"old\"]").expect("leftovers");
        copy_held(&plain, &copy);
        assert!(!highlights_of(&copy).exists());
    }
    #[test]
    fn a_pdf_never_lands_where_a_page_note_would_take_it_for_its_paper() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let mine = dir.path().join("A");
        let here = dir.path().join("B");
        std::fs::create_dir_all(&mine).expect("A");
        std::fs::create_dir_all(&here).expect("B");
        let note = here.join("Report.pages");
        crate::paths::put(&note, "{}").expect("a notebook of blank sheets");
        let pdf = mine.join("Report.pages.pdf");
        crate::paths::put(&pdf, b"%PDF mine").expect("somebody's own PDF");
        let never = |_: &Path, _: &Path| false;
        assert_eq!(
            super::paper_in_the_way(&pdf, &here.join("Report.pages.pdf"), never),
            Some(note.clone())
        );
        assert_eq!(
            free_spot(&here.join("Report.pages.pdf"), true),
            here.join("Report.pages 2.pdf")
        );
        let lecture = here.join("Lecture.pages");
        crate::paths::put(&lecture, "{}").expect("a notebook of blank sheets");
        let slides = here.join("slides.pdf");
        crate::paths::put(&slides, b"%PDF slides").expect("a PDF");
        assert_eq!(
            super::paper_in_the_way(&slides, &here.join("Lecture.pages.pdf"), never),
            Some(lecture)
        );
    }
    #[test]
    fn a_folder_of_a_page_notes_name_holds_no_paper() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let package = here.join("Report.pages");
        std::fs::create_dir_all(&package).expect("a Pages document");
        crate::paths::put(paper_of(&package), b"%PDF mine").expect("a PDF beside it");
        let never = |_: &Path, _: &Path| false;
        let copy = here.join("Copy.pages");
        std::fs::create_dir_all(&copy).expect("the copy");
        copy_held(&package, &copy);
        assert!(!paper_of(&copy).exists());
        let moved = here.join("Final.pages");
        move_with(&parts_between(&package, &moved, false), &package, &moved, "move")
            .expect("the folder's own move");
        assert_eq!(std::fs::read(paper_of(&package)).expect("still there"), b"%PDF mine");
        assert!(!paper_of(&moved).exists());
        crate::paths::put(here.join("Other.pages.pdf"), b"%PDF other").expect("another PDF");
        assert_eq!(super::paper_in_the_way(&moved, &here.join("Other.pages"), never), None);
    }
    #[test]
    fn a_pdfs_name_is_taken_by_highlights_left_behind() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        crate::paths::put(highlights_of(&here.join("Paper.pdf")), "[]").expect("leftovers");
        assert_eq!(free_spot(&here.join("Paper.pdf"), true), here.join("Paper 2.pdf"));
    }
    #[test]
    fn a_note_has_no_sidecar_to_move() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let note = here.join("Idea.md");
        crate::paths::put(highlights_of(&note), "{}").expect("a decoy");
        assert!(parts_between(&note, &here.join("Other.md"), false).is_empty());
        drop_held(&note);
        assert!(highlights_of(&note).exists());
    }
    #[test]
    fn a_page_note_holds_the_paper_named_after_it() {
        assert_eq!(
            paper_of(&path(&["Orden", "Lecture 4.pages"])),
            path(&["Orden", "Lecture 4.pages.pdf"])
        );
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let paper = here.join("Lecture.pages.pdf");
        crate::paths::put(&paper, "%PDF").expect("a paper");
        assert!(!held_paper(&paper));
        crate::paths::put(here.join("Lecture.pages"), "{}").expect("its notebook");
        assert!(held_paper(&paper));
        crate::paths::put(here.join("Lecture.pdf"), "%PDF").expect("a pdf");
        assert!(!held_paper(&here.join("Lecture.pdf")));
        assert!(!held_paper(&here.join("Lecture.pages")));
        let capital = here.join("Lecture.pages.PDF");
        crate::kept::delete_own_file(&paper).expect("the paper, gone");
        crate::paths::put(&capital, "%PDF").expect("a capital PDF");
        let lecture = here.join("Lecture.pages");
        assert_eq!(held_paper(&capital), paper_of(&lecture).exists());
    }
    #[test]
    fn a_page_note_takes_its_paper_and_the_papers_highlights_with_it() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let here = dir.path();
        let was = here.join("Lecture.pages");
        let now = here.join("Reading").join("Week 1.pages");
        std::fs::create_dir_all(here.join("Reading")).expect("a folder");
        crate::paths::put(&was, "{}").expect("a notebook");
        crate::paths::put(paper_of(&was), "%PDF").expect("its paper");
        crate::paths::put(highlights_of(&paper_of(&was)), "{}").expect("the paper's highlights");
        move_with(&parts_between(&was, &now, false), &was, &now, "move").expect("the move");
        assert!(!paper_of(&was).exists());
        assert!(paper_of(&now).exists());
        assert!(highlights_of(&paper_of(&now)).exists());
        let copy = here.join("Reading").join("Week 1 copy.pages");
        crate::carry::copy_file(&now, &copy).expect("the copy");
        copy_held(&now, &copy);
        assert!(paper_of(&now).exists());
        assert!(paper_of(&copy).exists());
        assert!(highlights_of(&paper_of(&copy)).exists());
        drop_held(&copy);
        assert!(!paper_of(&copy).exists());
        assert!(!highlights_of(&paper_of(&copy)).exists());
        assert!(paper_of(&now).exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_new_file_is_never_made_through_a_link_nor_in_a_folder_that_is_one() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let spaces = dir.path().join("Orden");
        let elsewhere = dir.path().join("Private");
        for folder in [spaces.join("Work"), spaces.join("Home"), elsewhere.clone()] {
            std::fs::create_dir_all(folder).expect("a folder");
        }
        crate::paths::put(spaces.join("Home/Secret.md"), "theirs").expect("a note");
        link_to(&spaces.join("Home/Secret.md"), &spaces.join("Work/x.md"));
        link_to(&spaces.join("Home/Gone.md"), &spaces.join("Work/gone.md"));
        link_to(&elsewhere, &spaces.join("Work/Refs"));
        for link in ["Work/x.md", "Work/gone.md"] {
            let made =
                super::claimed_as(&spaces.join(link), Some(b"mine"), super::Taken::Refuse, |_| {
                    false
                });
            assert_eq!(made, Ok(None), "{link}");
        }
        assert_eq!(
            std::fs::read_to_string(spaces.join("Home/Secret.md")).expect("the note"),
            "theirs"
        );
        assert!(!spaces.join("Home/Gone.md").exists());
        let inside = spaces.join("Work/Refs/new.md");
        assert!(judged(&spaces, &inside.to_string_lossy()).is_err());
        assert!(!elsewhere.join("new.md").exists());
    }
    #[cfg(unix)]
    #[test]
    fn a_walk_never_starts_at_a_link_out_of_its_space() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let spaces = dir.path().join("Orden");
        let elsewhere = dir.path().join("Private");
        std::fs::create_dir_all(spaces.join("Work/Notes")).expect("a space");
        std::fs::create_dir_all(&elsewhere).expect("a folder outside");
        link_to(&elsewhere, &spaces.join("Work/Refs"));
        link_to(&spaces.join("Work/Notes"), &spaces.join("Work/Same"));
        let at = |one: &str| spaces.join(one).to_string_lossy().into_owned();
        assert!(judged(&spaces, &at("Work/Refs")).is_ok());
        assert!(walked(&spaces, &at("Work/Refs")).is_err());
        assert!(walked(&spaces, &at("Work/Same")).is_ok());
        assert!(walked(&spaces, &at("Work/Notes")).is_ok());
        assert!(walked(&spaces, &at("Work")).is_ok());
    }
    #[test]
    fn the_same_path_always_gets_the_same_folder() {
        assert_eq!(folder_key("/notes/a.md"), folder_key("/notes/a.md"));
    }
    #[test]
    fn different_paths_get_different_folders() {
        assert_ne!(folder_key("/notes/a.md"), folder_key("/notes/b.md"));
    }
    #[test]
    fn the_same_file_in_another_case_is_the_same_file() {
        let key = |path| folder_key_as(Naming::Win32, path);
        assert_eq!(key(r"C:\Notes\A.md"), key(r"c:\notes\a.md"));
    }
    #[test]
    fn two_names_apart_only_in_case_are_two_files_on_linux() {
        let key = |path| folder_key_as(Naming::Exact, path);
        assert_ne!(key("/Notes/Plan.md"), key("/Notes/plan.md"));
    }
    #[test]
    fn a_folder_linux_kept_by_the_lowercased_path_goes_with_that_spelling_only() {
        let root = tempfile::tempdir().expect("a temp folder");
        let was = root.path().join(folder_key_as(Naming::Cased, "/Notes/Plan.md"));
        std::fs::create_dir(&was).expect("an old folder");
        crate::paths::put(was.join(ORIGIN), "/Notes/Plan.md").expect("its origin");
        let kept = |path| kept_folder_named(root.path(), &folder_key_as(Naming::Exact, path), path);
        assert!(!kept("/Notes/plan.md").exists());
        assert!(was.exists());
        assert!(kept("/Notes/Plan.md").join(ORIGIN).exists());
        assert!(!was.exists());
    }
    #[test]
    fn the_folder_name_is_filesystem_safe() {
        let name = folder_key(r"C:\notes\a b.md");
        assert_eq!(name.len(), 16);
        assert!(name.chars().all(|letter| letter.is_ascii_hexdigit()));
    }
    #[cfg(unix)]
    #[test]
    fn a_write_never_goes_through_a_link_out_of_its_space() {
        let dir = tempfile::tempdir().expect("a temp folder");
        let spaces = dir.path().join("spaces");
        let outside = dir.path().join("outside");
        let vault = dir.path().join("vault");
        for folder in [spaces.join("Work/Notes"), outside.clone(), vault.clone()] {
            std::fs::create_dir_all(folder).expect("a folder");
        }
        std::os::unix::fs::symlink(&outside, spaces.join("Work/Refs")).expect("a link out");
        std::os::unix::fs::symlink(&vault, spaces.join("Vault")).expect("a linked space");
        assert!(stays_in_space(&spaces, &spaces.join("Work/Refs/Planted.md")).is_err());
        assert!(stays_in_space(&spaces, &spaces.join("Work/Refs/Deep/Planted.md")).is_err());
        assert!(stays_in_space(&spaces, &spaces.join("Work/Notes/Plan.md")).is_ok());
        assert!(stays_in_space(&spaces, &spaces.join("Work/New/Plan.md")).is_ok());
        assert!(stays_in_space(&spaces, &spaces.join("Vault/Plan.md")).is_ok());
        std::os::unix::fs::symlink(outside.join("todo.md"), spaces.join("Work/todo.md"))
            .expect("a note that is a link");
        assert!(stays_in_space(&spaces, &spaces.join("Work/todo.md")).is_ok());
        crate::paths::put(outside.join("README.md"), "theirs too").expect("a file behind the link");
        let through = spaces.join("Work/Refs/README.md");
        assert!(judged(&spaces, &through.to_string_lossy()).is_err());
        assert!(judged(&spaces, &spaces.join("Work/Refs").to_string_lossy()).is_ok());
        assert!(judged(&spaces, &spaces.join("Work/Notes/Plan.md").to_string_lossy()).is_ok());
    }
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    #[test]
    fn a_pipe_or_a_device_is_refused_at_once_and_a_file_is_opened() {
        let dir = tempfile::tempdir().expect("a folder");
        let pipe = super::pipe_in(dir.path());
        let file = dir.path().join("a.txt");
        crate::paths::put(&file, "a").expect("a file");
        let (said, heard) = std::sync::mpsc::channel();
        crate::lane::aside(move || {
            let _ = said.send((
                super::opened_file(&pipe).is_err(),
                super::opened_file(std::path::Path::new("/dev/zero")).is_err(),
                super::opened_file(&file).is_ok(),
            ));
        });
        let answer = heard
            .recv_timeout(std::time::Duration::from_secs(10))
            .expect("opening a pipe never waits for a writer");
        assert_eq!(answer, (true, true, true));
    }
    #[cfg(unix)]
    #[test]
    fn a_link_to_what_is_not_there_yet_is_real_where_it_leads() {
        use std::os::unix::fs::symlink;

        let dir = tempfile::tempdir().expect("a folder");
        let root = std::fs::canonicalize(dir.path()).expect("real");
        let (space, out) = (root.join("space"), root.join("out"));
        std::fs::create_dir_all(&space).expect("a space");
        std::fs::create_dir_all(&out).expect("outside");
        symlink(space.join("new"), out.join("folder")).expect("a link");
        symlink("../space/new.md", out.join("relative")).expect("a link");
        symlink(out.join("folder"), out.join("hop")).expect("a link");
        symlink(out.join("loop"), out.join("loop")).expect("a link");
        for (asked, leads) in [
            ("out/folder/a/b.md", "space/new/a/b.md"),
            ("out/relative", "space/new.md"),
            ("out/hop/c.md", "space/new/c.md"),
            ("out/loop/x", "out/loop/x"),
            ("out/none/x", "out/none/x"),
        ] {
            assert_eq!(super::real(&root.join(asked)), root.join(leads), "{asked}");
        }
        assert_eq!(super::real_entry(&out.join("relative")), out.join("relative"));
    }
    #[test]
    fn the_hash_is_fnv_1a_as_published() {
        assert_eq!(fnv1a(b""), 0xcbf2_9ce4_8422_2325);
        assert_eq!(fnv1a(b"a"), 0xaf63_dc4c_8601_ec8c);
        assert_eq!(fnv1a(b"foobar"), 0x8594_4171_f739_67e8);
    }
}
