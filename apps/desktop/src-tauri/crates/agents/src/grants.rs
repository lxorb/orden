use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tauri::AppHandle;

use crate::verbs::Category;
use orden_base::paths::{config_dir, free_spot, made, write_privately};

const TOKEN_BYTES: usize = 32;
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum Scope {
    #[serde(rename = "context")]
    Context,
    #[serde(rename = "notes.read")]
    NotesRead,
    #[serde(rename = "notes.write")]
    NotesWrite,
    #[serde(rename = "chats.read")]
    ChatsRead,
    #[serde(rename = "chats.write")]
    ChatsWrite,
    #[serde(rename = "tree")]
    Tree,
    #[serde(rename = "workspace")]
    Workspace,
    #[serde(rename = "workspace.focus")]
    WorkspaceFocus,
    #[serde(rename = "browser")]
    Browser,
    #[serde(rename = "browser.reader")]
    BrowserReader,
    #[serde(rename = "browser.script")]
    BrowserScript,
    #[serde(rename = "browser.network")]
    BrowserNetwork,
    #[serde(rename = "browser.storage")]
    BrowserStorage,
    #[serde(rename = "settings")]
    Settings,
    #[serde(rename = "terminal")]
    Terminal,
    #[serde(rename = "files")]
    Files,
    #[serde(rename = "processes")]
    Processes,
    #[serde(rename = "network")]
    Network,
    #[serde(rename = "clipboard")]
    Clipboard,
    #[serde(rename = "ask")]
    Ask,
    #[serde(rename = "editor")]
    Editor,
    #[serde(rename = "time")]
    Time,
    #[serde(rename = "agents")]
    Agents,
}
impl Scope {
    pub const ALL: [Scope; 23] = [
        Scope::Context,
        Scope::NotesRead,
        Scope::NotesWrite,
        Scope::ChatsRead,
        Scope::ChatsWrite,
        Scope::Tree,
        Scope::Workspace,
        Scope::WorkspaceFocus,
        Scope::Browser,
        Scope::BrowserReader,
        Scope::BrowserScript,
        Scope::BrowserNetwork,
        Scope::BrowserStorage,
        Scope::Settings,
        Scope::Terminal,
        Scope::Files,
        Scope::Processes,
        Scope::Network,
        Scope::Clipboard,
        Scope::Ask,
        Scope::Editor,
        Scope::Time,
        Scope::Agents,
    ];
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Every {
    All,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Spaces {
    All(Every),
    Named(Vec<String>),
}
impl Spaces {
    pub fn reach(&self, space: &str) -> bool {
        match self {
            Spaces::All(_) => true,
            Spaces::Named(names) => names.iter().any(|one| one == space),
        }
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SiteRule {
    Allow,
    Deny,
    AgentStore,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    #[default]
    Unsupervised,
    Confirm,
    Autonomous,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Limits {
    pub tabs: u32,
    pub calls: u32,
    pub navigations: u32,
    #[serde(default)]
    pub memory: u32,
}
impl Default for Limits {
    fn default() -> Self {
        Limits { tabs: 4, calls: 600, navigations: 60, memory: 0 }
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Grant {
    pub id: String,
    pub name: String,
    pub client: String,
    #[serde(deserialize_with = "known_scopes")]
    pub scopes: Vec<Scope>,
    pub spaces: Spaces,
    #[serde(default)]
    pub sites: BTreeMap<String, SiteRule>,
    #[serde(default)]
    pub scripts: Vec<String>,
    #[serde(default)]
    pub mode: Mode,
    #[serde(default)]
    pub asks: BTreeMap<Category, bool>,
    #[serde(default)]
    pub always: BTreeMap<String, Vec<Category>>,
    #[serde(default)]
    pub programs: Vec<String>,
    #[serde(default)]
    pub limits: Limits,
    #[serde(default)]
    pub created: u64,
    #[serde(default)]
    pub built_in: bool,
    #[serde(skip)]
    pub thread: Option<String>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub chat: Option<Chat>,
    #[serde(skip)]
    pub lease: Option<Lease>,
}
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Chat {
    pub mode: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub without: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub only: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub space: Option<String>,
    #[serde(skip)]
    pub kept_out: BTreeSet<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Lease(Arc<AtomicBool>);
impl Lease {
    pub fn ended(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
    pub fn end(&self) {
        self.0.store(true, Ordering::SeqCst);
        crate::process::end_lease(self);
    }
}
impl PartialEq for Lease {
    fn eq(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}
impl Grant {
    pub fn own(id: String, client: &str) -> Self {
        Grant {
            id,
            name: client.to_string(),
            client: client.to_string(),
            scopes: Scope::ALL
                .into_iter()
                .filter(|one| {
                    !matches!(one, Scope::BrowserScript | Scope::BrowserStorage | Scope::Settings)
                })
                .collect(),
            spaces: Spaces::All(Every::All),
            sites: BTreeMap::new(),
            scripts: Vec::new(),
            mode: Mode::Unsupervised,
            asks: BTreeMap::new(),
            always: BTreeMap::new(),
            programs: Vec::new(),
            limits: Limits::default(),
            created: orden_base::clock::now(),
            built_in: false,
            thread: None,
            chat: None,
            lease: None,
        }
    }
    pub fn third_party(id: String, client: &str) -> Self {
        let mut grant = Grant::own(id, client);
        grant.scopes.retain(|one| {
            !matches!(
                one,
                Scope::Context
                    | Scope::BrowserReader
                    | Scope::ChatsRead
                    | Scope::ChatsWrite
                    | Scope::Agents
                    | Scope::Terminal
                    | Scope::Files
                    | Scope::Processes
                    | Scope::Network
                    | Scope::Clipboard
                    | Scope::Ask
                    | Scope::Editor
                    | Scope::Time
            )
        });
        grant.mode = Mode::Confirm;
        grant
    }
    pub fn set_thread(&mut self, thread: Option<String>) {
        self.thread = thread.filter(|one| crate::is_thread(one));
    }
    #[must_use]
    pub fn with_full_permissions(mut self) -> Self {
        self.mode = Mode::Autonomous;
        self.scopes = Scope::ALL.into_iter().collect();
        self
    }
    pub fn holds(&self, scope: Scope) -> bool {
        self.mode == Mode::Autonomous || self.scopes.contains(&scope)
    }
    pub fn asks(&self, category: Category) -> bool {
        let on = self.asks.get(&category).copied().unwrap_or(true);
        on && self.mode != Mode::Autonomous
    }
    pub fn asks_nothing(&self) -> bool {
        self.mode == Mode::Autonomous
    }
    pub fn always(&self, site: &str, category: Category) -> bool {
        self.always.get(site).is_some_and(|categories| categories.contains(&category))
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Kept {
    #[serde(flatten)]
    grant: Grant,
    token: String,
}
#[derive(Default, Serialize, Deserialize)]
struct File {
    #[serde(default)]
    agents: Vec<Kept>,
    #[serde(default)]
    chats: bool,
    #[serde(default)]
    helpers: bool,
    #[serde(default)]
    orden: bool,
    #[serde(default)]
    carried: u32,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    threads: Threads,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    recovered: Option<String>,
}
pub type Threads = BTreeMap<String, Vec<String>>;
pub fn kind_shaped(kind: &str) -> bool {
    let (verb, site) = kind.split_once('@').map_or((kind, None), |(verb, site)| (verb, Some(site)));
    let said = |part: &str| !part.is_empty() && !part.chars().any(char::is_control);
    said(verb) && !verb.contains(':') && site.is_none_or(said)
}
pub fn kept_kind(threads: &mut Threads, thread: &str, kind: String) {
    let kinds = threads.entry(thread.to_owned()).or_default();
    if !kinds.contains(&kind) {
        kinds.push(kind);
    }
}
pub fn carried_kinds(threads: &mut Threads, thread: &str, kinds: Vec<String>) -> bool {
    if threads.contains_key(thread) {
        return false;
    }
    let mut kept = Vec::new();
    for kind in kinds {
        if kind_shaped(&kind) && !kept.contains(&kind) {
            kept.push(kind);
        }
    }
    if kept.is_empty() {
        return false;
    }
    threads.insert(thread.to_owned(), kept);
    true
}
const CARRIED: u32 = 1;
pub const SIDEBAR: &str = "Orden ";
const SIDEBAR_DOTTED: &str = "Orden \u{b7} ";
pub const BUILT_IN: &str = "orden-";
fn undotted(grant: &mut Grant) {
    let Some(rest) = grant.client.strip_prefix(SIDEBAR_DOTTED) else {
        return;
    };
    grant.client = format!("{SIDEBAR}{rest}");
    if let Some(rest) = grant.name.strip_prefix(SIDEBAR_DOTTED) {
        grant.name = format!("{SIDEBAR}{rest}");
    }
}
fn with_helpers(grant: &mut Grant) {
    if grant.holds(Scope::Context) && !grant.holds(Scope::Agents) {
        grant.scopes.push(Scope::Agents);
    }
}
fn with_chats(grant: &mut Grant) {
    if !grant.holds(Scope::Context) {
        return;
    }
    for (notes, chats) in
        [(Scope::NotesRead, Scope::ChatsRead), (Scope::NotesWrite, Scope::ChatsWrite)]
    {
        if grant.holds(notes) && !grant.holds(chats) {
            grant.scopes.push(chats);
        }
    }
}
const BUSY: &str = "the agents cannot be read just now";
#[derive(Clone, Debug, Default, PartialEq)]
struct Held {
    agents: Vec<Kept>,
    threads: Threads,
    recovered: Option<String>,
}
#[derive(Default)]
pub struct Grants(Mutex<Option<Held>>, Mutex<()>, AtomicBool);
impl Grants {
    fn with<T>(&self, app: &AppHandle, with: impl FnOnce(&mut Held) -> T) -> Result<T, String> {
        self.with_at(&file(app)?, &|said| told(app, said), with)
    }
    fn changed<T>(
        &self,
        app: &AppHandle,
        change: impl FnOnce(&mut Held) -> Result<T, String>,
    ) -> Result<T, String> {
        self.changed_at(&file(app)?, &|said| told(app, said), change)
    }
    fn told_once<T>(&self, read: Result<T, String>, say: &dyn Fn(&str)) -> Result<T, String> {
        let unread = read.is_err();
        if self.2.swap(unread, Ordering::SeqCst) != unread {
            if let Err(why) = &read {
                say(why);
            }
        }
        read
    }
    fn with_at<T>(
        &self,
        path: &Path,
        say: &dyn Fn(&str),
        with: impl FnOnce(&mut Held) -> T,
    ) -> Result<T, String> {
        let loaded = self.0.lock().map_err(|_| BUSY.to_string())?.is_some();
        let fresh = (!loaded).then(|| read_carried(path));
        let mut held = self.0.lock().map_err(|_| BUSY.to_string())?;
        if held.is_none() {
            let read = match fresh.ok_or(BUSY)? {
                Ok(read) => Ok(read),
                Err(Unread::Broken(bytes, why)) => recovered(path, &bytes, &why),
                Err(Unread::Refused(why)) => Err(why),
            };
            let (read, trouble) = self.told_once(read, say)?;
            if let Some(trouble) = trouble {
                say(&trouble);
            }
            *held = Some(read);
        }
        Ok(with(held.as_mut().ok_or(BUSY)?))
    }
    fn changed_at<T>(
        &self,
        path: &Path,
        say: &dyn Fn(&str),
        change: impl FnOnce(&mut Held) -> Result<T, String>,
    ) -> Result<T, String> {
        let writing = self.1.lock().map_err(|_| BUSY.to_string())?;
        let mut next = self.with_at(path, say, |held| held.clone())?;
        let made = change(&mut next)?;
        write(path, &next)?;
        self.with_at(path, say, |held| *held = next)?;
        drop(writing);
        Ok(made)
    }
    pub fn thread_kinds(&self, app: &AppHandle, thread: &str) -> Vec<String> {
        self.with(app, |held| held.threads.get(thread).cloned().unwrap_or_default())
            .unwrap_or_default()
    }
    pub fn keep_kind(&self, app: &AppHandle, thread: &str, kind: String) -> Result<(), String> {
        self.keep_kind_at(&file(app)?, &|said| told(app, said), thread, kind)
    }
    fn keep_kind_at(
        &self,
        path: &Path,
        say: &dyn Fn(&str),
        thread: &str,
        kind: String,
    ) -> Result<(), String> {
        self.changed_at(path, say, |held| {
            kept_kind(&mut held.threads, thread, kind);
            Ok(())
        })
    }
    pub fn forget_thread(&self, app: &AppHandle, thread: &str) -> Result<(), String> {
        self.forget_thread_at(&file(app)?, &|said| told(app, said), thread)
    }
    fn forget_thread_at(
        &self,
        path: &Path,
        say: &dyn Fn(&str),
        thread: &str,
    ) -> Result<(), String> {
        self.changed_at(path, say, |held| {
            held.threads.remove(thread);
            Ok(())
        })
    }
    pub fn carry_kinds(
        &self,
        app: &AppHandle,
        thread: &str,
        kinds: Vec<String>,
    ) -> Result<bool, String> {
        self.changed(app, |held| Ok(carried_kinds(&mut held.threads, thread, kinds)))
    }
    pub fn by_token(&self, app: &AppHandle, token: &str) -> Option<Grant> {
        let said = hashed(token);
        self.with(app, |held| {
            let mut found = None;
            for one in &held.agents {
                if same(&said, &one.token) && found.is_none() {
                    found = Some(one.grant.clone());
                }
            }
            found
        })
        .ok()
        .flatten()
    }
    pub fn by_id(&self, app: &AppHandle, id: &str) -> Option<Grant> {
        self.with(app, |held| {
            held.agents.iter().find(|one| one.grant.id == id).map(|one| one.grant.clone())
        })
        .ok()
        .flatten()
    }
    pub fn all(&self, app: &AppHandle) -> Result<Vec<Grant>, String> {
        self.with(app, |held| held.agents.iter().map(|one| one.grant.clone()).collect())
    }
    pub fn mint(
        &self,
        app: &AppHandle,
        client: &str,
        make: impl FnOnce(String, &str) -> Grant,
    ) -> Result<(Grant, String), String> {
        self.mint_at(&file(app)?, &|said| told(app, said), client, make)
    }
    fn mint_at(
        &self,
        path: &Path,
        say: &dyn Fn(&str),
        client: &str,
        make: impl FnOnce(String, &str) -> Grant,
    ) -> Result<(Grant, String), String> {
        let token = fresh_token()?;
        self.changed_at(path, say, |held| {
            let kept = &mut held.agents;
            let ids: Vec<&str> = kept.iter().map(|one| one.grant.id.as_str()).collect();
            let mut grant = make(free_id(client, &ids), client);
            if held.recovered.is_some() && grant.built_in {
                grant.mode = Mode::Confirm;
            }
            kept.push(Kept { grant: grant.clone(), token: hashed(&token) });
            Ok((grant, token))
        })
    }
    pub fn replace(&self, app: &AppHandle, grants: Vec<Grant>) -> Result<Vec<Grant>, String> {
        self.changed(app, |held| {
            let kept = &mut held.agents;
            let mut next = Vec::with_capacity(kept.len());
            for grant in grants {
                if let Some(one) = kept.iter().find(|one| one.grant.id == grant.id) {
                    next.push(Kept {
                        grant: Grant {
                            client: one.grant.client.clone(),
                            created: one.grant.created,
                            built_in: one.grant.built_in,
                            mode: if grant.mode == Mode::Autonomous {
                                one.grant.mode
                            } else {
                                grant.mode
                            },
                            ..grant
                        },
                        token: one.token.clone(),
                    });
                }
            }
            *kept = next;
            Ok(kept.iter().map(|one| one.grant.clone()).collect())
        })
    }
    pub fn change(
        &self,
        app: &AppHandle,
        id: &str,
        change: impl FnOnce(&mut Grant),
    ) -> Result<(), String> {
        self.change_at(&file(app)?, &|said| told(app, said), id, change)
    }
    fn change_at(
        &self,
        path: &Path,
        say: &dyn Fn(&str),
        id: &str,
        change: impl FnOnce(&mut Grant),
    ) -> Result<(), String> {
        self.changed_at(path, say, |held| {
            let kept = &mut held.agents;
            let Some(one) = kept.iter_mut().find(|one| one.grant.id == id) else {
                return Err("there is no such agent".to_string());
            };
            change(&mut one.grant);
            Ok(())
        })
    }
}
pub fn cached(id: &str) -> Option<Grant> {
    crate::AGENTS
        .get()?
        .grants
        .0
        .lock()
        .ok()?
        .as_ref()?
        .agents
        .iter()
        .find(|one| one.grant.id == id)
        .map(|one| one.grant.clone())
}
fn told(app: &AppHandle, said: &str) {
    orden_base::logs::say(app, "warn", &format!("agents: {said}"));
}
fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(config_dir(app)?.join("agents.json"))
}
fn known_scopes<'de, D: serde::Deserializer<'de>>(said: D) -> Result<Vec<Scope>, D::Error> {
    let all = Vec::<serde_json::Value>::deserialize(said)?;
    Ok(all.into_iter().filter_map(|one| serde_json::from_value(one).ok()).collect())
}
#[cfg(test)]
fn read(path: &std::path::Path) -> Vec<Kept> {
    read_carried(path).map(|(held, _)| held.agents).unwrap_or_default()
}
#[derive(Debug, PartialEq)]
enum Unread {
    Broken(Vec<u8>, String),
    Refused(String),
}
fn refused(error: impl std::fmt::Display) -> String {
    format!("the agents cannot be read, so nothing is written: {error}")
}
fn read_file(path: &std::path::Path) -> Result<Option<(Vec<u8>, File)>, Unread> {
    match std::fs::read(path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(Unread::Refused(refused(error))),
        Ok(bytes) => match serde_json::from_slice::<File>(&bytes) {
            Ok(file) => Ok(Some((bytes, file))),
            Err(error) if error.is_data() => Err(Unread::Refused(refused(error))),
            Err(error) => Err(Unread::Broken(bytes, error.to_string())),
        },
    }
}
fn recovered(path: &Path, broken: &[u8], why: &str) -> Result<(Held, Option<String>), String> {
    let aside = free_spot(&path.with_extension("unread.json"), true);
    let held = Held { recovered: Some(aside.display().to_string()), ..Held::default() };
    write_privately(&aside, broken).and_then(|()| write(path, &held)).map_err(|error| {
        let _ = std::fs::remove_file(&aside);
        refused(error)
    })?;
    let said = format!(
        "the agents cannot be read, so they are kept in {} and no agent is paired: {why}",
        aside.display()
    );
    Ok((held, Some(said)))
}
fn read_carried(path: &std::path::Path) -> Result<(Held, Option<String>), Unread> {
    let Some((text, file)) = read_file(path)? else {
        return Ok((Held::default(), None));
    };
    let mut agents = file.agents;
    if !file.chats {
        for one in &mut agents {
            with_chats(&mut one.grant);
        }
    }
    if !file.helpers {
        for one in &mut agents {
            with_helpers(&mut one.grant);
        }
    }
    for one in &mut agents {
        undotted(&mut one.grant);
    }
    let carried = file.carried >= CARRIED;
    let mut held = Held { agents, threads: file.threads, recovered: file.recovered };
    if carried {
        return Ok((held, None));
    }
    let mut grants: Vec<&mut Grant> = held.agents.iter_mut().map(|one| &mut one.grant).collect();
    crate::former_grants::carried(&mut grants, file.orden);
    let trouble = kept_carried(path, &text, &held).err();
    Ok((held, trouble))
}
fn kept_carried(path: &std::path::Path, before: &[u8], held: &Held) -> Result<(), String> {
    write(path, held)
        .map_err(|error| format!("the agents stay under their former ids on disk: {error}"))?;
    let said = |kept: &[Kept]| serde_json::to_value(kept).ok();
    let back = std::fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str::<File>(&text).ok())
        .is_some_and(|file| file.carried >= CARRIED && said(&file.agents) == said(&held.agents));
    if back {
        return Ok(());
    }
    let restored = write_privately(path, before);
    Err(match restored {
        Ok(()) => "the agents did not read back as carried, so the file is as it was".to_owned(),
        Err(error) => format!("the agents did not read back as carried: {error}"),
    })
}
fn write(path: &std::path::Path, held: &Held) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        made(dir)?;
    }
    let text = serde_json::to_string_pretty(&File {
        agents: held.agents.clone(),
        chats: true,
        helpers: true,
        orden: true,
        carried: CARRIED,
        threads: held.threads.clone(),
        recovered: held.recovered.clone(),
    })
    .map_err(|error| format!("could not write the agents: {error}"))?;
    write_privately(path, text.as_bytes())
}
fn free_id(client: &str, taken: &[&str]) -> String {
    let mut stem = String::new();
    for one in client.chars().flat_map(char::to_lowercase) {
        if one.is_ascii_alphanumeric() {
            stem.push(one);
        } else if !stem.is_empty() && !stem.ends_with('-') {
            stem.push('-');
        }
        if stem.len() >= 32 {
            break;
        }
    }
    let stem = stem.trim_end_matches('-');
    let stem = if stem.is_empty() { "agent" } else { stem };
    let kept = format!("agent-{stem}");
    let built_in = |prefix: &str| stem == prefix.trim_end_matches('-') || stem.starts_with(prefix);
    let stem = if built_in(BUILT_IN) { kept.as_str() } else { stem };
    if !taken.contains(&stem) {
        return stem.to_string();
    }
    (2..10_000)
        .map(|n| format!("{stem}-{n}"))
        .find(|one| !taken.contains(&one.as_str()))
        .unwrap_or_else(|| stem.to_string())
}
pub fn fresh_token() -> Result<String, String> {
    let mut bytes = [0_u8; TOKEN_BYTES];
    getrandom::fill(&mut bytes)
        .map_err(|error| format!("no randomness to make a token from: {error}"))?;
    Ok(hex(&bytes))
}
pub fn hashed(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}
pub(crate) fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(out, "{byte:02x}");
    }
    out
}
pub fn same(one: &str, other: &str) -> bool {
    if one.len() != other.len() {
        return false;
    }
    let mut differences = 0_u8;
    for (a, b) in one.bytes().zip(other.bytes()) {
        differences |= a ^ b;
    }
    differences == 0
}
#[tauri::command(async)]
pub fn agents_read(webview: tauri::Webview, app: AppHandle) -> Result<Vec<Grant>, String> {
    orden_base::labels::from_the_app(&webview)?;
    crate::state(&app).grants.all(&app)
}
#[tauri::command(async)]
pub fn agents_write(
    webview: tauri::Webview,
    app: AppHandle,
    grants: Vec<Grant>,
) -> Result<Vec<Grant>, String> {
    orden_base::labels::from_the_app(&webview)?;
    crate::state(&app).grants.replace(&app, grants)
}
#[tauri::command(async)]
pub fn agents_mint(
    webview: tauri::Webview,
    app: AppHandle,
    name: String,
) -> Result<Minted, String> {
    orden_base::labels::from_the_app(&webview)?;
    let name = name.trim();
    if name.is_empty() {
        return Err("an agent needs a name".into());
    }
    let (grant, token) = crate::state(&app).grants.mint(&app, name, Grant::third_party)?;
    Ok(Minted { grant, token })
}
#[derive(Serialize)]
pub struct Minted {
    pub grant: Grant,
    pub token: String,
}
#[cfg(test)]
impl Grants {
    fn from(kept: Vec<Kept>) -> Self {
        Grants(
            Mutex::new(Some(Held { agents: kept, ..Held::default() })),
            Mutex::default(),
            AtomicBool::default(),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    fn kept(id: &str, token: &str) -> Kept {
        Kept { grant: Grant::own(id.into(), id), token: hashed(token) }
    }
    fn held_of(agents: &[Kept], threads: &Threads) -> Held {
        Held { agents: agents.to_vec(), threads: threads.clone(), recovered: None }
    }
    fn written(text: &str) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("dir");
        let path = dir.path().join("agents.json");
        std::fs::write(&path, text).expect("write");
        (dir, path)
    }
    #[test]
    fn a_thread_s_always_is_written_with_the_agents_and_read_back_with_them() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("agents.json");
        let agents = vec![Kept { grant: Grant::own("a".into(), "A"), token: hashed("t") }];
        let mut threads = Threads::new();
        kept_kind(&mut threads, "t1", "edit_note".into());
        kept_kind(&mut threads, "t1", "edit_note".into());
        kept_kind(&mut threads, "t1", "browser_click@shop.example".into());
        write(&path, &held_of(&agents, &threads)).expect("written");
        let threads_in = |path| read_carried(path).map(|(held, _)| held.threads);
        assert_eq!(threads_in(&path), Ok(threads.clone()));
        assert_eq!(
            threads_in(&path).expect("read")["t1"],
            ["edit_note", "browser_click@shop.example"]
        );
        assert_eq!(super::read(&path).len(), 1);
        threads.remove("t1");
        write(&path, &held_of(&agents, &threads)).expect("written again");
        assert_eq!(threads_in(&path), Ok(Threads::new()));
    }
    #[test]
    fn an_always_carried_from_the_page_is_taken_once_per_thread_and_only_in_its_shape() {
        let mut threads = Threads::new();
        let given =
            vec!["edit_note".into(), "edit_note".into(), "edit_note:a".into(), String::new()];
        assert!(carried_kinds(&mut threads, "t1", given));
        assert_eq!(threads["t1"], ["edit_note"]);
        assert!(!carried_kinds(&mut threads, "t1", vec!["trash_file".into()]));
        assert_eq!(threads["t1"], ["edit_note"]);
        for bad in ["", "edit_note:a", "verb@", "@site", "a\nb"] {
            assert!(!kind_shaped(bad), "{bad}");
            assert!(!carried_kinds(&mut threads, "t2", vec![bad.into()]), "{bad}");
        }
        assert!(!threads.contains_key("t2"));
    }
    #[test]
    fn every_kind_the_crate_makes_is_in_the_shape_a_carry_takes() {
        use crate::approvals::kind_of;
        for (verb, site) in [
            ("edit_note", None),
            ("mcp__f__echo", None),
            ("browser_click", Some("shop.example")),
            ("explorer_mkdir", Some("C:\\Users\\John Doe\\Notes")),
            ("explorer_move", Some("/home/me@work/a b")),
            ("http", Some("http:docs.example")),
        ] {
            let kind = kind_of(verb, site);
            assert!(kind_shaped(&kind), "{kind}");
        }
    }
    const BROKEN: [&[u8]; 4] = [b"not json", &[0xff, 0xfe, 0x00], b"", br#"{"agents": [{"grant""#];
    fn foreign() -> [Vec<u8>; 3] {
        let mut later = serde_json::to_value(kept("a", "t")).expect("json");
        later["mode"] = "a_mode_from_a_later_version".into();
        let later = serde_json::json!({ "agents": [later] }).to_string().into_bytes();
        [b"null".to_vec(), br#"{"agents": 3}"#.to_vec(), later]
    }
    #[test]
    fn a_file_that_cannot_be_read_is_told_apart_from_one_not_there_yet() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("agents.json");
        assert_eq!(read_carried(&path), Ok((Held::default(), None)));
        std::fs::write(&path, r#"{"agents": [], "carried": 9, "from_later": 1}"#).expect("w");
        assert_eq!(read_carried(&path), Ok((Held::default(), None)));
        for broken in BROKEN {
            std::fs::write(&path, broken).expect("written");
            assert!(matches!(read_carried(&path), Err(Unread::Broken(..))), "{broken:?}");
        }
        for foreign in foreign() {
            std::fs::write(&path, &foreign).expect("written");
            assert!(matches!(read_carried(&path), Err(Unread::Refused(_))));
        }
        std::fs::remove_file(&path).expect("removed");
        std::fs::create_dir(&path).expect("a folder in its place");
        assert!(matches!(read_carried(&path), Err(Unread::Refused(_))));
    }
    #[test]
    fn a_file_that_cannot_be_reached_or_is_not_this_version_s_is_never_moved_or_written_over() {
        for bytes in std::iter::once(None).chain(foreign().into_iter().map(Some)) {
            let dir = tempfile::tempdir().expect("a folder");
            let path = dir.path().join("agents.json");
            if let Some(bytes) = bytes {
                std::fs::write(&path, bytes).expect("written");
            } else {
                std::fs::create_dir(&path).expect("a folder in its place");
                std::fs::write(path.join("kept"), "kept").expect("written");
            }
            let before = std::fs::read(&path).ok();
            let store = Grants::default();
            let said = std::cell::Cell::new(0);
            let say = |_: &str| said.set(said.get() + 1);
            assert!(store.with_at(&path, &say, |held| held.agents.len()).is_err());
            assert!(store.changed_at(&path, &say, |_| Ok(())).is_err());
            assert!(store.keep_kind_at(&path, &say, "t1", "edit_note".into()).is_err());
            assert!(store.forget_thread_at(&path, &say, "t1").is_err());
            assert!(store.mint_at(&path, &say, "Orden Claude", built_in).is_err());
            assert_eq!(std::fs::read(&path).ok(), before);
            assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 1);
            assert_eq!(said.get(), 1);
        }
    }
    fn built_in(id: String, client: &str) -> Grant {
        Grant { built_in: true, ..Grant::own(id, client) }
    }
    #[test]
    fn a_built_in_agent_made_anew_where_no_file_was_broken_starts_as_it_always_did() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("agents.json");
        let store = Grants::default();
        let said = |_: &str| {};
        let (grant, _) = store.mint_at(&path, &said, "Orden Claude", built_in).expect("made");
        assert_eq!(grant.mode, Mode::Unsupervised);
        assert!(!std::fs::read_to_string(&path).expect("the file").contains("recovered"));
    }
    #[test]
    fn a_file_that_cannot_be_parsed_is_kept_aside_once_and_no_agent_is_paired_until_one_pairs() {
        for broken in BROKEN {
            let dir = tempfile::tempdir().expect("a folder");
            let path = dir.path().join("agents.json");
            let earlier = dir.path().join("agents.unread.json");
            std::fs::write(&earlier, "an earlier one").expect("written");
            std::fs::write(&path, broken).expect("written");
            let store = Grants::default();
            let said = std::cell::RefCell::new(Vec::new());
            let say = |one: &str| said.borrow_mut().push(one.to_owned());
            let moved = dir.path().join("agents.unread 2.json");
            let name = Some(moved.display().to_string());
            let recovered = Held { recovered: name, ..Held::default() };
            assert_eq!(store.with_at(&path, &say, |held| held.clone()), Ok(recovered.clone()));
            assert_eq!(std::fs::read(&moved).expect("kept aside"), broken);
            assert_eq!(read_carried(&path), Ok((recovered, None)));
            let (sidebar, _) = store.mint_at(&path, &say, "Orden Claude", built_in).expect("made");
            assert_eq!(sidebar.mode, Mode::Confirm);
            let (paired, _) = store.mint_at(&path, &say, "Codex", Grant::own).expect("paired");
            assert_eq!(paired.mode, Mode::Unsupervised);
            let after = Grants::default();
            let (later, _) = after.mint_at(&path, &say, "Orden Codex", built_in).expect("made");
            assert_eq!(later.mode, Mode::Confirm);
            let ids: Vec<String> = super::read(&path).into_iter().map(|one| one.grant.id).collect();
            assert_eq!(ids, [sidebar.id, paired.id, later.id]);
            assert_eq!(std::fs::read(&moved).expect("still aside"), broken);
            assert_eq!(std::fs::read_to_string(&earlier).expect("earlier"), "an earlier one");
            let said = said.borrow();
            assert_eq!(said.len(), 1, "{broken:?}");
            assert!(said[0].contains(&moved.display().to_string()), "{}", said[0]);
        }
    }
    #[test]
    fn a_recovery_that_cannot_be_written_is_refused_and_leaves_no_copy() {
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("agents.json");
        std::fs::create_dir(&path).expect("nothing is written over a folder");
        std::fs::write(path.join("kept"), "kept").expect("written");
        assert!(recovered(&path, b"not json", "why").is_err());
        assert_eq!(std::fs::read_dir(dir.path()).expect("the folder").count(), 1);
    }
    #[test]
    fn a_change_that_cannot_be_written_is_not_held_either() {
        let (_dir, path) = written("not a folder");
        let behind_a_file = path.join("agents.json");
        let store = Grants::from(vec![kept("a", "t")]);
        let said = |_: &str| {};
        let before = store.with_at(&behind_a_file, &said, |held| held.clone()).expect("held");
        let wrote = store.changed_at(&behind_a_file, &said, |held| {
            held.agents.clear();
            held.threads.insert("t1".into(), vec!["edit_note".into()]);
            Ok(())
        });
        assert!(wrote.is_err());
        assert_eq!(store.with_at(&behind_a_file, &said, |held| held.clone()), Ok(before));
    }
    #[test]
    fn a_grant_round_trips_through_the_file_shape() {
        let mut grant = Grant::own("claude-code".into(), "Claude Code");
        grant.sites.insert("bank.example".into(), SiteRule::AgentStore);
        grant.sites.insert("evil.example".into(), SiteRule::Deny);
        grant.asks.insert(Category::Sending, false);
        grant.always.insert("shop.example".into(), vec![Category::Paying]);
        grant.spaces = Spaces::Named(vec!["Research".into()]);
        let text = serde_json::to_string(&File {
            agents: vec![Kept { grant: grant.clone(), token: hashed("t") }],
            chats: true,
            helpers: true,
            orden: true,
            carried: CARRIED,
            threads: Threads::new(),
            recovered: None,
        })
        .expect("json");
        let back: File = serde_json::from_str(&text).expect("read");
        assert_eq!(back.agents[0].grant, grant);
        assert_eq!(back.agents[0].token, hashed("t"));
        let value: serde_json::Value = serde_json::from_str(&text).expect("value");
        let one = &value["agents"][0];
        assert_eq!(one["sites"]["bank.example"], "agent-store");
        assert_eq!(one["spaces"][0], "Research");
        assert_eq!(one["mode"], "unsupervised");
        assert_eq!(one["asks"]["sending"], false);
        assert!(one["scopes"].as_array().expect("scopes").contains(&"browser.reader".into()));
    }
    #[test]
    fn a_scope_no_longer_known_is_dropped_and_the_grant_still_reads() {
        let mut value = serde_json::to_value(File {
            agents: vec![Kept { grant: Grant::own("a".into(), "A"), token: hashed("t") }],
            chats: true,
            helpers: true,
            orden: true,
            carried: CARRIED,
            threads: Threads::new(),
            recovered: None,
        })
        .expect("json");
        let scopes = value["agents"][0]["scopes"].as_array_mut().expect("scopes");
        scopes.insert(0, "applications".into());
        scopes.push("someday".into());
        let dir = tempfile::tempdir().expect("a folder");
        let path = dir.path().join("agents.json");
        std::fs::write(&path, value.to_string()).expect("written");
        let read = read(&path);
        assert_eq!(read.len(), 1);
        assert_eq!(read[0].grant.scopes, Grant::own("a".into(), "A").scopes);
    }
    #[test]
    fn the_file_from_before_the_rename_is_carried_once_and_kept_carried() {
        let kept = |id: &str, client: &str, name: &str| {
            let mut grant = Grant::own(id.into(), client);
            grant.name = name.into();
            Kept { grant, token: hashed("t") }
        };
        let text = serde_json::json!({
            "agents": [
                kept("nib-anthropic", "nib \u{b7} Claude", "nib \u{b7} Claude"),
                kept("nib-openai", "nib \u{b7} OpenAI", "My own OpenAI"),
                kept("claude-code", "Claude Code", "Claude Code"),
            ],
            "chats": true,
            "helpers": true,
        })
        .to_string();
        let (_dir, path) = written(&text);
        let (held, trouble) = read_carried(&path).expect("read");
        assert_eq!(trouble, None);
        let read = held.agents;
        let said: Vec<(&str, &str, &str)> = read
            .iter()
            .map(|one| (one.grant.id.as_str(), one.grant.client.as_str(), one.grant.name.as_str()))
            .collect();
        assert_eq!(
            said,
            [
                ("orden-anthropic", "Orden Claude", "Orden Claude"),
                ("orden-openai", "Orden OpenAI", "My own OpenAI"),
                ("claude-code", "Claude Code", "Claude Code"),
            ]
        );
        assert!(read[0].grant.built_in && read[1].grant.built_in && !read[2].grant.built_in);
        let on_disk = std::fs::read_to_string(&path).expect("the file");
        let file: File = serde_json::from_str(&on_disk).expect("json");
        assert_eq!(file.carried, CARRIED);
        assert_eq!(file.agents[0].grant.id, "orden-anthropic");
        assert_eq!(file.agents[0].token, hashed("t"));
        let mut named = read.clone();
        named[2].grant.id = "nib-mine".into();
        named[2].grant.client = "Orden mine".into();
        named[2].grant.name = "nib \u{b7} mine".into();
        write(&path, &held_of(&named, &Threads::new())).expect("write again");
        let again = super::read(&path);
        assert_eq!(again[2].grant.id, "nib-mine");
        assert_eq!(again[2].grant.name, "nib \u{b7} mine");
    }
    #[test]
    fn a_file_that_cannot_be_carried_keeps_its_former_words_and_says_so() {
        let (_dir, path) = written("not json");
        assert!(read_carried(&path).is_err());
        assert_eq!(std::fs::read_to_string(&path).expect("the file"), "not json");
        let agents = [kept("orden-anthropic", "t")];
        let behind_a_file = path.join("agents.json");
        let trouble = kept_carried(&behind_a_file, b"before", &held_of(&agents, &Threads::new()))
            .expect_err("no folder");
        assert!(trouble.contains("former ids"), "{trouble}");
        assert_eq!(std::fs::read_to_string(&path).expect("the file"), "not json");
    }
    #[test]
    fn a_sidebar_grant_named_with_a_dot_loses_the_dot_and_nothing_else() {
        let kept = |id: &str, client: &str, name: &str| {
            let mut grant = Grant::own(id.into(), client);
            grant.name = name.into();
            grant.built_in = id.starts_with(BUILT_IN);
            Kept { grant, token: hashed("t") }
        };
        let text = serde_json::json!({
            "agents": [
                kept("orden-anthropic", "Orden \u{b7} Claude", "Orden \u{b7} Claude"),
                kept("orden-openai", "Orden \u{b7} OpenAI", "Mine"),
                kept("claude-code", "Claude Code", "Orden \u{b7} mine"),
            ],
            "chats": true,
            "helpers": true,
            "orden": true,
        })
        .to_string();
        let (_dir, path) = written(&text);
        let read = read(&path);
        let labels: Vec<(&str, &str, &str)> = read
            .iter()
            .map(|one| (one.grant.id.as_str(), one.grant.client.as_str(), one.grant.name.as_str()))
            .collect();
        assert_eq!(
            labels,
            [
                ("orden-anthropic", "Orden Claude", "Orden Claude"),
                ("orden-openai", "Orden OpenAI", "Mine"),
                ("claude-code", "Claude Code", "Orden \u{b7} mine"),
            ]
        );
        assert!(read[0].grant.built_in);
    }
    #[test]
    fn a_grant_from_before_chats_reads_and_posts_where_it_reads_and_writes_notes() {
        let mut own = Grant::own("a".into(), "A");
        own.scopes
            .retain(|one| !matches!(one, Scope::ChatsRead | Scope::ChatsWrite | Scope::NotesWrite));
        let mut other = Grant::own("b".into(), "B");
        other
            .scopes
            .retain(|one| !matches!(one, Scope::Context | Scope::ChatsRead | Scope::ChatsWrite));
        let kept = |grant: &Grant| Kept { grant: grant.clone(), token: hashed("t") };
        let text = serde_json::json!({ "agents": [kept(&own), kept(&other)] }).to_string();
        let (_dir, path) = written(&text);
        let read = read(&path);
        assert!(read[0].grant.holds(Scope::ChatsRead));
        assert!(!read[0].grant.holds(Scope::ChatsWrite));
        assert!(!read[1].grant.holds(Scope::ChatsRead));
        let mut taken = read.clone();
        taken[0].grant.scopes.retain(|one| *one != Scope::ChatsRead);
        write(&path, &held_of(&taken, &Threads::new())).expect("write again");
        assert!(!super::read(&path)[0].grant.holds(Scope::ChatsRead));
    }
    #[test]
    fn every_space_is_the_word_all() {
        let all: Spaces = serde_json::from_str("\"all\"").expect("all");
        assert_eq!(all, Spaces::All(Every::All));
        assert!(all.reach("anything"));
        let some: Spaces = serde_json::from_str("[\"A\"]").expect("named");
        assert!(some.reach("A"));
        assert!(!some.reach("B"));
        assert_eq!(serde_json::to_string(&all).expect("json"), "\"all\"");
    }
    #[test]
    fn the_defaults_are_emils() {
        let own = Grant::own("a".into(), "A");
        assert!(own.holds(Scope::Browser));
        assert!(own.holds(Scope::BrowserReader));
        assert!(own.holds(Scope::Context));
        assert!(!own.holds(Scope::BrowserScript));
        assert!(!own.holds(Scope::BrowserStorage));
        assert!(!own.holds(Scope::Settings));
        assert!(own.holds(Scope::Terminal));
        assert!(own.holds(Scope::ChatsRead) && own.holds(Scope::ChatsWrite));
        assert!(own.holds(Scope::Agents));
        assert!(own.holds(Scope::Files));
        assert!(own.asks(Category::Files));
        assert!(own.holds(Scope::Processes));
        assert!(own.holds(Scope::Network));
        assert!(own.holds(Scope::Clipboard) && own.holds(Scope::Ask));
        assert!(own.holds(Scope::Editor));
        assert!(own.holds(Scope::Time));
        assert!(own.asks(Category::Terminal));
        assert_eq!(own.mode, Mode::Unsupervised);
        assert!(own.asks(Category::Paying));
        assert_eq!(own.limits, Limits { tabs: 4, calls: 600, navigations: 60, memory: 0 });
        let other = Grant::third_party("b".into(), "B");
        assert!(!other.holds(Scope::Context));
        assert!(!other.holds(Scope::BrowserReader));
        assert!(!other.holds(Scope::ChatsRead) && !other.holds(Scope::ChatsWrite));
        assert!(!other.holds(Scope::Agents));
        assert!(!other.holds(Scope::Files));
        assert!(!other.holds(Scope::Processes));
        assert!(!other.holds(Scope::Network));
        assert!(!other.holds(Scope::Clipboard) && !other.holds(Scope::Ask));
        assert!(!other.holds(Scope::Editor));
        assert!(!other.holds(Scope::Time));
        assert_eq!(other.mode, Mode::Confirm);
    }
    #[test]
    fn a_token_finds_its_grant_and_no_other() {
        let grants = Grants::from(vec![kept("a", "one"), kept("b", "two")]);
        let found = |token: &str| {
            grants
                .0
                .lock()
                .expect("lock")
                .as_ref()
                .expect("read")
                .agents
                .iter()
                .find(|one| same(&hashed(token), &one.token))
                .map(|one| one.grant.id.clone())
        };
        assert_eq!(found("one").as_deref(), Some("a"));
        assert_eq!(found("two").as_deref(), Some("b"));
        assert_eq!(found("three"), None);
        assert_eq!(found(""), None);
    }
    #[test]
    fn a_hash_is_the_same_only_when_every_byte_is() {
        let one = hashed("token");
        assert!(same(&one, &one.clone()));
        assert!(!same(&one, &hashed("tokem")));
        assert!(!same(&one, &one[..63]));
        assert_eq!(one.len(), 64);
        assert_ne!(one, "token");
    }
    #[test]
    fn a_fresh_token_is_64_hex_characters_and_never_the_same_twice() {
        let one = fresh_token().expect("token");
        let two = fresh_token().expect("token");
        assert_eq!(one.len(), TOKEN_BYTES * 2);
        assert!(one.bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert_ne!(one, two);
    }
    #[test]
    fn an_id_comes_from_the_name_and_is_free() {
        assert_eq!(free_id("Claude Code", &[]), "claude-code");
        assert_eq!(free_id("Claude Code", &["claude-code"]), "claude-code-2");
        assert_eq!(free_id("Claude Code", &["claude-code", "claude-code-2"]), "claude-code-3");
        assert_eq!(free_id("  ", &[]), "agent");
        assert_eq!(free_id("orden-anthropic", &[]), "agent-orden-anthropic");
        assert_eq!(free_id("orden", &["agent-orden"]), "agent-orden-2");
        assert_eq!(free_id("ORDEN ", &["orden"]), "agent-orden");
        assert_eq!(free_id("Orden · Claude", &[]), "agent-orden-claude");
        assert_eq!(free_id("orden", &[]), "agent-orden");
        assert_eq!(free_id("ordentlich", &[]), "ordentlich");
        assert_eq!(free_id("Codex (CLI)", &[]), "codex-cli");
        assert_eq!(free_id("日本", &[]), "agent");
    }
}
