use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};
use tauri::AppHandle;

use crate::verbs::Category;
use orden_base::kept::Start;
use orden_base::paths::config_dir;
use orden_base::words::hex;
use orden_base::Held as _;

const TOKEN_BYTES: usize = 32;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Given {
    ToAll,
    ToOwn,
    WhenAsked,
}
macro_rules! scopes {
    ($($scope:ident $word:literal $given:ident,)*) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        pub enum Scope {
            $(#[serde(rename = $word)] $scope,)*
        }
        impl Scope {
            pub const ALL: &'static [Scope] = &[$(Scope::$scope),*];
            fn given(self) -> Given {
                match self {
                    $(Scope::$scope => Given::$given,)*
                }
            }
        }
    };
}
scopes! {
    Context "context" ToOwn,
    NotesRead "notes.read" ToAll,
    NotesWrite "notes.write" ToAll,
    ChatsRead "chats.read" ToOwn,
    ChatsWrite "chats.write" ToOwn,
    Tree "tree" ToAll,
    Workspace "workspace" ToAll,
    WorkspaceFocus "workspace.focus" ToAll,
    Browser "browser" ToAll,
    BrowserReader "browser.reader" ToOwn,
    BrowserScript "browser.script" WhenAsked,
    BrowserNetwork "browser.network" ToAll,
    BrowserStorage "browser.storage" WhenAsked,
    Settings "settings" WhenAsked,
    Terminal "terminal" ToOwn,
    Files "files" ToOwn,
    Processes "processes" ToOwn,
    Network "network" ToOwn,
    Clipboard "clipboard" ToOwn,
    Ask "ask" ToOwn,
    Editor "editor" ToOwn,
    Time "time" ToOwn,
    Agents "agents" ToOwn,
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
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SiteRule {
    Allow,
    AgentStore,
    Deny,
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
    #[serde(skip)]
    pub page: Option<String>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub chat: Option<Chat>,
    #[serde(skip)]
    pub lease: Option<Lease>,
    #[serde(skip)]
    pub line: Option<crate::endpoint::Line>,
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
    #[serde(skip)]
    pub outside: OutsideAsks,
}
impl Chat {
    pub fn allows(&self, tool: &str) -> bool {
        !self.without.iter().any(|one| one == tool)
            && self.only.as_ref().is_none_or(|only| only.iter().any(|one| one == tool))
    }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum OutsideAsks {
    #[default]
    Always,
    AsSet,
    Never,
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
    fn made(id: String, client: &str, mode: Mode, given: &[Given]) -> Self {
        let scopes = Scope::ALL.iter().copied().filter(|one| given.contains(&one.given()));
        Grant {
            id,
            name: client.to_string(),
            client: client.to_string(),
            scopes: scopes.collect(),
            spaces: Spaces::All(Every::All),
            sites: BTreeMap::new(),
            scripts: Vec::new(),
            mode,
            asks: BTreeMap::new(),
            always: BTreeMap::new(),
            programs: Vec::new(),
            limits: Limits::default(),
            created: orden_base::clock::now(),
            built_in: false,
            thread: None,
            page: None,
            chat: None,
            lease: None,
            line: None,
            call: None,
        }
    }
    pub fn own(id: String, client: &str) -> Self {
        Self::made(id, client, Mode::Unsupervised, &[Given::ToAll, Given::ToOwn])
    }
    pub fn third_party(id: String, client: &str) -> Self {
        Self::made(id, client, Mode::Confirm, &[Given::ToAll])
    }
    pub fn set_thread(&mut self, thread: Option<String>) {
        self.thread = thread.filter(|one| crate::is_thread(one));
    }
    #[must_use]
    pub fn with_full_permissions(self) -> Self {
        Self { mode: Mode::Autonomous, scopes: Scope::ALL.to_vec(), ..self }
    }
    pub fn holds(&self, scope: Scope) -> bool {
        self.asks_nothing() || self.scopes.contains(&scope)
    }
    pub fn asks(&self, category: Category) -> bool {
        self.asks.get(&category).copied().unwrap_or(true) && !self.asks_nothing()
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
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct File {
    agents: Vec<Kept>,
    chats: bool,
    helpers: bool,
    orden: bool,
    carried: u32,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    threads: Threads,
    #[serde(skip_serializing_if = "Option::is_none")]
    recovered: Option<String>,
}
impl File {
    fn grant(&self, id: &str) -> Option<Grant> {
        self.agents.iter().find(|one| one.grant.id == id).map(|one| one.grant.clone())
    }
}
static KEPT: orden_base::kept::Kept<File> = orden_base::kept::Kept::new("agents.json", begun);
fn begun(start: Start, _dir: &Path) -> File {
    let recovered = match start {
        Start::Missing => None,
        Start::Broken(aside) => Some(aside.display().to_string()),
    };
    let (chats, helpers, orden) = (true, true, true);
    File { chats, helpers, orden, carried: CARRIED, recovered, ..File::default() }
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
    for kind in kinds.into_iter().filter(|kind| kind_shaped(kind)) {
        kept_kind(threads, thread, kind);
    }
    threads.contains_key(thread)
}
const CARRIED: u32 = 1;
pub const SIDEBAR: &str = "Orden ";
const SIDEBAR_DOTTED: &str = "Orden \u{b7} ";
pub const BUILT_IN: &str = "orden-";
fn undotted(grant: &mut Grant) {
    if grant.client.starts_with(SIDEBAR_DOTTED) {
        for label in [&mut grant.client, &mut grant.name] {
            if let Some(rest) = label.strip_prefix(SIDEBAR_DOTTED) {
                *label = format!("{SIDEBAR}{rest}");
            }
        }
    }
}
const BUSY: &str = "the agents cannot be read just now";
pub trait Home {
    fn dir(&self) -> Result<PathBuf, String>;
    fn say(&self, said: &str);
}
impl Home for AppHandle {
    fn dir(&self) -> Result<PathBuf, String> {
        config_dir(self)
    }
    fn say(&self, said: &str) {
        orden_base::logs::say(self, "warn", &format!("agents: {said}"));
    }
}
#[derive(Default)]
pub struct Grants {
    held: Mutex<Option<File>>,
    writing: orden_base::Slow<()>,
    unread: AtomicBool,
}
impl Grants {
    fn with<T>(&self, home: &impl Home, with: impl FnOnce(&mut File) -> T) -> Result<T, String> {
        let dir = home.dir()?;
        let loaded = self.held.held().is_some();
        let fresh = (!loaded).then(|| read_carried(&dir));
        let mut held = self.held.held();
        if held.is_none() {
            let read = fresh.ok_or(BUSY)?;
            let trouble = read.as_ref().err();
            let told = self.unread.swap(trouble.is_some(), Ordering::SeqCst);
            if let (Some(why), false) = (trouble, told) {
                home.say(why);
            }
            let (read, trouble) = read?;
            if let Some(why) = trouble {
                home.say(&why);
            }
            *held = Some(read);
        }
        Ok(with(held.as_mut().ok_or(BUSY)?))
    }
    fn changed<T>(
        &self,
        home: &impl Home,
        change: impl FnOnce(&mut File) -> Result<T, String>,
    ) -> Result<T, String> {
        let _writing = self.writing.slowly();
        let mut next = self.with(home, |held| held.clone())?;
        let made = KEPT.update(&home.dir()?, |file| {
            let made = change(&mut next)?;
            file.clone_from(&next);
            Ok(made)
        })?;
        self.with(home, |held| *held = next)?;
        Ok(made)
    }
    pub fn thread_kinds(&self, home: &impl Home, thread: &str) -> Vec<String> {
        self.with(home, |held| held.threads.get(thread).cloned()).ok().flatten().unwrap_or_default()
    }
    pub fn keep_kind(&self, home: &impl Home, thread: &str, kind: String) -> Result<(), String> {
        self.changed(home, |held| {
            kept_kind(&mut held.threads, thread, kind);
            Ok(())
        })
    }
    pub fn forget_thread(&self, home: &impl Home, thread: &str) -> Result<(), String> {
        self.changed(home, |held| {
            held.threads.remove(thread);
            Ok(())
        })
    }
    pub fn carry_kinds(
        &self,
        home: &impl Home,
        thread: &str,
        kinds: Vec<String>,
    ) -> Result<bool, String> {
        self.changed(home, |held| Ok(carried_kinds(&mut held.threads, thread, kinds)))
    }
    pub fn by_token(&self, home: &impl Home, token: &str) -> Option<Grant> {
        let said = hashed(token);
        let theirs = |held: &mut File| {
            let found: Vec<_> = held.agents.iter().filter(|one| same(&said, &one.token)).collect();
            found.first().map(|one| one.grant.clone())
        };
        self.with(home, theirs).ok().flatten()
    }
    pub fn by_id(&self, home: &impl Home, id: &str) -> Option<Grant> {
        self.with(home, |held| held.grant(id)).ok().flatten()
    }
    pub fn all(&self, home: &impl Home) -> Result<Vec<Grant>, String> {
        self.with(home, |held| held.agents.iter().map(|one| one.grant.clone()).collect())
    }
    pub fn mint(
        &self,
        home: &impl Home,
        client: &str,
        make: impl FnOnce(String, &str) -> Grant,
    ) -> Result<(Grant, String), String> {
        let token = fresh_token()?;
        self.changed(home, |held| {
            let ids: Vec<&str> = held.agents.iter().map(|one| one.grant.id.as_str()).collect();
            let mut grant = make(free_id(client, &ids), client);
            if held.recovered.is_some() && grant.built_in {
                grant.mode = Mode::Confirm;
            }
            held.agents.push(Kept { grant: grant.clone(), token: hashed(&token) });
            Ok((grant, token))
        })
    }
    pub fn replace(
        &self,
        home: &impl Home,
        was: &Grant,
        now: Option<Grant>,
    ) -> Result<Vec<Grant>, String> {
        self.changed(home, |held| replaced(&mut held.agents, was, now))
    }
    pub fn change(
        &self,
        home: &impl Home,
        id: &str,
        change: impl FnOnce(&mut Grant),
    ) -> Result<(), String> {
        self.changed(home, |held| {
            let found = held.agents.iter_mut().find(|one| one.grant.id == id);
            change(&mut found.ok_or("there is no such agent")?.grant);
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
    crate::AGENTS.get()?.grants.held.held().as_ref()?.grant(id)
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
        for (carried, held, given) in [
            (file.chats, Scope::NotesRead, Scope::ChatsRead),
            (file.chats, Scope::NotesWrite, Scope::ChatsWrite),
            (file.helpers, Scope::Context, Scope::Agents),
        ] {
            let due = !carried && grant.holds(Scope::Context) && grant.holds(held);
            if due && !grant.holds(given) {
                grant.scopes.push(given);
            }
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
    let stem = orden_base::letters::dashed(client, 32);
    let stem = if stem.is_empty() { "agent" } else { &stem };
    let kept = format!("agent-{stem}");
    let built_in = |prefix: &str| stem == prefix.trim_end_matches('-') || stem.starts_with(prefix);
    let stem = if built_in(BUILT_IN) { kept.as_str() } else { stem };
    orden_base::letters::free_id(stem, 64, |id| taken.contains(&id))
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
pub fn same(one: &str, other: &str) -> bool {
    one.len() == other.len()
        && one.bytes().zip(other.bytes()).fold(0, |differences, (a, b)| differences | (a ^ b)) == 0
}
#[tauri::command(async)]
pub fn agents_read(app: AppHandle) -> Result<Vec<Grant>, String> {
    crate::state(&app).grants.all(&app)
}
#[tauri::command(async)]
pub fn agents_write(app: AppHandle, was: Grant, now: Option<Grant>) -> Result<Vec<Grant>, String> {
    crate::state(&app).grants.replace(&app, &was, now)
}
#[tauri::command(async)]
pub fn agents_mint(app: AppHandle, name: String) -> Result<Minted, String> {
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
mod tests {
    use super::*;
    use orden_base::paths::put;
    use std::fs;

    impl<S: Fn(&str)> Home for (&Path, S) {
        fn dir(&self) -> Result<PathBuf, String> {
            Ok(self.0.to_owned())
        }
        fn say(&self, said: &str) {
            self.1(said);
        }
    }
    fn quiet(one: &str) {
        assert!(one.is_empty(), "{one}");
    }
    fn kept(id: &str, token: &str) -> Kept {
        Kept { grant: Grant::own(id.into(), id), token: hashed(token) }
    }
    fn labelled(id: &str, client: &str, name: &str) -> Kept {
        let grant = Grant { name: name.into(), ..Grant::own(id.into(), client) };
        Kept { grant, token: hashed("t") }
    }
    fn labels(agents: &[Kept]) -> Vec<(&str, &str, &str, bool)> {
        let grants = agents.iter().map(|one| &one.grant);
        grants
            .map(|one| (one.id.as_str(), one.client.as_str(), one.name.as_str(), one.built_in))
            .collect()
    }
    fn built_in(id: String, client: &str) -> Grant {
        Grant { built_in: true, ..Grant::own(id, client) }
    }
    fn empty() -> File {
        begun(Start::Missing, Path::new(""))
    }
    fn holding(agents: Vec<Kept>) -> Grants {
        Grants { held: Mutex::new(Some(File { agents, ..empty() })), ..Grants::default() }
    }
    fn file_in(dir: &Path) -> File {
        read_carried(dir).expect("read").0
    }
    fn written(bytes: impl AsRef<[u8]>) -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("dir");
        put(dir.path().join("agents.json"), bytes).expect("write");
        dir
    }
    #[test]
    fn a_thread_s_always_is_written_with_the_agents_and_read_back_with_them() {
        let dir = tempfile::tempdir().expect("a folder");
        let home = (dir.path(), quiet);
        let store = Grants::default();
        store.mint(&home, "A", Grant::own).expect("made");
        for kind in ["edit_note", "edit_note", "browser_click@shop.example"] {
            store.keep_kind(&home, "t1", kind.into()).expect("kept");
        }
        for one in [&store, &Grants::default()] {
            let kinds = one.thread_kinds(&home, "t1");
            assert_eq!(kinds, ["edit_note", "browser_click@shop.example"]);
            assert_eq!(one.all(&home).expect("read").len(), 1);
        }
        store.forget_thread(&home, "t1").expect("forgotten");
        assert_eq!(file_in(dir.path()).threads, Threads::new());
    }
    #[test]
    fn an_always_carried_from_the_page_is_taken_once_per_thread_and_only_in_its_shape() {
        let mut threads = Threads::new();
        let given =
            vec!["edit_note".into(), "edit_note".into(), "edit_note:a".into(), String::new()];
        assert!(carried_kinds(&mut threads, "t1", given));
        assert!(!carried_kinds(&mut threads, "t1", vec!["trash_file".into()]));
        assert_eq!(threads["t1"], ["edit_note"]);
        for bad in ["", "edit_note:a", "verb@", "@site", "a\nb"] {
            assert!(!carried_kinds(&mut threads, "t2", vec![bad.into()]), "{bad}");
        }
        assert!(!threads.contains_key("t2"));
        for (verb, site) in [
            ("mcp__f__echo", None),
            ("explorer_mkdir", Some("C:\\Users\\John Doe\\Notes")),
            ("explorer_move", Some("/home/me@work/a b")),
            ("http", Some("http:docs.example")),
        ] {
            let kind = crate::approvals::kind_of(verb, site);
            assert!(kind_shaped(&kind), "{kind}");
        }
    }
    #[test]
    fn a_file_that_cannot_be_reached_or_is_not_this_version_s_is_never_moved_or_written_over() {
        let mut later = serde_json::to_value(kept("a", "t")).expect("json");
        later["mode"] = "a_mode_from_a_later_version".into();
        let later = serde_json::json!({ "agents": [later] }).to_string();
        for text in [None, Some("null"), Some(r#"{"agents": 3}"#), Some(later.as_str())] {
            let dir = tempfile::tempdir().expect("a folder");
            let path = dir.path().join("agents.json");
            if let Some(text) = text {
                put(&path, text).expect("written");
            } else {
                fs::create_dir(&path).expect("a folder in its place");
                put(path.join("kept"), "kept").expect("written");
            }
            let before = fs::read(&path).ok();
            let store = Grants::default();
            let said = std::cell::Cell::new(0);
            let home = (dir.path(), |_: &str| said.set(said.get() + 1));
            assert!(store.all(&home).is_err());
            assert!(store.keep_kind(&home, "t1", "edit_note".into()).is_err());
            assert!(store.forget_thread(&home, "t1").is_err());
            assert!(store.mint(&home, "Orden Claude", built_in).is_err());
            assert_eq!(fs::read(&path).ok(), before);
            assert_eq!(fs::read_dir(dir.path()).expect("the folder").count(), 1);
            assert_eq!(said.get(), 1);
        }
    }
    #[test]
    fn a_built_in_agent_made_anew_where_no_file_was_broken_starts_as_it_always_did() {
        let dir = tempfile::tempdir().expect("a folder");
        let made = Grants::default().mint(&(dir.path(), quiet), "Orden Claude", built_in);
        assert_eq!(made.expect("made").0.mode, Mode::Unsupervised);
        let text = fs::read_to_string(dir.path().join("agents.json")).expect("the file");
        assert!(!text.contains("recovered"));
    }
    #[test]
    fn a_file_that_cannot_be_parsed_is_kept_aside_once_and_no_agent_is_paired_until_one_pairs() {
        for broken in [&b"not json"[..], &[0xff, 0xfe, 0x00], b"", br#"{"agents": [{"grant""#] {
            let dir = written(broken);
            let at = dir.path();
            let earlier = at.join("agents.unread.json");
            put(&earlier, "an earlier one").expect("written");
            let store = Grants::default();
            let home = (at, quiet);
            let moved = at.join("agents.unread 2.json");
            let recovered = File { recovered: Some(moved.display().to_string()), ..empty() };
            assert_eq!(store.with(&home, |held| held.clone()), Ok(recovered.clone()));
            assert_eq!(read_carried(at), Ok((recovered, None)));
            let mut ids = Vec::new();
            let again = Grants::default();
            for (store, client, make, mode) in [
                (&store, "Orden Claude", built_in as fn(String, &str) -> Grant, Mode::Confirm),
                (&store, "Codex", Grant::own, Mode::Unsupervised),
                (&again, "Orden Codex", built_in, Mode::Confirm),
            ] {
                let (grant, _) = store.mint(&home, client, make).expect("made");
                assert_eq!(grant.mode, mode, "{client}");
                ids.push(grant.id);
            }
            let read: Vec<_> = file_in(at).agents.into_iter().map(|one| one.grant.id).collect();
            assert_eq!(read, ids);
            assert_eq!(fs::read(&moved).expect("kept aside"), broken);
            assert_eq!(fs::read_to_string(&earlier).expect("earlier"), "an earlier one");
        }
    }
    #[test]
    fn a_file_damaged_while_orden_runs_is_kept_aside_and_its_agents_stay_paired() {
        let dir = tempfile::tempdir().expect("a folder");
        let home = (dir.path(), quiet);
        let store = Grants::default();
        store.mint(&home, "Codex", Grant::own).expect("paired");
        put(dir.path().join("agents.json"), "{").expect("damaged");
        store.mint(&home, "Gemini", Grant::own).expect("paired");
        let read = file_in(dir.path());
        assert!(read.grant("codex").is_some() && read.grant("gemini").is_some());
        let aside = fs::read_to_string(dir.path().join("agents.unread.json"));
        assert_eq!(aside.expect("kept aside"), "{");
    }
    #[test]
    fn a_change_that_cannot_be_written_is_not_held_either() {
        let dir = written("not a folder");
        let behind_a_file = dir.path().join("agents.json");
        let home = (behind_a_file.as_path(), quiet);
        let store = holding(vec![kept("a", "t")]);
        let before = store.with(&home, |held| held.clone()).expect("held");
        let wrote = store.changed(&home, |held| {
            held.agents.clear();
            held.threads.insert("t1".into(), vec!["edit_note".into()]);
            Ok(())
        });
        assert!(wrote.is_err());
        assert_eq!(store.with(&home, |held| held.clone()), Ok(before));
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
    fn a_grant_round_trips_through_the_file_shape_and_a_scope_no_longer_known_is_dropped() {
        let grant = Grant {
            sites: [("bank.example".into(), SiteRule::AgentStore)].into(),
            asks: [(Category::Sending, false)].into(),
            always: [("shop.example".into(), vec![Category::Paying])].into(),
            spaces: Spaces::Named(vec!["Research".into()]),
            ..Grant::own("claude-code".into(), "Claude Code")
        };
        let agents = vec![Kept { grant: grant.clone(), token: hashed("t") }];
        let mut value = serde_json::to_value(File { agents, ..empty() }).expect("json");
        let one = &mut value["agents"][0];
        assert_eq!(one["sites"]["bank.example"], "agent-store");
        assert_eq!(one["spaces"][0], "Research");
        assert_eq!(one["mode"], "unsupervised");
        assert_eq!(one["asks"]["sending"], false);
        let scopes = one["scopes"].as_array_mut().expect("scopes");
        assert!(scopes.contains(&"browser.reader".into()));
        scopes.insert(0, "applications".into());
        scopes.push("someday".into());
        let read = file_in(written(value.to_string()).path()).agents;
        assert_eq!(read, [Kept { grant, token: hashed("t") }]);
    }
    #[test]
    fn the_file_from_before_the_rename_is_carried_once_and_kept_carried() {
        let text = serde_json::json!({
            "agents": [
                labelled("nib-anthropic", "nib \u{b7} Claude", "nib \u{b7} Claude"),
                labelled("nib-openai", "nib \u{b7} OpenAI", "My own OpenAI"),
                labelled("claude-code", "Claude Code", "Claude Code"),
            ],
            "chats": true,
            "helpers": true,
        });
        let dir = written(text.to_string());
        let (held, trouble) = read_carried(dir.path()).expect("read");
        assert_eq!(trouble, None);
        assert_eq!(
            labels(&held.agents),
            [
                ("orden-anthropic", "Orden Claude", "Orden Claude", true),
                ("orden-openai", "Orden OpenAI", "My own OpenAI", true),
                ("claude-code", "Claude Code", "Claude Code", false),
            ]
        );
        assert_eq!(KEPT.read(dir.path()), Ok(held.clone()));
        let later = labelled("nib-mine", "Orden mine", "nib \u{b7} mine");
        let agents = vec![later.clone()];
        let kept = serde_json::to_string(&File { agents, ..held }).expect("json");
        assert_eq!(file_in(written(kept).path()).agents, [later]);
    }
    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_carried_keeps_its_former_words_and_says_so() {
        use std::os::unix::fs::PermissionsExt as _;
        let former = labelled("nib-anthropic", "nib \u{b7} Claude", "Claude");
        let text = serde_json::json!({ "agents": [former] }).to_string();
        let dir = written(&text);
        let mode = |mode: u32| {
            fs::set_permissions(dir.path(), fs::Permissions::from_mode(mode)).expect("mode");
        };
        mode(0o555);
        let read = read_carried(dir.path());
        mode(0o755);
        let (held, trouble) = read.expect("read");
        assert_eq!(held.agents[0].grant.id, "orden-anthropic");
        assert!(trouble.expect("said").contains("former ids"));
        let on_disk = fs::read_to_string(dir.path().join("agents.json"));
        assert_eq!(on_disk.expect("the file"), text);
    }
    #[test]
    fn a_sidebar_grant_named_with_a_dot_loses_the_dot_and_nothing_else() {
        let agents = vec![
            labelled("orden-anthropic", "Orden \u{b7} Claude", "Orden \u{b7} Claude"),
            labelled("orden-openai", "Orden \u{b7} OpenAI", "Mine"),
            labelled("claude-code", "Claude Code", "Orden \u{b7} mine"),
        ];
        let mut file = File { agents, carried: 0, ..empty() };
        carry(&mut file);
        assert_eq!(
            labels(&file.agents),
            [
                ("orden-anthropic", "Orden Claude", "Orden Claude", false),
                ("orden-openai", "Orden OpenAI", "Mine", false),
                ("claude-code", "Claude Code", "Orden \u{b7} mine", false),
            ]
        );
    }
    #[test]
    fn a_grant_from_before_chats_reads_and_posts_where_it_reads_and_writes_notes() {
        let with = |scopes: &[Scope]| {
            let mut one = kept("a", "t");
            one.grant.scopes = scopes.to_vec();
            one
        };
        let agents = vec![with(&[Scope::Context, Scope::NotesRead]), with(&[Scope::NotesRead])];
        let mut file = File { agents, chats: false, helpers: false, ..empty() };
        carry(&mut file);
        let read = [Scope::Context, Scope::NotesRead, Scope::ChatsRead, Scope::Agents];
        assert_eq!(file.agents[0].grant.scopes, read);
        assert_eq!(file.agents[1].grant.scopes, [Scope::NotesRead]);
        file.agents[0].grant.scopes.truncate(2);
        carry(&mut file);
        assert_eq!(file.agents[0].grant.scopes.len(), 2);
    }
    #[test]
    fn every_space_is_the_word_all() {
        let read = |said| serde_json::from_value::<Spaces>(said).expect("spaces");
        let (all, some) = (read("all".into()), read(serde_json::json!(["A"])));
        assert_eq!(all, Spaces::All(Every::All));
        assert!(all.reach("anything") && some.reach("A") && !some.reach("B"));
        assert_eq!(serde_json::to_value(&all).expect("json"), "all");
    }
    #[test]
    fn the_defaults_are_emils() {
        let own = Grant::own("a".into(), "A");
        let kept_back = Scope::ALL.iter().copied().filter(|one| !own.holds(*one));
        let asked = [Scope::BrowserScript, Scope::BrowserStorage, Scope::Settings];
        assert_eq!(kept_back.collect::<Vec<_>>(), asked);
        assert_eq!(own.mode, Mode::Unsupervised);
        assert!(own.asks(Category::Files) && own.asks(Category::Paying));
        assert_eq!(own.limits, Limits { tabs: 4, calls: 600, navigations: 60, memory: 0 });
        let other = Grant::third_party("b".into(), "B");
        let scopes = serde_json::json!([
            "notes.read",
            "notes.write",
            "tree",
            "workspace",
            "workspace.focus",
            "browser",
            "browser.network"
        ]);
        assert_eq!(serde_json::to_value(&other.scopes).expect("words"), scopes);
        assert_eq!(other.mode, Mode::Confirm);
    }
    #[test]
    fn a_token_finds_its_grant_and_no_other() {
        let grants = holding(vec![kept("a", "one"), kept("b", "two")]);
        for (token, id) in [("one", Some("a")), ("two", Some("b")), ("three", None), ("", None)] {
            let found = grants.by_token(&(Path::new(""), quiet), token);
            assert_eq!(found.map(|grant| grant.id).as_deref(), id);
        }
        let one = hashed("token");
        assert!(same(&one, &one.clone()));
        assert!(!same(&one, &hashed("tokem")));
        assert!(!same(&one, one.get(..63).expect("63 letters")));
    }
    #[test]
    fn a_fresh_token_is_64_hex_characters_and_never_the_same_twice() {
        let one = fresh_token().expect("token");
        assert_eq!(one.len(), TOKEN_BYTES * 2);
        assert!(one.bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert_ne!(one, fresh_token().expect("token"));
    }
    #[test]
    fn an_id_comes_from_the_name_and_is_free() {
        for (client, taken, id) in [
            ("Claude Code", &[][..], "claude-code"),
            ("Claude Code", &["claude-code"], "claude-code-2"),
            ("Claude Code", &["claude-code", "claude-code-2"], "claude-code-3"),
            ("  ", &[], "agent"),
            ("orden-anthropic", &[], "agent-orden-anthropic"),
            ("orden", &["agent-orden"], "agent-orden-2"),
            ("ORDEN ", &["orden"], "agent-orden"),
            ("Orden · Claude", &[], "agent-orden-claude"),
            ("orden", &[], "agent-orden"),
            ("ordentlich", &[], "ordentlich"),
            ("Codex (CLI)", &[], "codex-cli"),
            ("日本", &[], "agent"),
        ] {
            assert_eq!(free_id(client, taken), id);
        }
    }
}
