use orden_base::Held as _;
use std::collections::BTreeSet;
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::mcp::server::{defaults, INSTRUCTIONS};
use crate::mcp::{host, tools};
use orden_agents::grants::{
    fresh_token, hashed, same, Grant, Lease, Mode as GrantMode, OutsideAsks, BUILT_IN, SIDEBAR,
};
use orden_agents::tools::is_outside;
use orden_agents::verbs::Category;
use orden_agents::{state, Caller};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Approve,
    Auto,
    #[serde(alias = "agent")]
    Full,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Builtin {
    pub id: String,
    pub name: String,
}
fn grant_id(provider: &str) -> Result<String, String> {
    if orden_base::words::is_id(provider, 48) {
        Ok(format!("{BUILT_IN}{provider}"))
    } else {
        Err(format!("{provider} is not a provider"))
    }
}
pub(crate) fn made(id: String, client: &str) -> Grant {
    Grant { built_in: true, ..Grant::own(id, client) }
}
impl Mode {
    fn word(self) -> &'static str {
        match self {
            Mode::Approve => "approve",
            Mode::Auto => "auto",
            Mode::Full => "full",
        }
    }
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Chat {
    pub mode: Mode,
    pub without: Vec<String>,
    pub only: Option<Vec<String>>,
    pub space: Option<String>,
    pub thread: Option<String>,
    pub page: Option<String>,
}
impl Chat {
    pub fn of(mode: Mode) -> Self {
        Chat { mode, without: Vec::new(), only: None, space: None, thread: None, page: None }
    }
}
pub(crate) fn supervised(mut grant: Grant, chat: &Chat) -> Grant {
    match chat.mode {
        Mode::Approve => {
            grant.mode = GrantMode::Confirm;
            grant.asks.clear();
        }
        Mode::Full => grant = grant.with_full_permissions(),
        Mode::Auto => {}
    }
    grant.chat = Some(orden_agents::grants::Chat {
        mode: chat.mode.word().to_owned(),
        without: chat.without.clone(),
        only: chat.only.clone(),
        space: chat.space.clone(),
        kept_out: crate::ai_cli::kept_out_of(chat),
        outside: match chat.mode {
            Mode::Approve => OutsideAsks::Always,
            Mode::Auto => OutsideAsks::AsSet,
            Mode::Full => OutsideAsks::Never,
        },
    });
    grant.set_thread(chat.thread.clone());
    grant.page.clone_from(&chat.page);
    grant
}
pub fn grant_for(app: &AppHandle, builtin: &Builtin) -> Result<Grant, String> {
    let id = grant_id(&builtin.id)?;
    let grants = &state(app).grants;
    if let Some(found) = grants.by_id(app, &id).filter(|grant| grant.built_in) {
        return Ok(found);
    }
    let client = format!("{SIDEBAR}{}", builtin.name.trim());
    let (grant, _token) = grants.mint(app, &client, |_, client| made(id.clone(), client))?;
    Ok(grant)
}
struct Lent {
    grant: String,
    chat: Chat,
    hash: String,
    hard_only: bool,
    lease: Lease,
}
pub struct Loan {
    token: String,
    hash: String,
}
impl Loan {
    pub fn token(&self) -> &str {
        &self.token
    }
}
impl Drop for Loan {
    fn drop(&mut self) {
        unlend(&self.hash);
    }
}
pub const ENGINE_KEPT_OUT: [&str; 3] = ["run_agent", "agent_result", "ask_reader"];
const ENGINE_LEAVES: [Category; 11] = [
    Category::Sending,
    Category::Deleting,
    Category::Settings,
    Category::Terminal,
    Category::Files,
    Category::Writing,
    Category::Trashing,
    Category::Unread,
    Category::Showing,
    Category::Tools,
    Category::Pairing,
];
static LENT: Mutex<Vec<Lent>> = Mutex::new(Vec::new());
pub fn lend(app: &AppHandle, builtin: &Builtin, chat: Chat) -> Result<Loan, String> {
    lent_as(grant_for(app, builtin)?.id, chat, false)
}
pub fn lend_engine(grant: String, mode: Mode) -> Result<Loan, String> {
    let hard_only = mode == Mode::Approve;
    let mode = if hard_only { Mode::Auto } else { mode };
    let chat = Chat { without: ENGINE_KEPT_OUT.map(str::to_owned).to_vec(), ..Chat::of(mode) };
    lent_as(grant, chat, hard_only)
}
pub(crate) fn lent_as(grant: String, chat: Chat, hard_only: bool) -> Result<Loan, String> {
    let token = fresh_token()?;
    let hash = hashed(&token);
    LENT.held().push(Lent { grant, chat, hash: hash.clone(), hard_only, lease: Lease::default() });
    Ok(Loan { token, hash })
}
fn unlend(hash: &str) {
    let (gone, last) = {
        let mut all = LENT.held();
        let Some(at) = all.iter().position(|one| same(hash, &one.hash)) else { return };
        let gone = all.remove(at);
        let last = all.iter().all(|one| one.grant != gone.grant);
        (gone, last)
    };
    gone.lease.end();
    if last {
        orden_agents::shell::gone(&gone.grant);
    }
}
pub(crate) fn found(token: &str, named: Option<&str>) -> Option<(String, Chat, bool, Lease)> {
    let said = hashed(token);
    let all = LENT.held();
    let mut found = None;
    for one in all.iter() {
        if same(&said, &one.hash) && found.is_none() {
            let thread = one.chat.thread.clone().or_else(|| named.map(str::to_owned));
            let chat = Chat { thread, ..one.chat.clone() };
            found = Some((one.grant.clone(), chat, one.hard_only, one.lease.clone()));
        }
    }
    found
}
pub(crate) fn hard_only(mut grant: Grant) -> Grant {
    for category in ENGINE_LEAVES {
        grant.asks.insert(category, false);
    }
    if let Some(chat) = &mut grant.chat {
        chat.outside = OutsideAsks::Always;
    }
    grant
}
pub fn lent(app: &AppHandle, token: &str, thread: Option<&str>) -> Option<Grant> {
    let (grant, chat, only_hard, lease) = found(token, thread)?;
    let mut grant = state(app).grants.by_id(app, &grant).map(|grant| supervised(grant, &chat))?;
    grant.lease = Some(lease);
    Some(if only_hard { hard_only(grant) } else { grant })
}
fn window_verbs(app: &AppHandle) -> Option<BTreeSet<String>> {
    let said = orden_agents::endpoint::ask(app, "verbs", json!({}), Duration::from_secs(2)).ok()?;
    serde_json::from_value(said.get("verbs")?.clone()).ok()
}
fn listed(grant: &Grant, window: Option<&BTreeSet<String>>, mode: Mode) -> Vec<Value> {
    tools::listed(&supervised(grant.clone(), &Chat::of(mode)), window)
        .into_iter()
        .map(|tool| json!(tool))
        .collect()
}
#[tauri::command]
pub async fn ai_agent_tools(app: AppHandle, agent: Builtin, mode: Mode) -> Result<Value, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Value, String> {
        let grant = grant_for(&app, &agent)?;
        let window = window_verbs(&app);
        let mut tools = listed(&grant, window.as_ref(), mode);
        tools.extend(crate::outside::tools(&app, &supervised(grant, &Chat::of(mode))));
        Ok(json!({ "instructions": INSTRUCTIONS, "tools": tools }))
    })
    .await
}
fn ran(app: &AppHandle, grant: Grant, tool: &str, args: &Value) -> Value {
    let asked = json!({ "verb": tool, "args": args });
    let caller = Caller::Agent(Box::new(grant));
    let (status, body) = orden_agents::endpoint::dispatch(app, &caller, asked, false);
    let mut rendered = host::rendered(tool, args, status, &body);
    host::categorized(&mut rendered, orden_agents::question_category);
    rendered
}
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ai_agent_call(
    webview: tauri::Webview,
    app: AppHandle,
    agent: Builtin,
    mode: Mode,
    tool: String,
    args: Value,
    thread: Option<String>,
    without: Option<Vec<String>>,
    only: Option<Vec<String>>,
    space: Option<String>,
) -> Result<Value, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Value, String> {
        let (without, page) = (without.unwrap_or_default(), Some(webview.label().to_owned()));
        let chat = Chat { mode, without, only, space, thread, page };
        let grant = supervised(grant_for(&app, &agent)?, &chat);
        if !grant.chat.as_ref().is_some_and(|chat| chat.allows(&tool)) {
            return Err(format!("{tool} is not a tool in this chat"));
        }
        let is_shown = || {
            tools::listed(&grant, window_verbs(&app).as_ref()).iter().any(|one| one.name == tool)
        };
        if !is_outside(&tool) && !is_shown() {
            return Err(format!("{tool} is not a tool here"));
        }
        let args = defaults(&tool, if args.is_object() { args } else { json!({}) });
        Ok(ran(&app, grant, &tool, &args))
    })
    .await
}
const CONTEXT: &str = "get_context";
#[tauri::command]
pub async fn ai_agent_context(
    app: AppHandle,
    agent: Builtin,
    thread: Option<String>,
) -> Result<Vec<Value>, String> {
    orden_base::lane::off_the_runtime(move || -> Result<Vec<Value>, String> {
        let mut grant = grant_for(&app, &agent)?;
        grant.set_thread(thread);
        let window = window_verbs(&app);
        let listed = tools::listed(&grant, window.as_ref());
        if !listed.iter().any(|tool| tool.name == CONTEXT) {
            return Ok(Vec::new());
        }
        Ok(vec![ran(&app, grant, CONTEXT, &json!({}))])
    })
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    use orden_agents::approvals::{self, Asking};
    use orden_agents::grants::Scope;
    use orden_agents::verbs::Answer;

    const ASKED: [Category; 14] = [
        Category::Paying,
        Category::Sending,
        Category::Publishing,
        Category::Deleting,
        Category::SigningIn,
        Category::Settings,
        Category::Terminal,
        Category::Files,
        Category::Writing,
        Category::Trashing,
        Category::Unread,
        Category::Showing,
        Category::Takeover,
        Category::Tools,
    ];
    #[test]
    fn a_token_lent_to_a_thread_is_judged_in_it_whatever_thread_its_calls_name() {
        let lend = |thread: Option<&str>| {
            let chat = Chat { thread: thread.map(str::to_owned), ..Chat::of(Mode::Auto) };
            lent_as("orden-anthropic".into(), chat, false).expect("token")
        };
        let loans = [lend(Some("lent-a")), lend(Some("lent-b")), lend(None)];
        let [a, b, bare] = loans.each_ref().map(Loan::token);
        assert!(a != b && b != bare && a != bare);
        let as_of = |token: &str, named: Option<&str>| {
            let (_, chat, _, _) = found(token, named).expect("lent");
            supervised(grant(), &chat)
        };
        let (in_a, in_b) = (as_of(a, Some("lent-b")), as_of(b, None));
        assert_eq!(in_a.thread.as_deref(), Some("lent-a"));
        assert!(as_of(bare, None).thread.is_none());
        assert_eq!(as_of(bare, Some("lent-c")).thread.as_deref(), Some("lent-c"));
        let odd = Chat { thread: Some("../x".into()), ..Chat::of(Mode::Auto) };
        assert!(supervised(grant(), &odd).thread.is_none());
        let mut said = json!({ "verb": "edit_note", "thread": "lent-b", "args": {} });
        Caller::Agent(Box::new(in_a.clone())).sign(&mut said).expect("signed");
        assert_eq!(said["thread"], "lent-a");
        let asked = |grant: &Grant, kinds: &[String]| {
            let key = approvals::key("edit_note", &["lent.md"]);
            let asking = Asking::of(grant, Category::Writing, "Edit lent.md".into(), key);
            approvals::unless_allowed_telling(asking, kinds, |_| {})
        };
        let Err(Answer::NeedsApproval { approval, .. }) = asked(&in_b, &[]) else {
            panic!("b is asked");
        };
        let mut threads = orden_agents::grants::Threads::new();
        approvals::answer_telling(
            &approval,
            true,
            |one| {
                let thread = one.thread.as_deref().expect("a thread");
                let kind = approvals::kind_of(&one.verb, one.site.as_deref());
                orden_agents::grants::kept_kind(&mut threads, thread, kind);
            },
            |_| {},
        )
        .expect("answered");
        let always_of = |grant: &Grant| {
            grant.thread.as_ref().and_then(|one| threads.get(one)).cloned().unwrap_or_default()
        };
        assert!(asked(&in_b, &always_of(&in_b)).is_ok());
        assert!(asked(&in_a, &always_of(&in_a)).is_err());
    }
    fn grant() -> Grant {
        made("orden-anthropic".into(), "Orden Claude")
    }
    fn names(mode: Mode, grant: &Grant) -> BTreeSet<String> {
        let window: BTreeSet<String> = [
            "read_note",
            "search_notes",
            "edit_note",
            "create_note",
            "write_note",
            "get_context",
            "move_file",
            "trash_file",
            "create_folder",
            "edit_canvas",
            "workspace_tabs",
            "read_terminal",
            "type_terminal",
        ]
        .into_iter()
        .map(str::to_owned)
        .collect();
        listed(grant, Some(&window), mode)
            .iter()
            .filter_map(|one| one["name"].as_str().map(str::to_owned))
            .collect()
    }
    #[test]
    fn the_permission_modes_list_everything_the_grant_reaches_and_no_more() {
        let grant = grant();
        let agent = names(Mode::Auto, &grant);
        assert_eq!(names(Mode::Approve, &grant), agent);
        assert!(agent.contains("edit_note") && agent.contains("browser_click"));
        assert!(!agent.contains("browser_evaluate") && agent.contains("type_terminal"));
        assert!(["files", "process", "http"].iter().all(|one| agent.contains(*one)));
        let full = names(Mode::Full, &grant);
        assert!(agent.is_subset(&full) && full.contains("browser_evaluate"));
        for verb in [
            "create_note",
            "create_folder",
            "edit_canvas",
            "move_file",
            "trash_file",
            "workspace_tabs",
            "get_context",
        ] {
            assert!(agent.contains(verb), "{verb}");
        }
    }
    #[test]
    fn full_permissions_never_ask_anything() {
        let mut stored = grant();
        stored.mode = GrantMode::Confirm;
        let agent = supervised(stored, &Chat::of(Mode::Full));
        assert_eq!(agent.mode, GrantMode::Autonomous);
        assert!(agent.asks_nothing());
        for category in ASKED {
            assert!(!agent.asks(category), "{category:?}");
        }
        assert_eq!(agent.scopes, Scope::ALL);
    }
    #[test]
    fn approve_asks_before_every_change_whatever_was_switched_off() {
        let mut stored = grant();
        stored.asks.insert(Category::Deleting, false);
        stored.asks.insert(Category::Terminal, false);
        let approve = supervised(stored, &Chat::of(Mode::Approve));
        assert_eq!(approve.mode, GrantMode::Confirm);
        for category in ASKED {
            assert!(approve.asks(category), "{category:?}");
        }
    }
    #[test]
    fn an_engine_token_is_fresh_each_time_keeps_helpers_out_and_under_approve_asks_only_the_hard_things(
    ) {
        let first = lend_engine("built-in:engine-test".into(), Mode::Approve).expect("token");
        let second = lend_engine("built-in:engine-test".into(), Mode::Approve).expect("token");
        assert_ne!(first.token(), second.token());
        let seen = |token: &str| found(token, None).map(|(_, chat, hard, _)| (chat, hard));
        let (chat, only_hard) = seen(first.token()).expect("lent");
        assert!(only_hard);
        assert_eq!(chat.mode, Mode::Auto);
        assert_eq!(chat.without, ENGINE_KEPT_OUT.map(str::to_owned).to_vec());
        let full = lend_engine("built-in:engine-test".into(), Mode::Full).expect("token");
        assert_eq!(
            seen(full.token()).map(|(chat, hard)| (chat.mode, hard)),
            Some((Mode::Full, false))
        );
        for loan in [first, second, full] {
            let token = loan.token().to_owned();
            drop(loan);
            assert!(seen(&token).is_none());
        }
        let laid = hard_only(supervised(grant(), &Chat::of(Mode::Auto)));
        for category in ASKED {
            let hard = matches!(
                category,
                Category::Paying | Category::SigningIn | Category::Takeover | Category::Publishing
            );
            assert_eq!(laid.asks(category), hard, "{category:?}");
        }
    }
    #[test]
    fn auto_asks_where_the_readers_access_says_and_nowhere_else() {
        let mut stored = grant();
        stored.asks.insert(Category::Deleting, false);
        let auto = supervised(stored.clone(), &Chat::of(Mode::Auto));
        assert_eq!(Grant { chat: None, ..auto.clone() }, stored);
        assert_eq!(auto.mode, GrantMode::Unsupervised);
        for category in ASKED {
            assert_eq!(auto.asks(category), category != Category::Deleting, "{category:?}");
        }
    }
    #[test]
    fn the_three_permission_modes_ask_less_and_less() {
        let stored = grant();
        let count = |mode| {
            let laid = supervised(stored.clone(), &Chat::of(mode));
            ASKED.iter().filter(|one| laid.asks(**one)).count()
        };
        let mut off = stored.clone();
        off.asks.insert(Category::Sending, false);
        assert!(supervised(off, &Chat::of(Mode::Approve)).asks(Category::Sending));
        assert!(count(Mode::Approve) >= count(Mode::Auto));
        assert!(count(Mode::Auto) > count(Mode::Full));
        assert_eq!(count(Mode::Full), 0);
        assert_eq!(supervised(stored.clone(), &Chat::of(Mode::Approve)).mode, GrantMode::Confirm);
    }
    #[test]
    fn a_mode_is_laid_over_a_call_as_the_grant_says() {
        let auto = supervised(grant(), &Chat::of(Mode::Auto));
        assert_eq!(auto.chat.as_ref().map(|chat| chat.mode.as_str()), Some("auto"));
        let laid = grant();
        assert_eq!(laid.mode, GrantMode::Unsupervised);
        assert!(laid.asks.is_empty());
        assert_eq!(CONTEXT, "get_context");
        assert!(laid.built_in && laid.holds(Scope::BrowserReader));
    }
    #[test]
    fn a_lent_caller_tells_the_window_its_whole_chat() {
        for (mode, word) in [(Mode::Approve, "approve"), (Mode::Auto, "auto"), (Mode::Full, "full")]
        {
            let chat = Chat {
                mode,
                without: vec!["browser_open".into()],
                only: Some(vec!["read_note".into(), "edit_note".into()]),
                space: Some("Work".into()),
                thread: None,
                page: None,
            };
            let told = Caller::Agent(Box::new(supervised(grant(), &chat))).told().expect("told");
            assert_eq!(
                told["chat"],
                json!({ "mode": word, "without": ["browser_open"], "only": ["read_note", "edit_note"], "space": "Work" }),
                "{mode:?}"
            );
            assert!(told.get("chat_mode").is_none());
            let read: Mode = serde_json::from_value(told["chat"]["mode"].clone()).expect("a mode");
            assert_eq!(read, mode);
            let threaded = Chat { thread: Some("thread-1".into()), ..chat.clone() };
            let threaded =
                Caller::Agent(Box::new(supervised(grant(), &threaded))).told().expect("told");
            assert_eq!(threaded["chat"], told["chat"], "{mode:?}");
        }
        let none = Chat { only: Some(Vec::new()), ..Chat::of(Mode::Auto) };
        let told = Caller::Agent(Box::new(supervised(grant(), &none))).told().expect("told");
        assert_eq!(told["chat"], json!({ "mode": "auto", "only": [] }));
        let plain = Caller::Agent(Box::new(grant())).told().expect("told");
        assert!(plain.get("chat").is_none());
    }
    #[test]
    fn each_loan_is_a_token_of_its_own_that_ends_with_it_and_with_nothing_else() {
        let lend = |chat: &Chat| lent_as("orden-a".into(), chat.clone(), false).expect("token");
        let thread = |name: &str| Chat { thread: Some(name.into()), ..Chat::of(Mode::Auto) };
        let ended = lend(&thread("loan-a"));
        let other = lend(&thread("loan-b"));
        let again = lend(&thread("loan-a"));
        let full = lend(&Chat { mode: Mode::Full, ..thread("loan-a") });
        let spaced = lend(&Chat { space: Some("Work".into()), ..thread("loan-a") });
        let kept = lend(&Chat { without: vec!["edit_note".into()], ..thread("loan-a") });
        let all = [&ended, &other, &again, &full, &spaced, &kept].map(Loan::token);
        let distinct: BTreeSet<&str> = all.iter().copied().collect();
        assert_eq!(distinct.len(), all.len());
        let (token, lease) =
            (ended.token().to_owned(), found(ended.token(), None).expect("lent").3);
        drop(ended);
        assert!(found(&token, None).is_none() && lease.ended());
        for one in [&other, &again, &full, &spaced, &kept] {
            let (_, _, _, lease) = found(one.token(), None).expect("still lent");
            assert!(!lease.ended());
        }
        assert_eq!(found(full.token(), None).map(|one| one.1.mode), Some(Mode::Full));
        assert_eq!(
            found(spaced.token(), None).and_then(|one| one.1.space).as_deref(),
            Some("Work")
        );
    }
    #[test]
    fn a_lent_grant_carries_the_tools_its_chat_keeps_out_to_the_endpoint() {
        let refused = |chat: &Chat, verb: &str| {
            let chat = Chat { thread: Some("narrow".into()), ..chat.clone() };
            let caller = Caller::Agent(Box::new(supervised(grant(), &chat)));
            orden_agents::in_its_chat(&caller, verb).is_err()
        };
        let narrow = Chat {
            only: Some(vec!["read_note".into(), "run_agent".into(), "agent_result".into()]),
            ..Chat::of(Mode::Auto)
        };
        assert!(refused(&narrow, "edit_note") && refused(&narrow, "browser_open"));
        assert!(!refused(&narrow, "read_note") && !refused(&narrow, "agent_status"));
        let kept = Chat { without: vec!["mcp__fake__shout".into()], ..Chat::of(Mode::Full) };
        assert!(refused(&kept, "mcp__fake__shout") && !refused(&kept, "edit_note"));
        for mode in [Mode::Approve, Mode::Auto, Mode::Full] {
            assert!(!refused(&Chat::of(mode), "edit_note") && !refused(&Chat::of(mode), "files"));
        }
        let told = Caller::Agent(Box::new(supervised(grant(), &narrow))).told().expect("told");
        assert!(told["chat"].get("kept_out").is_none());
    }
    #[test]
    fn a_call_to_a_tool_its_chat_keeps_out_is_refused() {
        let chat = Chat {
            without: vec!["edit_note".into(), "mcp__fake__shout".into()],
            only: Some(vec!["read_note".into(), "edit_note".into(), "mcp__fake__echo".into()]),
            ..Chat::of(Mode::Auto)
        };
        let open = Chat { without: vec!["edit_note".into()], ..Chat::of(Mode::Full) };
        let laid = |chat: &Chat| supervised(grant(), chat).chat.expect("its chat");
        let (chat, open) = (laid(&chat), laid(&open));
        assert!(chat.allows("read_note") && chat.allows("mcp__fake__echo"));
        for out in ["edit_note", "write_note", "mcp__fake__shout", "mcp__fake__other"] {
            assert!(!chat.allows(out), "{out}");
        }
        assert!(
            open.allows("write_note") && open.allows("mcp__any__tool") && !open.allows("edit_note")
        );
        let none = Chat { only: Some(Vec::new()), ..Chat::of(Mode::Full) };
        assert!(!laid(&none).allows("read_note"));
    }
    #[test]
    fn a_provider_id_that_is_not_one_makes_no_grant() {
        assert_eq!(grant_id("anthropic").as_deref(), Ok("orden-anthropic"));
        assert_eq!(grant_id("compatible-2").as_deref(), Ok("orden-compatible-2"));
        for bad in ["", "a b", "../x", &"x".repeat(49)] {
            assert!(grant_id(bad).is_err(), "{bad:?}");
        }
    }
    #[test]
    fn modes_read_as_the_window_names_them() {
        let read: Vec<Mode> =
            serde_json::from_str(r#"["approve","auto","full","agent"]"#).expect("modes");
        assert_eq!(read, [Mode::Approve, Mode::Auto, Mode::Full, Mode::Full]);
        assert!(serde_json::from_str::<Mode>(r#""ask""#).is_err());
    }
}
