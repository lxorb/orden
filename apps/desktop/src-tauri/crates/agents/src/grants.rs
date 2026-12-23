use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tauri::AppHandle;

use crate::verbs::Category;
use orden_base::kept::Start;
use orden_base::paths::config_dir;
use orden_base::Held as _;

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
    #[serde(skip)]
    pub call: Option<crate::approvals::Call>,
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
            call: None,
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
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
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
static KEPT: orden_base::kept::Kept<File> = orden_base::kept::Kept::new("agents.json", begun);
fn begun(start: Start, _dir: &Path) -> File {
    File {
        agents: Vec::new(),
        chats: true,
        helpers: true,
        orden: true,
        carried: CARRIED,
        threads: Threads::new(),
        recovered: match start {
            Start::Missing => None,
            Start::Broken(aside) => Some(aside.display().to_string()),
        },
    }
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
#[derive(Default)]
pub struct Grants(Mutex<Option<File>>, Mutex<()>, AtomicBool);
impl Grants {
    fn with<T>(&self, app: &AppHandle, with: impl FnOnce(&mut File) -> T) -> Result<T, String> {
        self.with_at(&config_dir(app)?, &|said| told(app, said), with)
    }
    fn changed<T>(
        &self,
        app: &AppHandle,
        change: impl FnOnce(&mut File) -> Result<T, String>,
    ) -> Result<T, String> {
        self.changed_at(&config_dir(app)?, &|said| told(app, said), change)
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
        dir: &Path,
        say: &dyn Fn(&str),
        with: impl FnOnce(&mut File) -> T,
    ) -> Result<T, String> {
        let loaded = self.0.held().is_some();
        let fresh = (!loaded).then(|| read_carried(dir));
        let mut held = self.0.held();
        if held.is_none() {
            let (read, trouble) = self.told_once(fresh.ok_or(BUSY)?, say)?;
            if let Some(trouble) = trouble {
                say(&trouble);
            }
            *held = Some(read);
        }
        Ok(with(held.as_mut().ok_or(BUSY)?))
    }
    fn changed_at<T>(
        &self,
        dir: &Path,
        say: &dyn Fn(&str),
        change: impl FnOnce(&mut File) -> Result<T, String>,
    ) -> Result<T, String> {
        let writing = self.1.held();
        let mut next = self.with_at(dir, say, |held| held.clone())?;
        let made = KEPT.update(dir, |file| {
            let made = change(&mut next)?;
            file.clone_from(&next);
            Ok(made)
        })?;
        self.with_at(dir, say, |held| *held = next)?;
        drop(writing);
        Ok(made)
    }
    pub fn thread_kinds(&self, app: &AppHandle, thread: &str) -> Vec<String> {
        self.with(app, |held| held.threads.get(thread).cloned().unwrap_or_default())
            .unwrap_or_default()
    }
    pub fn keep_kind(&self, app: &AppHandle, thread: &str, kind: String) -> Result<(), String> {
        self.keep_kind_at(&config_dir(app)?, &|said| told(app, said), thread, kind)
    }
    fn keep_kind_at(
        &self,
        dir: &Path,
        say: &dyn Fn(&str),
        thread: &str,
        kind: String,
    ) -> Result<(), String> {
        self.changed_at(dir, say, |held| {
            kept_kind(&mut held.threads, thread, kind);
            Ok(())
        })
    }
    pub fn forget_thread(&self, app: &AppHandle, thread: &str) -> Result<(), String> {
        self.forget_thread_at(&config_dir(app)?, &|said| told(app, said), thread)
    }
    fn forget_thread_at(&self, dir: &Path, say: &dyn Fn(&str), thread: &str) -> Result<(), String> {
        self.changed_at(dir, say, |held| {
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
        self.mint_at(&config_dir(app)?, &|said| told(app, said), client, make)
    }
    fn mint_at(
        &self,
        dir: &Path,
        say: &dyn Fn(&str),
        client: &str,
        make: impl FnOnce(String, &str) -> Grant,
    ) -> Result<(Grant, String), String> {
        let token = fresh_token()?;
        self.changed_at(dir, say, |held| {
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
    pub fn replace(
        &self,
        app: &AppHandle,
        was: &Grant,
        now: Option<Grant>,
    ) -> Result<Vec<Grant>, String> {
        self.changed(app, |held| replaced(&mut held.agents, was, now))
    }
    pub fn change(
        &self,
        app: &AppHandle,
        id: &str,
        change: impl FnOnce(&mut Grant),
    ) -> Result<(), String> {
        self.change_at(&config_dir(app)?, &|said| told(app, said), id, change)
    }
    fn change_at(
        &self,
        dir: &Path,
        say: &dyn Fn(&str),
        id: &str,
        change: impl FnOnce(&mut Grant),
    ) -> Result<(), String> {
        self.changed_at(dir, say, |held| {
            let kept = &mut held.agents;
            let Some(one) = kept.iter_mut().find(|one| one.grant.id == id) else {
                return Err("there is no such agent".to_string());
            };
            change(&mut one.grant);
            Ok(())
        })
    }
}
fn as_the_page_reads(grant: &Grant) -> Grant {
    let mode = if grant.mode == Mode::Autonomous { Mode::Unsupervised } else { grant.mode };
    Grant { mode, built_in: false, ..grant.clone() }
}
fn replaced(agents: &mut Vec<Kept>, was: &Grant, now: Option<Grant>) -> Result<Vec<Grant>, String> {
    if let Some(at) = agents.iter().position(|one| one.grant.id == was.id) {
        let held = &mut agents[at].grant;
        if as_the_page_reads(held) != as_the_page_reads(was) {
            return Err("this agent was changed in the meantime".to_owned());
        }
        match now {
            None => drop(agents.remove(at)),
            Some(now) => {
                let mode = if now.mode == Mode::Autonomous { held.mode } else { now.mode };
                *held = Grant {
                    id: held.id.clone(),
                    client: held.client.clone(),
                    created: held.created,
                    built_in: held.built_in,
                    mode,
                    ..now
                };
            }
        }
    }
    Ok(agents.iter().map(|one| one.grant.clone()).collect())
}
pub fn cached(id: &str) -> Option<Grant> {
    crate::AGENTS
        .get()?
        .grants
        .0
        .held()
        .as_ref()?
        .agents
        .iter()
        .find(|one| one.grant.id == id)
        .map(|one| one.grant.clone())
}
fn told(app: &AppHandle, said: &str) {
    orden_base::logs::say(app, "warn", &format!("agents: {said}"));
}
fn known_scopes<'de, D: serde::Deserializer<'de>>(said: D) -> Result<Vec<Scope>, D::Error> {
    let all = Vec::<serde_json::Value>::deserialize(said)?;
    Ok(all.into_iter().filter_map(|one| serde_json::from_value(one).ok()).collect())
}
fn read_carried(dir: &Path) -> Result<(File, Option<String>), String> {
    let mut file = KEPT.read(dir)?;
    let carried = file.carried >= CARRIED;
    carry(&mut file);
    if carried {
        return Ok((file, None));
    }
    let written = KEPT.update(dir, |now| {
        carry(now);
        Ok(now.clone())
    });
    Ok(match written {
        Ok(now) => (now, None),
        Err(error) => {
            (file, Some(format!("the agents stay under their former ids on disk: {error}")))
        }
    })
}
fn carry(file: &mut File) {
    for Kept { grant, .. } in &mut file.agents {
        if !file.chats {
            with_chats(grant);
        }
        if !file.helpers {
            with_helpers(grant);
        }
        undotted(grant);
    }
    if file.carried < CARRIED {
        let mut grants: Vec<_> = file.agents.iter_mut().map(|one| &mut one.grant).collect();
        crate::former_grants::carried(&mut grants, file.orden);
        file.carried = CARRIED;
    }
    (file.chats, file.helpers, file.orden) = (true, true, true);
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
    was: Grant,
    now: Option<Grant>,
) -> Result<Vec<Grant>, String> {
    orden_base::labels::from_the_app(&webview)?;
    crate::state(&app).grants.replace(&app, &was, now)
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
            Mutex::new(Some(File { agents: kept, ..begun(Start::Missing, Path::new("")) })),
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
    fn empty() -> File {
        begun(Start::Missing, Path::new(""))
    }
    fn read(dir: &tempfile::TempDir) -> Vec<Kept> {
        read_carried(dir.path()).expect("read").0.agents
    }
    fn write(dir: &tempfile::TempDir, agents: &[Kept], threads: &Threads) {
        let wrote: Result<(), String> = KEPT.update(dir.path(), |file| {
            *file = File { agents: agents.to_vec(), threads: threads.clone(), ..empty() };
            Ok(())
        });
        wrote.expect("written");
    }
    fn written(text: &str) -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("dir");
        std::fs::write(dir.path().join("agents.json"), text).expect("write");
        dir
    }
    #[test]
    fn a_thread_s_always_is_written_with_the_agents_and_read_back_with_them() {
        let dir = tempfile::tempdir().expect("a folder");
        let agents = vec![Kept { grant: Grant::own("a".into(), "A"), token: hashed("t") }];
        let mut threads = Threads::new();
        kept_kind(&mut threads, "t1", "edit_note".into());
        kept_kind(&mut threads, "t1", "edit_note".into());
        kept_kind(&mut threads, "t1", "browser_click@shop.example".into());
        write(&dir, &agents, &threads);
        let threads_in = || read_carried(dir.path()).expect("read").0.threads;
        assert_eq!(threads_in(), threads);
        assert_eq!(threads_in()["t1"], ["edit_note", "browser_click@shop.example"]);
        assert_eq!(read(&dir).len(), 1);
        threads.remove("t1");
        write(&dir, &agents, &threads);
        assert_eq!(threads_in(), Threads::new());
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
            let at = dir.path();
            assert!(store.with_at(at, &say, |held| held.agents.len()).is_err());
            assert!(store.changed_at(at, &say, |_| Ok(())).is_err());
            assert!(store.keep_kind_at(at, &say, "t1", "edit_note".into()).is_err());
            assert!(store.forget_thread_at(at, &say, "t1").is_err());
            assert!(store.mint_at(at, &say, "Orden Claude", built_in).is_err());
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
        let (grant, _) = store.mint_at(dir.path(), &said, "Orden Claude", built_in).expect("made");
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
            let say = |one: &str| assert!(one.is_empty(), "{one}");
            let at = dir.path();
            let moved = at.join("agents.unread 2.json");
            let recovered = File { recovered: Some(moved.display().to_string()), ..empty() };
            assert_eq!(store.with_at(at, &say, |held| held.clone()), Ok(recovered.clone()));
            assert_eq!(std::fs::read(&moved).expect("kept aside"), broken);
            assert_eq!(read_carried(at), Ok((recovered, None)));
            let (sidebar, _) = store.mint_at(at, &say, "Orden Claude", built_in).expect("made");
            assert_eq!(sidebar.mode, Mode::Confirm);
            let (paired, _) = store.mint_at(at, &say, "Codex", Grant::own).expect("paired");
            assert_eq!(paired.mode, Mode::Unsupervised);
            let after = Grants::default();
            let (later, _) = after.mint_at(at, &say, "Orden Codex", built_in).expect("made");
            assert_eq!(later.mode, Mode::Confirm);
            let ids: Vec<String> = read(&dir).into_iter().map(|one| one.grant.id).collect();
            assert_eq!(ids, [sidebar.id, paired.id, later.id]);
            assert_eq!(std::fs::read(&moved).expect("still aside"), broken);
            assert_eq!(std::fs::read_to_string(&earlier).expect("earlier"), "an earlier one");
        }
    }
    #[test]
    fn a_file_damaged_while_orden_runs_is_kept_aside_and_its_agents_stay_paired() {
        let dir = tempfile::tempdir().expect("a folder");
        let store = Grants::default();
        let say = |one: &str| assert!(one.is_empty(), "{one}");
        store.mint_at(dir.path(), &say, "Codex", Grant::own).expect("paired");
        std::fs::write(dir.path().join("agents.json"), "{").expect("damaged");
        store.mint_at(dir.path(), &say, "Gemini", Grant::own).expect("paired");
        let ids: Vec<String> = read(&dir).into_iter().map(|one| one.grant.id).collect();
        assert_eq!(ids, ["codex", "gemini"]);
        let aside = std::fs::read_to_string(dir.path().join("agents.unread.json"));
        assert_eq!(aside.expect("kept aside"), "{");
    }
    #[test]
    fn a_change_that_cannot_be_written_is_not_held_either() {
        let dir = written("not a folder");
        let behind_a_file = dir.path().join("agents.json");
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
    fn a_grant_is_replaced_or_removed_only_by_a_change_made_from_what_is_held() {
        let mut agents = vec![kept("a", "one"), kept("b", "two")];
        agents[0].grant.mode = Mode::Autonomous;
        agents[0].grant.built_in = true;
        let read = as_the_page_reads(&agents[0].grant);
        let narrower = Grant { scopes: Vec::new(), mode: Mode::Confirm, ..read.clone() };
        replaced(&mut agents, &read, Some(narrower)).expect("made from what is held");
        assert!(agents[0].grant.scopes.is_empty() && agents[0].grant.built_in);
        let held = agents.clone();
        replaced(&mut agents, &read, Some(read.clone())).expect_err("made from an older one");
        replaced(&mut agents, &read, None).expect_err("made from an older one");
        assert_eq!(agents, held);
        let now = agents[0].grant.clone();
        replaced(&mut agents, &now, None).expect("removed");
        assert_eq!(replaced(&mut agents, &now, Some(now.clone())), Ok(vec![held[1].grant.clone()]));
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
            ..empty()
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
            ..empty()
        })
        .expect("json");
        let scopes = value["agents"][0]["scopes"].as_array_mut().expect("scopes");
        scopes.insert(0, "applications".into());
        scopes.push("someday".into());
        let read = read(&written(&value.to_string()));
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
        let dir = written(&text);
        let (held, trouble) = read_carried(dir.path()).expect("read");
        assert_eq!(trouble, None);
        let agents = held.agents;
        let said: Vec<(&str, &str, &str)> = agents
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
        assert!(agents[0].grant.built_in && agents[1].grant.built_in && !agents[2].grant.built_in);
        let on_disk = std::fs::read_to_string(dir.path().join("agents.json")).expect("the file");
        let file: File = serde_json::from_str(&on_disk).expect("json");
        assert_eq!(file.carried, CARRIED);
        assert_eq!(file.agents[0].grant.id, "orden-anthropic");
        assert_eq!(file.agents[0].token, hashed("t"));
        let mut named = agents;
        named[2].grant.id = "nib-mine".into();
        named[2].grant.client = "Orden mine".into();
        named[2].grant.name = "nib \u{b7} mine".into();
        write(&dir, &named, &Threads::new());
        let again = read(&dir);
        assert_eq!(again[2].grant.id, "nib-mine");
        assert_eq!(again[2].grant.name, "nib \u{b7} mine");
    }
    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_carried_keeps_its_former_words_and_says_so() {
        use std::os::unix::fs::PermissionsExt as _;
        let mode = |dir: &tempfile::TempDir, mode: u32| {
            std::fs::set_permissions(dir.path(), std::fs::Permissions::from_mode(mode))
                .expect("mode");
        };
        let mut former = kept("nib-anthropic", "t");
        former.grant.client = "nib \u{b7} Claude".into();
        let text = serde_json::json!({ "agents": [former] }).to_string();
        let dir = written(&text);
        mode(&dir, 0o555);
        let read = read_carried(dir.path());
        mode(&dir, 0o755);
        let (held, trouble) = read.expect("read");
        assert_eq!(held.agents[0].grant.id, "orden-anthropic");
        assert!(trouble.expect("said").contains("former ids"));
        let on_disk = std::fs::read_to_string(dir.path().join("agents.json"));
        assert_eq!(on_disk.expect("the file"), text);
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
        let read = read(&written(&text));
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
        let dir = written(&text);
        let mut taken = read(&dir);
        assert!(taken[0].grant.holds(Scope::ChatsRead));
        assert!(!taken[0].grant.holds(Scope::ChatsWrite));
        assert!(!taken[1].grant.holds(Scope::ChatsRead));
        taken[0].grant.scopes.retain(|one| *one != Scope::ChatsRead);
        write(&dir, &taken, &Threads::new());
        assert!(!read(&dir)[0].grant.holds(Scope::ChatsRead));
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
        assert!(!same(&one, one.get(..63).expect("63 letters")));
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
