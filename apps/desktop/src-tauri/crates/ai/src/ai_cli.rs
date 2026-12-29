mod args;
mod card;
mod codex_app;
mod enroll;
mod gemini;
mod home;
mod run;
mod say;
mod session;
mod setup;

use orden_base::Held as _;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{mpsc, Arc, Condvar, LazyLock, Mutex, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Webview};

use crate::ai_agent::{Builtin, Chat, Loan};
pub use args::Tool;
use args::{Effort, Mode, Shape};
use codex_app::Host;
use gemini::Gemini;
use home::Home;
use orden_base::program::Program;
use run::{Heard, Running, Said};
use say::{Message, Output, Say};
use session::{Claude, Serving};

fn claude_code_offered() -> bool {
    !matches!(option_env!("ORDEN_CLAUDE_CODE"), Some("off" | "0" | "false"))
}
const ASKING: Duration = Duration::from_secs(300);
const IDLE: Duration = Duration::from_secs(3600);
const RESTING: usize = 4;
const TELLING: Duration = Duration::from_secs(30);
const GONE: &str = "the page that asked has gone";
#[derive(Default)]
pub struct Asks(Mutex<All>, Condvar);
#[derive(Default)]
struct All {
    closing: bool,
    last: u64,
    places: HashMap<String, Placed>,
    hosts: HashMap<HostKey, Arc<Host>>,
}
struct Placed {
    owner: String,
    home: Option<Home>,
    opening: u64,
    rests: Option<u64>,
    stands: Stands,
}
enum Stands {
    Busy { gone: bool },
    Open(Arc<On>, Option<Loan>),
    Leaving,
}
struct Place<'a> {
    asks: &'a Asks,
    home: Option<Home>,
    id: String,
    opening: u64,
}
enum On {
    Asked(Running),
    Claude(Claude),
    Codex(Arc<Host>),
    Gemini(Box<Gemini>),
}
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct HostKey {
    owner: String,
    agent: Option<(String, Mode)>,
    home: Option<Home>,
}
impl On {
    fn end(&self, id: &str) {
        match self {
            Self::Asked(running) => running.stop(),
            Self::Claude(claude) => claude.stop(),
            Self::Codex(host) => host.close(id),
            Self::Gemini(gemini) => gemini.stop(),
        }
    }
}
impl All {
    fn taken(&mut self, mine: impl Fn(&str, &Placed) -> bool) -> Vec<(String, Placed)> {
        let taken = self.places.extract_if(|id, one| {
            let mine = mine(id, one);
            if let Stands::Busy { gone } = &mut one.stands {
                *gone |= mine;
            }
            mine && matches!(one.stands, Stands::Open(..))
        });
        taken.collect()
    }
}
impl Asks {
    fn place(
        &self,
        owner: &str,
        home: Option<Home>,
        id: Option<String>,
    ) -> Result<Place<'_>, String> {
        self.placed(owner, home, id, Stands::Busy { gone: false })
    }
    fn placed(
        &self,
        owner: &str,
        home: Option<Home>,
        id: Option<String>,
        stands: Stands,
    ) -> Result<Place<'_>, String> {
        let mut all = self.0.held();
        if all.closing {
            return Err(GONE.to_owned());
        }
        let leaves = |one: &Placed| matches!(one.stands, Stands::Leaving) && one.home == home;
        if all.places.values().any(leaves) {
            return Err("signed out".to_owned());
        }
        all.last += 1;
        let opening = all.last;
        let id = id.unwrap_or_else(|| format!("/{opening}"));
        if all.places.contains_key(&id) {
            return Err(format!("{id} is already open"));
        }
        let owner = owner.to_owned();
        all.places
            .insert(id.clone(), Placed { owner, home: home.clone(), opening, rests: None, stands });
        Ok(Place { asks: self, home, id, opening })
    }
    fn leave(&self, owner: &str, home: &Home) -> Result<Place<'_>, String> {
        let place = self.placed(owner, Some(home.clone()), None, Stands::Leaving)?;
        self.stop_where(|_, _, one| one == Some(home));
        let here = |one: &Placed| one.home.as_ref() == Some(home);
        let busy = |one: &Placed| here(one) && matches!(one.stands, Stands::Busy { .. });
        let all = self.1.wait_while(self.0.held(), |all| all.places.values().any(busy));
        drop(all.unwrap_or_else(PoisonError::into_inner));
        Ok(place)
    }
    fn on(&self, owner: &str, id: &str) -> Result<(Arc<On>, Place<'_>), String> {
        let (on, home) = match self.0.held().places.get(id) {
            Some(Placed { owner: one, home, stands: Stands::Open(on, _), .. }) if one == owner => {
                (Arc::clone(on), home.clone())
            }
            _ => return Err(format!("{id} is not open")),
        };
        Ok((on, self.place(owner, home, None)?))
    }
    fn ended(&self, id: &str, opening: u64) {
        let gone = self.0.held().taken(|one, placed| one == id && placed.opening == opening);
        drop(gone);
    }
    fn rest(&self, owner: &str, id: &str, on: bool) -> Result<(), String> {
        let mut all = self.0.held();
        all.last += 1;
        let now = all.last;
        let open = |one: &&mut Placed| one.owner == owner && matches!(one.stands, Stands::Open(..));
        let one = all.places.get_mut(id).filter(open).ok_or_else(|| format!("{id} is not open"))?;
        one.rests = on.then_some(now);
        let mut resting: Vec<u64> = all.places.values().filter_map(|one| one.rests).collect();
        resting.sort_unstable_by(|one, other| other.cmp(one));
        let over = resting.get(RESTING).copied();
        let open =
            all.taken(|_, one| over.is_some_and(|over| one.rests.is_some_and(|at| at <= over)));
        drop(all);
        end_each(open);
        Ok(())
    }
    fn close(&self, owner: &str, id: &str) {
        self.stop_where(|one, name, _| one == owner && name == Some(id));
    }
    fn stop_where(&self, mine: impl Fn(&str, Option<&str>, Option<&Home>) -> bool) {
        let (open, hosts): (_, Vec<_>) = {
            let mut all = self.0.held();
            let open = all.taken(|id, one| mine(&one.owner, Some(id), one.home.as_ref()));
            let hosts = all.hosts.extract_if(|key, _| mine(&key.owner, None, key.home.as_ref()));
            (open, hosts.collect())
        };
        end_each(open);
        for (_, host) in hosts {
            host.stop();
        }
    }
}
fn end_each(open: Vec<(String, Placed)>) {
    for (id, one) in open {
        if let Stands::Open(on, _loan) = one.stands {
            on.end(&id);
        }
    }
}
impl Place<'_> {
    fn made(&self) -> Result<(), String> {
        self.home.as_ref().map_or(Ok(()), Home::made)
    }
    fn command(
        &self,
        program: &Program,
        args: &[impl AsRef<std::ffi::OsStr>],
        folder: &Path,
    ) -> Command {
        command(program, args, folder, self.home.as_ref())
    }
    fn output(&self, app: &AppHandle, output: Channel<Value>) -> Output {
        let (app, id, opening) = (app.clone(), self.id.clone(), self.opening);
        Arc::new(move |message: Message| {
            if matches!(message, Message::End(_)) {
                let (app, id) = (app.clone(), id.clone());
                orden_base::lane::aside(move || {
                    if let Some(asks) = app.try_state::<Asks>() {
                        asks.ended(&id, opening);
                    }
                });
            }
            if let Ok(value) = serde_json::to_value(message) {
                let _ = output.send(value);
            }
        })
    }
    fn wanted<'a>(&self, all: &'a mut All) -> Option<&'a mut Stands> {
        let stands = all.places.get_mut(&self.id).map(|one| &mut one.stands);
        stands.filter(|one| matches!(one, Stands::Busy { gone: false }))
    }
    fn filled(self, on: On, loan: Option<Loan>) {
        let on = Arc::new(on);
        let mut all = self.asks.0.held();
        if let Some(stands) = self.wanted(&mut all) {
            *stands = Stands::Open(on, loan);
            return;
        }
        drop(all);
        on.end(&self.id);
    }
    fn host(
        &self,
        owner: &str,
        agent: Option<(String, Mode)>,
        program: &Program,
        folder: &Path,
    ) -> Result<Arc<Host>, String> {
        let key = HostKey { owner: owner.to_owned(), agent, home: self.home.clone() };
        let alive = |all: &All| all.hosts.get(&key).filter(|host| host.alive()).cloned();
        if let Some(host) = alive(&self.asks.0.held()) {
            return Ok(host);
        }
        let command = self.command(program, &args::codex_server(), folder);
        let orden = crate::mcp::program::program()?;
        let host = Host::start(command, IDLE, orden, folder.to_path_buf())
            .map_err(|error| format!("codex could not be started: {error}"))?;
        let mut all = self.asks.0.held();
        let kept = match (self.wanted(&mut all).is_some(), alive(&all)) {
            (true, None) => {
                let host = Arc::new(host);
                all.hosts.insert(key, Arc::clone(&host));
                return Ok(host);
            }
            (true, Some(other)) => Ok(other),
            (false, _) => Err(GONE.to_owned()),
        };
        drop(all);
        host.stop();
        kept
    }
}
impl Drop for Place<'_> {
    fn drop(&mut self) {
        let mut all = self.asks.0.held();
        let open = |one: &Placed| matches!(one.stands, Stands::Open(..));
        if all.places.get(&self.id).is_some_and(|one| one.opening == self.opening && !open(one)) {
            all.places.remove(&self.id);
        }
        drop(all);
        self.asks.1.notify_all();
    }
}
pub fn page_gone(app: &AppHandle, label: &str) {
    if let Some(asks) = app.try_state::<Asks>() {
        asks.stop_where(|owner, _, _| owner == label);
    }
}
pub fn end_all(app: &AppHandle) {
    if let Some(asks) = app.try_state::<Asks>() {
        asks.0.held().closing = true;
        asks.stop_where(|_, _, _| true);
    }
}
fn usable(id: &str) -> Result<(), String> {
    orden_base::words::is_id(id, 80).then_some(()).ok_or_else(|| "not a question's name".to_owned())
}
fn offered(tool: Tool) -> Result<(), String> {
    if tool == Tool::ClaudeCode && !claude_code_offered() {
        return Err("not in this build".to_owned());
    }
    Ok(())
}
fn command(
    program: &Program,
    args: &[impl AsRef<std::ffi::OsStr>],
    folder: &Path,
    home: Option<&Home>,
) -> Command {
    let mut command = orden_base::outside::command(&program.exe);
    command.args(args).current_dir(folder).env("PATH", &program.path);
    if let Some(home) = home {
        home.apply(&mut command);
    }
    command
}
fn workroom(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = orden_store::ai_accounts::root(app)?;
    orden_base::paths::made(&folder)?;
    Ok(folder)
}
fn caps_of(program: &Program, folder: &Path) -> args::Caps {
    static KNOWN: LazyLock<Mutex<HashMap<PathBuf, args::Caps>>> = LazyLock::new(Mutex::default);
    if let Some(caps) = KNOWN.held().get(&program.exe).cloned() {
        return caps;
    }
    let help = run::run_to_end(command(program, &args::HELP, folder, None), TELLING)
        .map(|said| format!("{}\n{}", said.out, said.ended.err))
        .unwrap_or_default();
    let caps = args::Caps::from_help(&help);
    KNOWN.held().insert(program.exe.clone(), caps.clone());
    caps
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    program: String,
    #[serde(flatten)]
    said: Said,
}
#[tauri::command]
pub async fn ai_cli_status(
    webview: Webview,
    tool: Tool,
    home: Option<String>,
) -> Result<Option<Status>, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Option<Status>, String> {
        offered(tool)?;
        let Some(program) = tool.find() else {
            return Ok(None);
        };
        let home = home::named(webview.app_handle(), tool, home.as_deref())?;
        let asks = webview.state::<Asks>();
        let place = asks.place(webview.label(), home, None)?;
        let folder = workroom(webview.app_handle())?;
        let mut said = standing(&program, tool, &folder, place.home.as_ref())?;
        if tool == Tool::Gemini && !said.ended.timed_out {
            said.out = gemini::standing(place.home.as_ref()).to_string();
        }
        Ok(Some(Status { program: program.exe.to_string_lossy().into_owned(), said }))
    })
    .await
}
fn standing(
    program: &Program,
    tool: Tool,
    folder: &Path,
    home: Option<&Home>,
) -> Result<Said, String> {
    if home.is_some_and(|home| !home.ready()) {
        return Ok(Said::signed_out());
    }
    run::run_to_end(command(program, args::status(tool), folder, home), TELLING)
        .map_err(|error| error.to_string())
}
#[tauri::command(async)]
pub fn ai_cli_home(
    webview: Webview,
    tool: Tool,
    home: Option<String>,
) -> Result<Option<PathBuf>, String> {
    offered(tool)?;
    let home = home::named(webview.app_handle(), tool, home.as_deref())?;
    let asks = webview.state::<Asks>();
    let place = asks.place(webview.label(), home, None)?;
    place.made()?;
    Ok(place.home.as_ref().map(|one| one.dir().to_path_buf()))
}
pub fn keep_enrolled(app: &AppHandle) {
    enroll::keep_enrolled(app);
}
#[tauri::command(async)]
pub fn ai_cli_enroll_read(webview: Webview) -> Result<enroll::Standing, String> {
    Ok(enroll::standing(webview.app_handle()))
}
#[tauri::command(async)]
pub fn ai_cli_enroll_write(webview: Webview, on: bool) -> Result<(), String> {
    enroll::turned(webview.app_handle(), on)
}
#[tauri::command]
pub async fn ai_cli_forget(webview: Webview, tool: Tool, home: String) -> Result<(), String> {
    orden_base::lane::off_the_runtime(move || -> Result<(), String> {
        offered(tool)?;
        let root = orden_store::ai_accounts::root(webview.app_handle())?;
        let home = home::under(&root, tool, &home)?;
        let asks = webview.state::<Asks>();
        let place = asks.leave(webview.label(), &home)?;
        if !home.dir().is_dir() {
            return Ok(());
        }
        if let Some(program) = tool.find().filter(|_| !args::logout(tool).is_empty()) {
            let folder = workroom(webview.app_handle())?;
            let _ = run::run_to_end(place.command(&program, args::logout(tool), &folder), TELLING);
        }
        home::removed(&home)
    })
    .await
}
fn not_started(tool: Tool, error: &std::io::Error) -> String {
    format!("{} could not be started: {error}", tool.command())
}
#[tauri::command]
pub async fn ai_cli_ask(
    webview: Webview,
    id: String,
    tool: Tool,
    model: Option<String>,
    home: Option<String>,
    prompt: String,
    output: Channel<Value>,
) -> Result<(), String> {
    orden_base::lane::off_the_runtime(move || -> Result<(), String> {
        usable(&id)?;
        offered(tool)?;
        if tool != Tool::ClaudeCode {
            return Err("asked through a session".to_owned());
        }
        let app = webview.app_handle();
        let home = home::named(app, tool, home.as_deref())?;
        let asks = webview.state::<Asks>();
        let place = asks.place(webview.label(), home, Some(id))?;
        let program = tool.find().ok_or_else(|| "missing".to_owned())?;
        place.made()?;
        let folder = workroom(app)?;
        let model = model.filter(|one| !one.trim().is_empty());
        let args = args::ask(model.as_deref(), &caps_of(&program, &folder))?;
        let output = place.output(app, output);
        let command = place.command(&program, &args, &folder);
        let started = run::start(command, prompt.into_bytes(), ASKING, move |heard| {
            output(match heard {
                Heard::Line(line) => Message::Line { line },
                Heard::End(ended) => Message::End(ended),
            });
        });
        place.filled(On::Asked(started.map_err(|error| not_started(tool, &error))?), None);
        Ok(())
    })
    .await
}
#[tauri::command(async)]
pub fn ai_cli_rest(webview: Webview, id: String, on: bool) -> Result<(), String> {
    webview.state::<Asks>().rest(webview.label(), &id, on)
}
#[tauri::command(async)]
pub fn ai_cli_stop(webview: Webview, id: String) {
    webview.state::<Asks>().close(webview.label(), &id);
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Opening {
    tool: Tool,
    agent: Builtin,
    mode: Option<Mode>,
    model: Option<String>,
    effort: Option<Effort>,
    fork_of: Option<String>,
    home: Option<String>,
    thread: Option<String>,
    #[serde(default)]
    without: Vec<String>,
    #[serde(default)]
    only: Option<Vec<String>>,
    #[serde(default)]
    space: Option<String>,
    #[serde(default)]
    whole: Option<setup::Whole>,
}
fn trusted_by(command: Command) -> Option<bool> {
    let said = run::run_to_end(command, TELLING).ok()?;
    serde_json::from_str::<Value>(&said.out).ok()?["trusted"].as_bool()
}
const CLAUDE_HAS_ITS_OWN: [&str; 6] =
    ["files", "process", "system", "http", "run_agent", "agent_result"];
struct Begin {
    start: setup::Start,
    there: setup::Place,
    walls: Value,
}
impl Place<'_> {
    fn walls(&self, app: &AppHandle, start: &setup::Start) -> Result<Option<Value>, String> {
        let spaces = orden_base::paths::spaces_dir(app)?;
        let store = setup::real_too([orden_agents::working::store(&spaces)]);
        let roots = orden_base::real::space_roots(&spaces).unwrap_or_default();
        let spaces = setup::real_too(roots.into_iter().chain([spaces]));
        let mut mine = spaces.clone();
        mine.extend(setup::real_too(self.home.iter().map(|one| one.dir().to_path_buf())));
        let own = setup::real_too(orden_base::paths::own_folders(app));
        let own = own.iter().flat_map(|one| setup::around(one, &mine));
        let open = setup::real_too(start.open.iter().cloned());
        let store = store.iter().flat_map(|one| setup::around(one, &open));
        Ok(start.walls(&spaces, &own.chain(store).collect()))
    }
    fn whole(
        &self,
        app: &AppHandle,
        program: &Program,
        room: &Path,
        mut whole: setup::Whole,
        folder: impl FnOnce(&setup::Whole) -> Option<PathBuf>,
    ) -> Result<Option<Begin>, String> {
        let user = app.path().home_dir().map_err(|error| error.to_string())?;
        let own = || std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from);
        let home = self.home.as_ref().map(|one| one.dir().to_path_buf()).or_else(own);
        let there = setup::Place::of(&user, home);
        if !whole.sets_up(&there) || !caps_of(program, room).whole() {
            return Ok(None);
        }
        let Some(folder) = folder(&whole).filter(|one| one.is_dir()) else { return Ok(None) };
        whole.folder = folder;
        let start = setup::Start::decided(whole, &there, |folder| {
            trusted_by(self.command(program, &setup::TRUST_ARGS, folder))
        })?;
        let Some(start) = start else { return Ok(None) };
        Ok(self.walls(app, &start)?.map(|walls| Begin { start, there, walls }))
    }
    fn claude(
        &self,
        app: &AppHandle,
        program: &Program,
        room: &Path,
        opening: &Opening,
        (begin, loan): (Option<&Begin>, Option<&Loan>),
    ) -> Result<(Command, Option<Serving>), String> {
        let caps = caps_of(program, room);
        let model = opening.model.as_deref().filter(|one| !one.trim().is_empty());
        let shape =
            Shape { mode: opening.mode, model, effort: opening.effort, without: &opening.without };
        let kept = args::left_of(&opening.without).into_iter().collect();
        let tools = loan.map(|loan| crate::mcp::chat::serving(app, loan, kept)).transpose()?;
        let (Some(begin), Some(mode), Some(loan)) = (begin, opening.mode, loan) else {
            let mut command = self.command(program, &args::claude_session(shape, &caps)?, room);
            command.envs(args::CLAUDE_SESSION_ENV);
            let hello = setup::hello();
            return Ok((command, tools.map(|tools| Serving { tools, hello, card: None })));
        };
        let Begin { start, there, walls } = begin;
        let settings = setup::Settings::written(room, self.opening, walls)?;
        let args = args::claude_whole(shape, mode, &caps, (start, there), settings.path())?;
        let mut command = self.command(program, &args, &start.folder);
        command.envs([args::CLAUDE_WHOLE_ENV]);
        let card = card::Card::new(app, loan.token(), start.keeps(), settings);
        let card: Option<Arc<dyn session::Questions>> = Some(Arc::new(card));
        Ok((command, tools.map(|tools| Serving { tools, hello: start.hello(), card })))
    }
}
pub(crate) fn kept_out_of(chat: &Chat) -> std::collections::BTreeSet<String> {
    args::kept_out(&chat.without, chat.only.as_deref()).into_iter().collect()
}
impl Opening {
    fn chat(&self, page: &str) -> Option<Chat> {
        self.mode.map(|mode| Chat {
            mode,
            without: self.without.clone(),
            only: self.only.clone(),
            space: self.space.clone(),
            thread: self.thread.clone(),
            page: Some(page.to_owned()),
        })
    }
    fn narrowed(mut self) -> Self {
        self.without = args::kept_out(&self.without, self.only.take().as_deref());
        self
    }
}
#[tauri::command]
pub async fn ai_cli_open(
    webview: Webview,
    id: String,
    opening: Opening,
    output: Channel<Value>,
) -> Result<(), String> {
    orden_base::lane::off_the_runtime(move || -> Result<(), String> {
        let chat = opening.chat(webview.label());
        let mut opening = opening.narrowed();
        let tool = opening.tool;
        usable(&id)?;
        offered(tool)?;
        opening.thread.as_deref().map_or(Ok(()), usable)?;
        let app = webview.app_handle();
        let home = home::named(app, tool, opening.home.as_deref())?;
        let asks = webview.state::<Asks>();
        let place = asks.place(webview.label(), home, Some(id.clone()))?;
        let program = tool.find().ok_or_else(|| "missing".to_owned())?;
        let folder = workroom(app)?;
        place.made()?;
        let plain = tool == Tool::ClaudeCode && opening.without.is_empty();
        let whole = opening.whole.take().filter(|_| plain && opening.mode.is_some());
        let ready = |whole: &setup::Whole| {
            let at = orden_agents::working::on_disk(app, &whole.root).ok()?;
            orden_base::paths::same_path(&at, &whole.folder).then_some(at)
        };
        let whole = whole.map(|one| place.whole(app, &program, &folder, one, ready));
        let whole = whole.transpose()?.flatten();
        if whole.is_some() {
            opening.without = CLAUDE_HAS_ITS_OWN.map(str::to_owned).to_vec();
        }
        let model = opening.model.as_deref().filter(|one| !one.trim().is_empty());
        let model = args::checked_model(model)?;
        let chat = chat.map(|chat| match whole {
            Some(_) => Chat { without: opening.without.clone(), ..chat },
            None => chat,
        });
        let lent = chat.map(|chat| crate::ai_agent::lend(app, &opening.agent, chat)).transpose()?;
        let token = lent.as_ref().map(Loan::token);
        let output = place.output(app, output);
        let on = match tool {
            Tool::ClaudeCode => {
                let started = (whole.as_ref(), lent.as_ref());
                let (command, serving) = place.claude(app, &program, &folder, &opening, started)?;
                let claude = Claude::start(command, IDLE, serving, move |message| output(message));
                On::Claude(claude.map_err(|error| not_started(tool, &error))?)
            }
            Tool::Codex => {
                let agent = opening.mode.map(|mode| (opening.agent.id.clone(), mode));
                let host = place.host(webview.label(), agent, &program, &folder)?;
                let from = codex_app::From {
                    fork_of: opening.fork_of.as_deref(),
                    token,
                    without: &opening.without,
                };
                host.open(&id, output, opening.mode, model, opening.effort, from)?;
                On::Codex(host)
            }
            Tool::Gemini => {
                if opening.effort.is_some() {
                    return Err("Gemini CLI has no effort to set".to_owned());
                }
                let orden = opening.mode.map(|_| crate::mcp::program::program()).transpose()?;
                let caps = caps_of(&program, &folder);
                let (room, home) = (folder.clone(), place.home.clone());
                let launch = gemini::Launch {
                    base: Box::new(move |args: &[String]| {
                        command(&program, args, &room, home.as_ref())
                    }),
                    folder,
                    caps,
                    token: token.map(str::to_owned),
                    mode: opening.mode,
                    without: opening.without.clone(),
                };
                let gemini = Gemini::start(launch, &id, model, IDLE, orden.as_deref(), output)?;
                On::Gemini(Box::new(gemini))
            }
        };
        place.filled(on, lent);
        Ok(())
    })
    .await
}
#[tauri::command(async)]
pub fn ai_cli_say(webview: Webview, id: String, say: Value) -> Result<(), String> {
    let say = serde_json::from_value::<Say>(say).map_err(|error| error.to_string())?.checked()?;
    let asks = webview.state::<Asks>();
    let (on, _place) = asks.on(webview.label(), &id)?;
    match &*on {
        On::Asked(_) => Err(format!("{id} takes one question")),
        On::Claude(claude) => claude.say(&say),
        On::Codex(host) => host.say(&id, say),
        On::Gemini(gemini) => gemini.say(say),
    }
}
#[derive(Clone, Copy)]
enum Asking {
    Models,
    Usage,
}
fn asked_once(command: Command, subtype: &str) -> Result<Value, String> {
    let (sent, over) = mpsc::channel();
    let claude = Claude::start(command, TELLING, None, move |message| {
        if let Message::End(_) = message {
            let _ = sent.send(());
        }
    })
    .map_err(|error| error.to_string())?;
    let said = claude.ask(serde_json::json!({ "subtype": subtype }), TELLING);
    claude.close_input();
    let _ = over.recv();
    said
}
#[tauri::command]
pub async fn ai_cli_commands(
    webview: Webview,
    home: Option<String>,
    whole: setup::Whole,
) -> Result<Vec<setup::Own>, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Vec<setup::Own>, String> {
        let tool = Tool::ClaudeCode;
        let program = tool.find().ok_or_else(|| "missing".to_owned())?;
        let app = webview.app_handle();
        let home = home::named(app, tool, home.as_deref())?;
        let asks = webview.state::<Asks>();
        let place = asks.place(webview.label(), home, None)?;
        let room = workroom(app)?;
        let folder = |whole: &setup::Whole| {
            Some(if whole.folder.is_dir() { whole.folder.clone() } else { room.clone() })
        };
        let begin = match place.whole(app, &program, &room, whole.clone(), folder) {
            Err(why) if why == setup::TRUST => {
                place.whole(app, &program, &room, whole.refused(), folder)
            }
            begin => begin,
        };
        let Some(Begin { start, .. }) = begin? else { return Ok(Vec::new()) };
        let quiet = serde_json::json!({ "disableAllHooks": true });
        let quiet = setup::Settings::written(&room, place.opening, &quiet)?;
        let args = args::claude_commands(&caps_of(&program, &room), &start, quiet.path());
        let command = place.command(&program, &args, &start.folder);
        asked_once(command, "initialize").map(|said| setup::own_commands(&said))
    })
    .await
}
#[tauri::command]
pub async fn ai_cli_models(
    webview: Webview,
    tool: Tool,
    home: Option<String>,
) -> Result<Value, String> {
    ask_program(webview, tool, home, Asking::Models).await
}
#[tauri::command]
pub async fn ai_cli_usage(
    webview: Webview,
    tool: Tool,
    home: Option<String>,
) -> Result<Value, String> {
    ask_program(webview, tool, home, Asking::Usage).await
}
async fn ask_program(
    webview: Webview,
    tool: Tool,
    home: Option<String>,
    asking: Asking,
) -> Result<Value, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Value, String> {
        offered(tool)?;
        if tool == Tool::Gemini {
            return match asking {
                Asking::Models => Err("Gemini CLI names its models by alias".to_owned()),
                Asking::Usage => Ok(Value::Null),
            };
        }
        let program = tool.find().ok_or_else(|| "missing".to_owned())?;
        let app = webview.app_handle();
        let home = home::named(app, tool, home.as_deref())?;
        let asks = webview.state::<Asks>();
        let place = asks.place(webview.label(), home, None)?;
        if place.home.as_ref().is_some_and(|home| !home.ready()) {
            return Ok(Value::Null);
        }
        let folder = workroom(app)?;
        match tool {
            Tool::ClaudeCode => {
                let caps = caps_of(&program, &folder);
                let command = place.command(&program, &args::claude_listing(&caps), &folder);
                let subtype = match asking {
                    Asking::Models => "list_models",
                    Asking::Usage => "get_usage",
                };
                asked_once(command, subtype)
            }
            Tool::Codex => {
                let host = place.host(webview.label(), None, &program, &folder)?;
                match asking {
                    Asking::Models => host.models(TELLING),
                    Asking::Usage => host.limits(TELLING),
                }
            }
            Tool::Gemini => Ok(Value::Null),
        }
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::run::{run_to_end, start, Ended, Heard};
    use super::*;
    use crate::mcp::server::{Reach, Session};
    use serde_json::json;
    use std::sync::mpsc::Receiver;
    use std::time::Instant;

    fn fake_script() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .ancestors()
            .map(|folder| folder.join("scripts").join("fake-ai-cli.mjs"))
            .find(|script| script.is_file())
            .expect("scripts/fake-ai-cli.mjs above the crate")
    }
    #[test]
    fn a_start_from_a_page_since_reloaded_or_an_app_quitting_is_refused() {
        let asks = Asks::default();
        let place = |id: &str| asks.place("orden-1", None, Some(id.to_owned()));
        let open = |id: &str| asks.0.held().places.contains_key(id);
        let quiet = || {
            let started = start(Command::new("node"), Vec::new(), TELLING, |_| {}).expect("node");
            On::Asked(started)
        };
        let early = place("early").expect("a place");
        assert!(place("early").is_err(), "one name is one question");
        asks.stop_where(|owner, _, _| owner == "orden-2");
        assert!(open("early"));
        asks.stop_where(|owner, _, _| owner == "orden-1");
        early.filled(quiet(), None);
        assert!(!open("early"), "what starts after its page is gone is ended");
        let late = place("late").expect("a place for the page loaded since");
        late.filled(quiet(), None);
        assert!(asks.on("orden-1", "late").is_ok() && asks.on("orden-2", "late").is_err());
        drop(place("failed").expect("a place"));
        assert!(open("late") && !open("failed"), "a start that failed leaves nothing");
        asks.0.held().closing = true;
        assert!(place("quitting").is_err());
    }
    #[test]
    fn the_chats_that_rested_last_stay_open_and_one_that_answers_always_does() {
        let asks = Asks::default();
        let ids = ["answers", "a", "b", "c", "d", "e"];
        for (at, id) in ids.iter().enumerate() {
            let owner = if at % 2 == 0 { "orden-1" } else { "orden-2" };
            let started = start(Command::new("node"), Vec::new(), TELLING, |_| {}).expect("node");
            let place = asks.place(owner, None, Some((*id).to_owned())).expect("a place");
            place.filled(On::Asked(started), None);
        }
        let open = || ids.map(|id| asks.0.held().places.contains_key(id));
        for (id, owner) in [("a", "orden-2"), ("b", "orden-1"), ("c", "orden-2"), ("d", "orden-1")]
        {
            asks.rest(owner, id, true).expect("open");
        }
        asks.rest("orden-2", "a", false).expect("asked again");
        asks.rest("orden-2", "a", true).expect("answered");
        assert_eq!(open(), [true; 6]);
        asks.rest("orden-2", "e", true).expect("open");
        assert_eq!(open(), [true, true, false, true, true, true]);
        assert!(asks.rest("orden-1", "b", false).is_err(), "the page opens it again");
        assert!(asks.rest("orden-1", "a", false).is_err(), "another window has it");
        asks.rest("orden-2", "a", false).expect("asked");
        for (id, owner) in [("answers", "orden-1"), ("c", "orden-2"), ("d", "orden-1")] {
            asks.rest(owner, id, true).expect("open");
        }
        assert_eq!(open(), [true, true, false, true, true, true], "four rest and one answers");
        asks.stop_where(|_, _, _| true);
    }
    fn fake(tool: Tool, mode: &str, args: &[impl AsRef<std::ffi::OsStr>]) -> Command {
        let mut command = Command::new("node");
        command
            .arg(fake_script())
            .arg(tool.command())
            .args(args)
            .env("FAKE_AI_CLI_MODE", mode)
            .env_remove(args::TOKEN_VAR);
        command
    }
    fn heard_all(command: Command, input: &str, timeout: Duration) -> (Vec<String>, Ended) {
        let (sent, heard) = mpsc::channel();
        start(command, input.as_bytes().to_vec(), timeout, move |one| {
            let _ = sent.send(one);
        })
        .expect("started");
        let mut lines = Vec::new();
        for one in heard {
            match one {
                Heard::Line(line) => lines.push(line),
                Heard::End(ended) => return (lines, ended),
            }
        }
        panic!("no end was heard");
    }
    #[test]
    fn a_second_account_signs_in_and_out_in_a_home_of_its_own() {
        let dir = tempfile::tempdir().expect("a folder");
        let home = home::under(dir.path(), Tool::ClaudeCode, "claude-code-2").expect("a home");
        let program = fake_program(dir.path(), Tool::ClaudeCode);
        let before = standing(&program, Tool::ClaudeCode, dir.path(), Some(&home));
        assert_eq!(before.expect("status").ended.code, Some(1));
        assert!(!home.dir().exists(), "a look makes nothing");
        home.made().expect("made");
        let mut asked = fake(Tool::ClaudeCode, "answer", args::status(Tool::ClaudeCode));
        asked.env("ANTHROPIC_API_KEY", "from-the-shell");
        home.apply(&mut asked);
        let said = run_to_end(asked, TELLING).expect("status");
        assert!(said.out.contains("reader+claude-code-2@example.com"), "{}", said.out);
        assert!(said.out.contains("\"claude.ai\""), "{}", said.out);
        let mut out = fake(Tool::ClaudeCode, "answer", args::logout(Tool::ClaudeCode));
        home.apply(&mut out);
        run_to_end(out, TELLING).expect("logout");
        assert!(home.dir().join("signed-out").exists());
        home::removed(&home).expect("removed");
        assert!(!home.dir().exists());
    }
    fn fake_program(dir: &Path, tool: Tool) -> Program {
        let name = tool.command();
        let fake = fake_script();
        let fake = fake.display();
        #[cfg(windows)]
        let exe = dir.join(format!("{name}.cmd"));
        #[cfg(windows)]
        orden_base::paths::put(&exe, format!("@node \"{fake}\" {name} %*\n")).expect("the shim");
        #[cfg(not(windows))]
        let exe = dir.join(name);
        #[cfg(not(windows))]
        let text = format!("#!/bin/sh\nexec node '{fake}' {name} \"$@\"\n");
        #[cfg(not(windows))]
        orden_base::program::script(&exe, &text);
        Program { exe, path: std::env::var_os("PATH").unwrap_or_default() }
    }
    #[test]
    fn orden_connects_itself_to_an_agent_once_and_lets_go_only_of_its_own() {
        let dir = tempfile::tempdir().expect("a folder");
        let home = dir.path().join("home");
        for one in [".claude", ".codex"] {
            std::fs::create_dir_all(home.join(one)).expect("a home");
        }
        let orden = dir.path().join("orden.exe");
        for (tool, kept) in [
            (Tool::ClaudeCode, home.join(".claude").join("fake-mcp.json")),
            (Tool::Codex, home.join(".codex").join("fake-mcp.json")),
        ] {
            let program = fake_program(dir.path(), tool);
            let servers = || -> Value {
                std::fs::read_to_string(&kept)
                    .ok()
                    .and_then(|text| serde_json::from_str(&text).ok())
                    .unwrap_or_else(|| json!({}))
            };
            let ours = || json!([orden.to_string_lossy(), "mcp"]);
            let elsewhere = || json!(["C:/elsewhere/orden.exe", "mcp"]);
            let start =
                |with: Value| orden_base::paths::put(&kept, with.to_string()).expect("kept");
            let (folder, orden) = (dir.path().to_path_buf(), orden.clone());
            let entry = enroll::Entry { program, tool, folder, orden, home: Some(home.clone()) };
            let (on, off) = (|| entry.enroll(), || entry.unenroll());
            let holds = |want: Value| assert_eq!(servers(), want, "{tool:?}");
            orden_base::kept::delete_own_file(&kept).ok();
            on();
            on();
            holds(json!({ "orden": ours() }));
            off();
            holds(json!({}));
            let theirs = json!({ "orden": elsewhere() });
            start(theirs.clone());
            on();
            off();
            holds(theirs);
            let aside = json!({ "other": ours() });
            start(aside.clone());
            entry.carry_over();
            holds(aside);
            on();
            holds(json!({ "other": ours(), "orden": ours() }));
            off();
            holds(json!({ "other": ours() }));
            orden_base::kept::delete_own_file(&kept).ok();
        }
    }
    fn full_caps() -> args::Caps {
        let said =
            run_to_end(fake(Tool::ClaudeCode, "answer", &["--help"]), TELLING).expect("help");
        args::Caps::from_help(&said.out)
    }
    #[test]
    fn claude_code_answers_line_by_line_with_the_question_on_stdin() {
        let args = args::ask(None, &full_caps()).expect("args");
        let (lines, ended) = heard_all(
            fake(Tool::ClaudeCode, "answer", &args),
            "the rules\n\nwhat is a heron",
            TELLING,
        );
        assert_eq!(ended.code, Some(0), "{}", ended.err);
        assert!(!ended.stopped && !ended.timed_out);
        assert!(lines[0].contains("\"subtype\":\"init\""));
        assert!(lines.iter().any(|line| line.contains("content_block_delta")));
        assert!(lines.last().is_some_and(|line| line.contains("what is a heron")));
    }
    #[test]
    fn a_question_without_the_policy_flags_is_refused_by_the_stand_in() {
        let (_, ended) = heard_all(fake(Tool::ClaudeCode, "answer", &["-p"]), "hi", TELLING);
        assert_eq!(ended.code, Some(2));
        assert!(ended.err.contains("asked with tools"));
    }
    fn pids_in(file: &Path) -> Vec<u32> {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(20) {
            if let Ok(text) = std::fs::read_to_string(file) {
                let pids: Vec<u32> =
                    text.split_whitespace().filter_map(|one| one.parse().ok()).collect();
                if pids.len() == 2 {
                    return pids;
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("the stand-in never said who it started");
    }
    fn gone_soon(pid: u32) -> bool {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(10) {
            if !orden_base::stat::running(pid) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        false
    }
    #[test]
    fn a_stop_ends_the_program_and_everything_it_started() {
        let dir = tempfile::tempdir().expect("a folder");
        let pids = dir.path().join("pids");
        let args = args::ask(None, &args::Caps::default()).expect("args");
        let mut command = fake(Tool::ClaudeCode, "hang", &args);
        command.env("FAKE_AI_CLI_PIDS", &pids);
        let (sent, heard) = mpsc::channel();
        let running = start(command, b"hold on".to_vec(), TELLING, move |one| {
            let _ = sent.send(one);
        })
        .expect("started");
        let family = pids_in(&pids);
        assert!(family.iter().all(|&pid| orden_base::stat::running(pid)));
        running.stop();
        let ended = heard
            .iter()
            .find_map(|one| match one {
                Heard::End(ended) => Some(ended),
                Heard::Line(_) => None,
            })
            .expect("an end");
        assert!(ended.stopped);
        for pid in family {
            assert!(gone_soon(pid), "{pid} outlived the stop");
        }
    }
    #[test]
    fn a_run_past_its_time_is_ended_with_its_family() {
        let dir = tempfile::tempdir().expect("a folder");
        let pids = dir.path().join("pids");
        let args = args::ask(None, &args::Caps::default()).expect("args");
        let mut command = fake(Tool::ClaudeCode, "hang", &args);
        command.env("FAKE_AI_CLI_PIDS", &pids);
        let (_, ended) = heard_all(command, "hold on", Duration::from_secs(3));
        assert!(ended.timed_out);
        assert!(!ended.stopped);
        for pid in pids_in(&pids) {
            assert!(gone_soon(pid), "{pid} outlived the timeout");
        }
    }
    #[test]
    fn the_status_question_is_answered_whole() {
        let claude =
            run_to_end(fake(Tool::ClaudeCode, "answer", args::status(Tool::ClaudeCode)), TELLING)
                .expect("status");
        assert_eq!(claude.ended.code, Some(0));
        assert!(claude.out.contains("\"loggedIn\": true"));
        let codex = run_to_end(fake(Tool::Codex, "signed-out", args::status(Tool::Codex)), TELLING)
            .expect("status");
        assert_eq!(codex.ended.code, Some(1));
        assert!(codex.ended.err.contains("Not logged in"));
    }
    fn until(
        heard: &Receiver<Message>,
        patience: Duration,
        mut matches: impl FnMut(&Message) -> bool,
    ) -> Vec<Message> {
        let started = Instant::now();
        let mut seen = Vec::new();
        while let Some(left) = patience.checked_sub(started.elapsed()) {
            let Ok(message) = heard.recv_timeout(left) else {
                break;
            };
            let done = matches(&message);
            seen.push(message);
            if done {
                return seen;
            }
        }
        panic!("not heard in time; heard {seen:#?}");
    }
    fn line_has(message: &Message, words: &str) -> bool {
        matches!(message, Message::Line { line } if line.contains(words))
    }
    fn reply_to(message: &Message, to: &str) -> bool {
        matches!(message, Message::Reply { to: said, .. } if said == to)
    }
    fn result_of<'a>(messages: &'a [Message], to: &str) -> &'a Value {
        messages
            .iter()
            .find_map(|one| match one {
                Message::Reply { to: said, result, .. } if said == to => Some(result),
                _ => None,
            })
            .unwrap_or_else(|| panic!("no reply to {to} in {messages:#?}"))
    }
    fn turn(text: &str) -> Say {
        Say::Turn { text: text.to_owned(), images: Vec::new() }
    }
    #[derive(Default)]
    struct Notes {
        kept_out: std::collections::BTreeSet<String>,
        listed: Mutex<Vec<&'static str>>,
    }
    impl Reach for Notes {
        fn tools(&self) -> Vec<Value> {
            self.listed.held().iter().map(|name| json!({ "name": name })).collect()
        }
        fn kept_out(&self) -> &std::collections::BTreeSet<String> {
            &self.kept_out
        }
        fn call(&self, name: &str, args: &Value, step: Option<&str>) -> Value {
            json!({ "content": [{ "type": "text", "text": format!("{name} {args} {step:?}") }] })
        }
    }
    fn claude_session(
        mode: &str,
        shape: Shape,
        notes: Option<Arc<Notes>>,
    ) -> (Claude, Receiver<Message>) {
        let args = args::claude_session(shape, &full_caps()).expect("args");
        let mut command = fake(Tool::ClaudeCode, mode, &args);
        command.envs(args::CLAUDE_SESSION_ENV);
        let (sent, heard) = mpsc::channel();
        let serving = notes.map(|notes| Serving {
            tools: Arc::new(Session::new(notes)),
            hello: setup::hello(),
            card: None,
        });
        let claude = Claude::start(command, IDLE, serving, move |message| {
            let _ = sent.send(message);
        })
        .expect("started");
        (claude, heard)
    }
    #[test]
    fn a_claude_code_session_answers_turn_after_turn_and_is_told_what_to_use() {
        let shape = Shape {
            mode: Some(Mode::Approve),
            model: Some("opus"),
            effort: Some(Effort::High),
            without: &["edit_note".to_owned()],
        };
        let notes = Arc::new(Notes::default());
        *notes.listed.held() = vec!["read_note"];
        let (claude, heard) = claude_session("answer", shape, Some(Arc::clone(&notes)));
        claude.say(&turn("what is a heron")).expect("said");
        let first = until(&heard, TELLING, |one| line_has(one, "\"type\":\"result\""));
        let init = first.iter().find(|one| line_has(one, "\"subtype\":\"init\"")).expect("init");
        for told in [
            "\"mcp_servers\":[{\"name\":\"orden\",\"status\":\"connected\"}]",
            "\"tools\":[\"read_note\"]",
            "\"token\":false",
            "\"allowed\":[\"mcp__orden\"]",
            "\"model\":\"opus\"",
            "\"effort\":\"high\"",
        ] {
            assert!(line_has(init, told), "{told} not in {init:?}");
        }
        assert!(first.iter().any(|one| line_has(one, "You asked: what is a heron")));
        claude.say(&Say::Model { model: "sonnet".into() }).expect("said");
        until(&heard, TELLING, |one| reply_to(one, "model"));
        claude.say(&Say::Effort { effort: Some(Effort::Max) }).expect("said");
        notes.listed.held().push("read_terminal");
        claude.say(&turn("/clear and then a second one")).expect("said");
        let second = until(&heard, TELLING, |one| line_has(one, "\"type\":\"result\""));
        let listed = "\"tools\":[\"read_note\",\"read_terminal\"]";
        assert!(second.iter().any(|one| line_has(one, listed)), "{second:#?}");
        assert!(second.iter().any(|one| line_has(one, "\"effort\":\"max\"")));
        assert!(second.iter().any(|one| line_has(one, "You asked: /clear and then a second one")));
        assert!(second.iter().any(|one| line_has(one, "\"model\":\"sonnet\"")));
        claude.say(&turn("use a tool")).expect("said");
        let called = until(&heard, TELLING, |one| line_has(one, "\"type\":\"tool_result\""));
        let said = r#"read_note {\"path\":\"Herons.md\"} Some(\"toolu_1\")"#;
        assert!(called.iter().any(|one| line_has(one, said)), "{called:#?}");
        claude.stop();
        let end = until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert!(matches!(end.last(), Some(Message::End(ended)) if ended.stopped));
    }
    #[derive(Default)]
    struct Yes(Mutex<Vec<String>>);
    impl session::Questions for Yes {
        fn asked(&self, _: &str, request: &Value, answer: Box<dyn FnOnce(Value) + Send>) {
            self.0.held().push(request["tool_name"].to_string());
            answer(json!({ "behavior": "allow" }));
        }
        fn taken_back(&self, _: &str) {
            self.0.held().push("taken back".to_owned());
        }
        fn over(&self) {
            self.0.held().push("over".to_owned());
        }
    }
    #[test]
    fn a_chat_with_a_person_s_own_setup_waits_for_trust_and_puts_claude_s_questions_to_the_reader()
    {
        let dir = tempfile::tempdir().expect("a folder");
        let folder = dir.path().join("Notes");
        std::fs::create_dir(&folder).expect("a space");
        orden_base::paths::put(folder.join("CLAUDE.md"), "theirs").expect("a file");
        let there = setup::Place::of(dir.path(), None);
        let decided = |trust: Option<bool>| {
            let whole = json!({ "root": folder, "folder": folder, "named": true, "shared": false, "open": [], "kept": [], "trust": trust });
            let whole = serde_json::from_value(whole).expect("the page's words");
            setup::Start::decided(whole, &there, |folder| {
                let mut command = fake(Tool::ClaudeCode, "answer", &setup::TRUST_ARGS);
                command.current_dir(folder);
                trusted_by(command)
            })
        };
        assert_eq!(decided(None), Err(setup::TRUST.to_owned()));
        assert_eq!(decided(Some(false)), Ok(None));
        let start = decided(Some(true)).expect("trusted").expect("whole");
        let shape = Shape { mode: Some(Mode::Approve), ..Shape::default() };
        let none = std::collections::BTreeSet::new();
        let walls = start.walls(&none, &none).expect("walls");
        let settings = setup::Settings::written(dir.path(), 1, &walls).expect("settings");
        let from = (&start, &there);
        let args = args::claude_whole(shape, Mode::Approve, &full_caps(), from, settings.path())
            .expect("args");
        let mut command = fake(Tool::ClaudeCode, "answer", &args);
        command.current_dir(&folder).envs([args::CLAUDE_WHOLE_ENV]);
        let reader = Arc::new(Yes::default());
        let serving = Serving {
            tools: Arc::new(Session::new(Arc::new(Notes::default()))),
            hello: start.hello(),
            card: Some(Arc::clone(&reader) as Arc<dyn session::Questions>),
        };
        let (sent, heard) = mpsc::channel();
        let claude = Claude::start(command, IDLE, Some(serving), move |message| {
            let _ = sent.send(message);
        })
        .expect("started");
        claude.say(&turn("run a command")).expect("said");
        let said = until(&heard, TELLING, |one| line_has(one, "\"type\":\"result\""));
        assert!(said.iter().any(|one| line_has(one, "\"behavior\":\"allow\"")), "{said:#?}");
        claude.stop();
        until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert_eq!(*reader.0.held(), ["\"Bash\"", "taken back", "over"]);
        assert_eq!(decided(None).map(|one| one.map(|one| one.says_trust)), Ok(Some(false)));
    }
    #[test]
    fn a_session_stopped_mid_turn_is_interrupted_and_keeps_its_words() {
        let (claude, heard) = claude_session("slow", Shape::default(), None);
        claude.say(&turn("a long answer please")).expect("said");
        until(&heard, TELLING, |one| line_has(one, "text_delta"));
        claude.say(&Say::Interrupt).expect("said");
        let rest = until(&heard, TELLING, |one| line_has(one, "\"type\":\"result\""));
        assert!(rest.iter().any(|one| line_has(one, "error_during_execution")));
        claude.close_input();
        let end = until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert!(matches!(end.last(), Some(Message::End(ended)) if ended.code == Some(0)));
    }
    #[test]
    fn a_session_nobody_talks_to_is_ended_with_its_family() {
        let dir = tempfile::tempdir().expect("a folder");
        let pids = dir.path().join("pids");
        let args = args::claude_session(Shape::default(), &full_caps()).expect("args");
        let mut command = fake(Tool::ClaudeCode, "hang", &args);
        command.env("FAKE_AI_CLI_PIDS", &pids);
        let (sent, heard) = mpsc::channel();
        let claude = Claude::start(command, Duration::from_secs(2), None, move |message| {
            let _ = sent.send(message);
        })
        .expect("started");
        claude.say(&turn("hold on")).expect("said");
        let family = pids_in(&pids);
        let end = until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert!(
            matches!(end.last(), Some(Message::End(ended)) if ended.timed_out && !ended.stopped)
        );
        for pid in family {
            assert!(gone_soon(pid), "{pid} outlived the idle end");
        }
    }
    fn codex_host(mode: &str, folder: &Path) -> Host {
        let command = fake(Tool::Codex, mode, &args::codex_server());
        Host::start(command, IDLE, PathBuf::from("orden.exe"), folder.to_path_buf())
            .expect("started")
    }
    fn route() -> (Output, Receiver<Message>) {
        let (sent, heard) = mpsc::channel();
        let sent = Mutex::new(sent);
        let output: Output = Arc::new(move |message| {
            let _ = sent.held().send(message);
        });
        (output, heard)
    }
    #[test]
    fn codex_threads_share_the_app_server_and_stream_their_turns() {
        let dir = tempfile::tempdir().expect("a folder");
        let host = codex_host("answer", dir.path());
        let (one, first) = route();
        let (two, second) = route();
        host.open(
            "one",
            one,
            Some(Mode::Approve),
            Some("gpt-fake"),
            Some(Effort::Xhigh),
            codex_app::From {
                fork_of: None,
                token: Some("abc123"),
                without: &["edit_note".to_owned()],
            },
        )
        .expect("opened");
        let other = codex_app::From { token: Some("def456"), ..codex_app::From::default() };
        host.open("two", two, Some(Mode::Full), None, None, other).expect("opened");
        host.say("one", turn("what is a heron")).expect("said");
        let heard = until(&first, TELLING, |one| line_has(one, "turn/completed"));
        let told = &result_of(&heard, "thread")["told"];
        assert_eq!(told["token"], "abc123");
        assert_eq!(told["disabled_tools"], serde_json::json!(["edit_note"]));
        let asked = &result_of(&heard, "turn")["told"];
        assert_eq!(asked["model"], "gpt-fake");
        assert_eq!(asked["effort"], "xhigh");
        assert!(heard.iter().any(|one| line_has(one, "item/agentMessage/delta")));
        assert!(heard.iter().any(|one| line_has(one, "thread/tokenUsage/updated")));
        assert!(heard.iter().any(|one| line_has(one, "You asked: what is a heron")));
        let others: Vec<Message> = second.try_iter().collect();
        assert!(others.iter().all(|one| !line_has(one, "agentMessage")));
        let models = host.models(TELLING).expect("models");
        assert!(models["data"][0]["supportedReasoningEfforts"].is_array());
        let limits = host.limits(TELLING).expect("limits");
        assert_eq!(limits["rateLimits"]["secondary"]["windowDurationMins"], 10080);
        host.close("one");
        let end = until(&first, TELLING, |one| matches!(one, Message::End(_)));
        assert!(matches!(end.last(), Some(Message::End(ended)) if ended.stopped));
        assert!(host.say("one", Say::Interrupt).is_err());
        assert!(host.alive());
        host.stop();
        until(&second, TELLING, |one| matches!(one, Message::End(_)));
    }
    #[test]
    fn codex_is_steered_and_stopped_mid_turn() {
        let dir = tempfile::tempdir().expect("a folder");
        let host = codex_host("slow", dir.path());
        let (output, heard) = route();
        host.open("t", output, None, None, None, codex_app::From::default()).expect("opened");
        host.say("t", turn("a long answer")).expect("said");
        until(&heard, TELLING, |one| line_has(one, "item/agentMessage/delta"));
        host.say("t", Say::Steer { text: "shorter".into() }).expect("steered");
        until(&heard, TELLING, |one| reply_to(one, "steer"));
        host.say("t", Say::Interrupt).expect("stopped");
        let rest = until(&heard, TELLING, |one| line_has(one, "turn/completed"));
        assert!(rest.iter().any(|one| line_has(one, "\"interrupted\"")));
        host.stop();
    }
    #[test]
    fn codex_s_requests_for_approval_are_declined() {
        let dir = tempfile::tempdir().expect("a folder");
        let host = codex_host("approval", dir.path());
        let (output, heard) = route();
        host.open("t", output, None, None, None, codex_app::From::default()).expect("opened");
        host.say("t", turn("run something")).expect("said");
        let heard = until(&heard, TELLING, |one| line_has(one, "turn/completed"));
        assert!(heard.iter().any(|one| line_has(one, "requestApproval")));
        assert!(heard.iter().any(|one| line_has(one, "answered decline")));
        host.stop();
    }
    #[test]
    fn a_thread_with_tools_and_no_token_of_its_own_is_refused_by_the_stand_in() {
        let dir = tempfile::tempdir().expect("a folder");
        let host = codex_host("answer", dir.path());
        let (output, heard) = route();
        host.open("t", output, Some(Mode::Full), None, None, codex_app::From::default())
            .expect("opened");
        let end = until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert!(matches!(end.last(), Some(Message::End(ended)) if ended.err.contains("token")));
        host.stop();
    }
    struct Lending {
        host: Arc<Host>,
        asks: Asks,
        _dir: tempfile::TempDir,
    }
    impl Lending {
        fn new() -> Self {
            let dir = tempfile::tempdir().expect("a folder");
            let host = Arc::new(codex_host("answer", dir.path()));
            Lending { host, asks: Asks::default(), _dir: dir }
        }
        fn open(&self, id: &str, chat: Chat) -> String {
            let lent = crate::ai_agent::lent_as("orden-sessions".into(), chat).expect("lent");
            let token = lent.token().to_owned();
            let home = home::under(Path::new("ai"), Tool::Codex, id).ok();
            let place = self.asks.place("main", home, Some(id.into())).expect("a place");
            place.filled(On::Codex(Arc::clone(&self.host)), Some(lent));
            token
        }
    }
    impl Drop for Lending {
        fn drop(&mut self) {
            self.host.stop();
        }
    }
    fn in_thread(thread: &str) -> Chat {
        Chat { thread: Some(thread.into()), ..Chat::of(crate::ai_agent::Mode::Auto) }
    }
    fn lent(token: &str) -> bool {
        crate::ai_agent::found(token).is_some()
    }
    #[test]
    fn a_closed_session_s_token_is_refused_and_a_new_mode_or_space_gets_its_own() {
        let lending = Lending::new();
        let closing = lending.open("s-close", in_thread("close-a"));
        let other = lending.open("s-other", in_thread("close-b"));
        lending.asks.close("other-window", "s-close");
        assert!(lent(&closing));
        lending.asks.close("main", "s-close");
        assert!(!lent(&closing) && lent(&other));
        let full = Chat { mode: crate::ai_agent::Mode::Full, ..in_thread("close-a") };
        let moded = lending.open("s-mode", full);
        let spaced = Chat { space: Some("Work".into()), ..in_thread("close-a") };
        let spaced = lending.open("s-space", spaced);
        assert!(moded != closing && spaced != closing && moded != spaced);
        assert!(lent(&moded) && lent(&spaced));
    }
    #[test]
    fn a_chat_s_token_is_refused_once_its_session_ends_of_itself() {
        let lending = Lending::new();
        let ending = lending.open("s-end", in_thread("end-a"));
        let other = lending.open("s-other", in_thread("end-b"));
        let opening = lending.asks.0.held().places.get("s-end").map(|one| one.opening);
        let opening = opening.expect("open");
        lending.asks.ended("s-end", opening + 1);
        assert!(lent(&ending));
        lending.asks.ended("s-end", opening);
        assert!(!lent(&ending) && lent(&other));
    }
    #[test]
    fn a_forgotten_home_ends_its_own_sessions_alone_and_a_page_gone_all_of_its_own() {
        let lending = Lending::new();
        let forgotten = lending.open("s-forgotten", in_thread("home-a"));
        let other = lending.open("s-other", in_thread("home-b"));
        let home = home::under(Path::new("ai"), Tool::Codex, "s-forgotten").expect("a home");
        drop(lending.asks.leave("main", &home).expect("it leaves"));
        assert!(!lent(&forgotten) && lent(&other));
        lending.asks.stop_where(|owner, _, _| owner == "main");
        assert!(!lent(&other));
    }
    #[test]
    fn a_home_leaves_only_when_no_start_is_under_way_in_it_and_none_begins_meanwhile() {
        let asks = Arc::new(Asks::default());
        let home = home::under(Path::new("ai"), Tool::Codex, "leaving").expect("a home");
        let starting = asks.place("main", Some(home.clone()), None).expect("a place");
        let (left, heard) = mpsc::channel();
        let (go, gate) = mpsc::channel::<()>();
        let leaving = orden_base::lane::beside({
            let (asks, home) = (Arc::clone(&asks), home.clone());
            move || {
                let _place = asks.leave("main", &home).expect("it leaves");
                left.send(()).expect("the test");
                gate.recv().expect("the test");
            }
        });
        while starting.wanted(&mut asks.0.held()).is_some() {
            std::thread::yield_now();
        }
        assert!(heard.try_recv().is_err(), "it left while a start was under way");
        assert!(asks.place("main", Some(home.clone()), None).is_err());
        drop(starting);
        heard.recv_timeout(TELLING).expect("it leaves once the start is over");
        asks.stop_where(|_, _, _| true);
        assert!(asks.place("main", Some(home.clone()), None).is_err(), "it still leaves");
        assert!(asks.leave("other", &home).is_err(), "it leaves once");
        assert!(asks.place("main", None, None).is_ok(), "nobody else waits for it");
        go.send(()).expect("the home is gone");
        leaving.join();
        assert!(asks.place("main", Some(home), None).is_ok());
    }
    #[test]
    fn nothing_on_the_command_line_comes_from_the_window_but_what_it_names() {
        let caps = args::Caps::from_help(
            "--input-format --effort --restricted --permission-mode --permission-prompts \
             --no-session-persistence --safe-mode",
        );
        let one = Shape {
            mode: Some(Mode::Full),
            model: Some("opus"),
            effort: Some(Effort::Low),
            without: &[],
        };
        let two = Shape { model: Some("sonnet[1m]"), effort: Some(Effort::Max), ..one };
        let first = args::claude_session(one, &caps).expect("one");
        let second = args::claude_session(two, &caps).expect("two");
        assert_eq!(first.len(), second.len());
        let differ: Vec<(&str, &str)> = first
            .iter()
            .zip(&second)
            .filter(|(a, b)| a != b)
            .map(|(a, b)| (a.as_str(), b.as_str()))
            .collect();
        assert_eq!(differ, [("opus", "sonnet[1m]"), ("low", "max")]);
        assert!(args::codex_server()
            .iter()
            .all(|arg| arg == "app-server" || arg == "-c" || arg.contains('=')));
    }
    #[cfg(windows)]
    #[test]
    fn every_argument_survives_an_npm_shim() {
        let dir = tempfile::tempdir().expect("a folder");
        let shim = |name: &str, tool: &str| {
            let shim = dir.path().join(name);
            orden_base::paths::put(
                &shim,
                format!("@node \"{}\" {tool} %*\r\n", fake_script().display()),
            )
            .expect("the shim");
            Program { exe: shim, path: std::env::var_os("PATH").unwrap_or_default() }
        };
        let program = shim("claude.cmd", "claude");
        let args = args::ask(Some("opus"), &args::Caps::default()).expect("args");
        let (lines, ended) =
            heard_all(command(&program, &args, dir.path(), None), "through cmd", TELLING);
        assert_eq!(ended.code, Some(0), "{}", ended.err);
        assert!(lines[0].contains("opus[1m]"));
        let program = shim("codex.cmd", "codex");
        let mut command = command(&program, &args::codex_server(), dir.path(), None);
        command.env("FAKE_AI_CLI_MODE", "answer");
        let host = Host::start(command, IDLE, PathBuf::from("orden.exe"), dir.path().to_path_buf())
            .expect("started");
        assert!(host.models(TELLING).is_ok());
        host.stop();
    }
    #[test]
    #[ignore = "asks the real Claude Code on this machine, which spends a little of a plan"]
    fn real_claude_says_ok() {
        let program = Tool::ClaudeCode.find().expect("Claude Code");
        let dir = tempfile::tempdir().expect("a folder");
        let status = run_to_end(
            command(&program, args::status(Tool::ClaudeCode), dir.path(), None),
            TELLING,
        )
        .expect("status");
        assert!(status.out.contains("\"loggedIn\": true"), "Claude Code is not signed in");
        let caps = caps_of(&program, dir.path());
        let args = args::ask(None, &caps).expect("args");
        let (lines, ended) =
            heard_all(command(&program, &args, dir.path(), None), "say ok", ASKING);
        eprintln!("{} lines, ended {ended:?}", lines.len());
        assert_eq!(ended.code, Some(0), "{}", ended.err);
        let result =
            lines.iter().find(|line| line.contains("\"type\":\"result\"")).expect("a result");
        assert!(result.contains("\"is_error\":false"), "{result}");
        assert!(result.to_lowercase().contains("ok"), "{result}");
        let init = lines.iter().find(|line| line.contains("\"subtype\":\"init\"")).expect("init");
        assert!(init.contains("\"tools\":[]"), "{init}");
        assert!(init.contains("\"mcp_servers\":[]"), "{init}");
        let shape = Shape { model: Some("haiku"), effort: Some(Effort::Low), ..Shape::default() };
        let args = args::claude_session(shape, &caps).expect("args");
        let mut session = command(&program, &args, dir.path(), None);
        session.envs(args::CLAUDE_SESSION_ENV);
        let (sent, heard) = mpsc::channel();
        let claude = Claude::start(session, IDLE, None, move |message| {
            let _ = sent.send(message);
        })
        .expect("started");
        for _ in 0..2 {
            claude.say(&turn("say ok")).expect("said");
            let said = until(&heard, ASKING, |one| line_has(one, "\"type\":\"result\""));
            assert!(said.iter().any(|one| line_has(one, "\"is_error\":false")), "{said:#?}");
            assert!(said.iter().any(|one| line_has(one, "\"tools\":[]")));
        }
        let models = claude.ask(serde_json::json!({ "subtype": "list_models" }), TELLING);
        assert!(models.is_ok_and(|models| models["models"].is_array()));
        let usage = claude.ask(serde_json::json!({ "subtype": "get_usage" }), TELLING);
        assert!(usage.is_ok_and(|usage| usage["rate_limits"]["seven_day"]["utilization"] == 42));
        claude.stop();
    }
    fn gemini_session(
        mode: &'static str,
        folder: &Path,
        tools: Option<Mode>,
    ) -> (Gemini, Receiver<Message>) {
        let (output, heard) = route();
        let caps = args::Caps::from_help("--output-format --skip-trust --resume --model");
        let launch = gemini::Launch {
            base: Box::new(move |args: &[String]| fake(Tool::Gemini, mode, args)),
            folder: folder.to_path_buf(),
            caps,
            token: tools.map(|_| "abc123".to_owned()),
            mode: tools,
            without: Vec::new(),
        };
        let orden = tools.map(|_| PathBuf::from("orden.exe"));
        let gemini =
            Gemini::start(launch, "g-1", None, IDLE, orden.as_deref(), output).expect("started");
        (gemini, heard)
    }
    fn lines_until_result(heard: &Receiver<Message>) -> Vec<String> {
        until(heard, TELLING, |one| {
            matches!(one, Message::End(_))
                || matches!(one, Message::Line { line } if line.contains("\"result\""))
        })
        .into_iter()
        .map(|one| match one {
            Message::Line { line } => line,
            other => panic!("not a line: {other:?}"),
        })
        .collect()
    }
    #[test]
    fn a_gemini_session_resumes_its_session_turn_by_turn_and_lends_orden() {
        let dir = tempfile::tempdir().expect("a folder");
        let (gemini, heard) = gemini_session("answer", dir.path(), Some(Mode::Full));
        gemini.say(turn("what is a heron")).expect("said");
        let first = lines_until_result(&heard).join("\n");
        assert!(first.contains("fake-session-1"), "{first}");
        assert!(first.contains("mcp_orden_read_note"), "{first}");
        assert!(first.contains("set:abc123"), "{first}");
        assert!(first.contains(r#""content":" what is a heron""#), "{first}");
        let mut said = Err(String::new());
        for _ in 0..100 {
            said = gemini.say(turn("and a stork"));
            if said.is_ok() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        said.expect("said again");
        let second = lines_until_result(&heard).join("\n");
        assert!(second.contains(r#""content":"again""#), "{second}");
        assert!(second.contains("fake-session-1"), "{second}");
        assert!(heard.recv_timeout(Duration::from_millis(500)).is_err());
        let pictured = Say::Turn {
            text: "this".to_owned(),
            images: vec![say::Image {
                mime: "image/png".to_owned(),
                data: "iVBORw0KGgo=".to_owned(),
            }],
        };
        assert!(gemini.say(pictured).is_err());
        assert!(gemini.say(Say::Fast { on: true }).is_err());
        assert!(gemini.say(Say::Effort { effort: None }).is_ok());
        let at = Instant::now();
        gemini.stop();
        assert!(at.elapsed() < Duration::from_millis(500));
        let files = dir.path().join("gemini").join("g-1");
        while files.exists() && at.elapsed() < Duration::from_secs(10) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!files.exists());
    }
    #[test]
    fn a_gemini_turn_that_dies_unanswered_ends_the_session_with_its_words() {
        let dir = tempfile::tempdir().expect("a folder");
        let (gemini, heard) = gemini_session("crash", dir.path(), None);
        gemini.say(turn("hello")).expect("said");
        let end = until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert!(
            matches!(end.last(), Some(Message::End(ended)) if ended.code == Some(1) && ended.err.contains("boom"))
        );
        let (signed_out, heard) = gemini_session("signed-out", dir.path(), None);
        signed_out.say(turn("hello")).expect("said");
        let lines = lines_until_result(&heard).join("\n");
        assert!(lines.contains("Auth method"), "{lines}");
        assert!(heard.recv_timeout(Duration::from_millis(500)).is_err());
    }
    #[test]
    fn an_interrupted_gemini_turn_ends_stopped() {
        let dir = tempfile::tempdir().expect("a folder");
        let pids = dir.path().join("pids");
        let (output, heard) = route();
        let watched = pids.clone();
        let launch = gemini::Launch {
            base: Box::new(move |args: &[String]| {
                let mut command = fake(Tool::Gemini, "hang", args);
                command.env("FAKE_AI_CLI_PIDS", &watched);
                command
            }),
            folder: dir.path().to_path_buf(),
            caps: args::Caps::from_help("--output-format"),
            token: None,
            mode: None,
            without: Vec::new(),
        };
        let gemini = Gemini::start(launch, "g-2", None, IDLE, None, output).expect("started");
        gemini.say(turn("hold on")).expect("said");
        let family = pids_in(&pids);
        assert!(gemini.say(turn("again")).is_err());
        gemini.say(Say::Interrupt).expect("interrupted");
        let end = until(&heard, TELLING, |one| matches!(one, Message::End(_)));
        assert!(matches!(end.last(), Some(Message::End(ended)) if ended.stopped));
        for pid in family {
            assert!(gone_soon(pid), "{pid} outlived the interrupt");
        }
    }
}
