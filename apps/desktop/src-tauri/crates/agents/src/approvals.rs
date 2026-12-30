use orden_base::Held as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use crate::grants::Grant;
use crate::verbs::{Answer, Approval, ApprovalAnswer, Category, Code, Event};
use orden_base::letters::spelled_out;

const EXPIRES: Duration = Duration::from_secs(24 * 60 * 60);
const LONGEST_STEP: usize = 200;
const SPEND_WITHIN: Duration = Duration::from_secs(10 * 60);
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Key {
    verb: String,
    about: Vec<String>,
}
struct Held {
    approval: Approval,
    key: Key,
    at: Instant,
    spent: Spent,
    asker: Option<Asker>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Said {
    No,
    Once,
    Always,
}
struct Asker {
    always: bool,
    hears: Box<dyn FnOnce(Said) + Send>,
}
impl Asker {
    fn hear(self, answer: ApprovalAnswer) {
        (self.hears)(match answer {
            ApprovalAnswer::Allowed if self.always => Said::Always,
            ApprovalAnswer::Allowed => Said::Once,
            _ => Said::No,
        });
    }
}
enum Spent {
    No,
    OnlyFor(String),
    By(Option<Call>),
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Call {
    run: u64,
    of: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<String>,
}
impl Call {
    pub fn new(verb: Option<&Value>, args: Option<&Value>, step: Option<String>) -> Self {
        Self {
            run: NEXT.fetch_add(1, Ordering::Relaxed),
            of: crate::grants::hashed(&serde_json::json!([verb, args]).to_string()),
            step: step.filter(|one| one.len() <= LONGEST_STEP),
        }
    }
    pub fn acted(&self) {
        self.taken_becomes(|| Spent::By(None));
    }
    pub(crate) fn ended_asking(&self) {
        self.taken_becomes(|| Spent::OnlyFor(self.of.clone()));
    }
    fn taken_becomes(&self, next: impl Fn() -> Spent) {
        for one in held().iter_mut() {
            if matches!(&one.spent, Spent::By(Some(call)) if call == self) {
                one.spent = next();
            }
        }
    }
}
static HELD: Mutex<Vec<Held>> = Mutex::new(Vec::new());
static NEXT: AtomicU64 = AtomicU64::new(1);
const ALWAYS_OFFERED: [Category; 4] =
    [Category::Writing, Category::Settings, Category::Showing, Category::Tools];
fn held() -> std::sync::MutexGuard<'static, Vec<Held>> {
    HELD.held()
}
pub fn kind_of(verb: &str, site: Option<&str>) -> String {
    site.map_or_else(|| verb.to_owned(), |site| format!("{verb}@{site}"))
}
pub fn kind_in_thread(approval: &Approval) -> Option<(&str, String)> {
    let thread = approval.thread.as_deref()?;
    ALWAYS_OFFERED
        .contains(&approval.category)
        .then(|| (thread, kind_of(&approval.verb, approval.site.as_deref())))
}
pub fn key(verb: &str, about: &[&str]) -> Key {
    Key { verb: verb.to_owned(), about: about.iter().map(|&one| one.to_owned()).collect() }
}
pub fn on_page(key: &Key, url: &str, element: &str) -> Key {
    let host = crate::policy::host_of(url).unwrap_or_default();
    let element = element.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut on = key.clone();
    on.about.extend([host, element]);
    on
}
impl Held {
    fn answers(&self, asking: &Asking<'_>) -> bool {
        self.approval.agent == asking.agent
            && self.approval.thread == asking.thread
            && self.key == asking.key
    }
    fn spendable(&self, call: Option<&Call>) -> bool {
        self.approval.answer == ApprovalAnswer::Allowed
            && self.at.elapsed() < SPEND_WITHIN
            && match &self.spent {
                Spent::No => true,
                Spent::OnlyFor(of) => call.is_some_and(|call| call.of == *of),
                Spent::By(_) => false,
            }
    }
}
pub fn allowed(asking: &Asking<'_>) -> bool {
    held()
        .iter_mut()
        .find(|one| one.answers(asking) && one.spendable(asking.call.as_ref()))
        .map(|one| one.spent = Spent::By(asking.call.clone()))
        .is_some()
}
pub struct Asking<'a> {
    pub built_in: bool,
    pub agent: &'a str,
    pub name: &'a str,
    pub category: Category,
    pub summary: String,
    pub site: Option<String>,
    pub tab: Option<String>,
    pub key: Key,
    pub thread: Option<String>,
    pub call: Option<Call>,
}
impl<'a> Asking<'a> {
    pub fn of(grant: &'a Grant, category: Category, summary: String, key: Key) -> Self {
        Asking {
            built_in: grant.built_in,
            thread: grant.thread.clone(),
            call: grant.call.clone(),
            ..Asking::by(&grant.id, &grant.name, category, summary, key)
        }
    }
    pub fn by(
        agent: &'a str,
        name: &'a str,
        category: Category,
        summary: String,
        key: Key,
    ) -> Self {
        Asking {
            built_in: false,
            agent,
            name,
            category,
            summary,
            site: None,
            tab: None,
            key,
            thread: None,
            call: None,
        }
    }
    fn held(self, answer: ApprovalAnswer, spent: Spent) -> Held {
        let approval = Approval {
            id: format!("q{}", NEXT.fetch_add(1, Ordering::Relaxed)),
            agent: self.agent.to_string(),
            name: spelled_out(self.name),
            category: self.category,
            summary: spelled_out(&self.summary),
            site: self.site,
            tab: self.tab,
            verb: self.key.verb.clone(),
            thread: self.thread,
            step: self.call.and_then(|call| call.step),
            asked: orden_base::clock::now(),
            answer,
        };
        Held { approval, key: self.key, at: Instant::now(), spent, asker: None }
    }
}
pub fn ask_for(
    app: &AppHandle,
    asking: Asking<'_>,
    hears: impl FnOnce(Said) + Send + 'static,
) -> String {
    ask_for_telling(asking, hears, told(app))
}
fn ask_for_telling(
    asking: Asking<'_>,
    hears: impl FnOnce(Said) + Send + 'static,
    tell: impl FnOnce(Event),
) -> String {
    let asker = Some(Asker { always: false, hears: Box::new(hears) });
    let one = Held { asker, ..asking.held(ApprovalAnswer::Pending, Spent::By(None)) };
    let approval = one.approval.clone();
    held().push(one);
    tell(Event::Asked { approval: approval.clone() });
    approval.id
}
pub fn asker_keeps_always(id: &str) -> bool {
    let mut all = held();
    let asker = all.iter_mut().find(|one| one.approval.id == id).and_then(|one| one.asker.as_mut());
    asker.map(|one| one.always = true).is_some()
}
pub fn taken_back(app: &AppHandle, id: &str) {
    for approval in lapsed(|one| one.approval.id == id) {
        told(app)(Event::Answered { approval });
    }
}
pub fn unless_allowed(app: &AppHandle, asking: Asking<'_>) -> Result<(), Answer> {
    let kinds = match (asking.built_in, asking.thread.as_deref()) {
        (true, Some(thread)) => crate::state(app).grants.thread_kinds(app, thread),
        _ => Vec::new(),
    };
    unless_allowed_telling(asking, &kinds, told(app))
}
pub fn unless_allowed_telling(
    asking: Asking<'_>,
    kinds: &[String],
    tell: impl FnOnce(Event),
) -> Result<(), Answer> {
    let kind = kind_of(&asking.key.verb, asking.site.as_deref());
    let always = ALWAYS_OFFERED.contains(&asking.category) && kinds.contains(&kind);
    if allowed(&asking) || always {
        return Ok(());
    }
    Err(ask_telling(asking, tell))
}
#[derive(Clone, Copy, Debug)]
pub enum Unoffered {
    Pairing,
    Takeover,
}
impl From<Unoffered> for Category {
    fn from(unoffered: Unoffered) -> Self {
        match unoffered {
            Unoffered::Pairing => Category::Pairing,
            Unoffered::Takeover => Category::Takeover,
        }
    }
}
pub fn ask_unoffered(app: &AppHandle, unoffered: Unoffered, asking: Asking<'_>) -> Answer {
    ask_telling(Asking { category: unoffered.into(), ..asking }, told(app))
}
fn told(app: &AppHandle) -> impl FnOnce(Event) + '_ {
    move |event| crate::shell::tell(app, event)
}
fn told_showing<'a>(app: &'a AppHandle, by: Option<&'a str>) -> impl FnOnce(Event) + 'a {
    move |event| {
        let host = || orden_base::labels::host(app).map(|window| window.label().to_owned());
        let show = showing(&event, by, host);
        told(app)(event);
        if let Some(show) = show {
            told(app)(show);
        }
    }
}
fn showing(
    event: &Event,
    by: Option<&str>,
    host: impl FnOnce() -> Option<String>,
) -> Option<Event> {
    let Event::Answered { approval } = event else {
        return None;
    };
    let yes = approval.answer == ApprovalAnswer::Allowed && approval.category == Category::Showing;
    let tab = approval.tab.clone().filter(|_| yes)?;
    let window = by.map(str::to_owned).or_else(host)?;
    Some(Event::Show { window, tab, front: by.is_some() })
}
pub fn granted(app: &AppHandle, asking: Asking<'_>, answer: ApprovalAnswer) -> Approval {
    let one = asking.held(answer, Spent::By(None));
    let approval = one.approval.clone();
    held().push(one);
    told_showing(app, None)(Event::Answered { approval: approval.clone() });
    approval
}
fn ask_telling(asking: Asking<'_>, tell: impl FnOnce(Event)) -> Answer {
    let mut all = held();
    if let Some(one) = all.iter().rev().find(|one| one.answers(&asking)) {
        let Approval { id, summary, answer, .. } = &one.approval;
        match answer {
            ApprovalAnswer::Pending => {
                return Answer::NeedsApproval { approval: id.clone(), summary: summary.clone() };
            }
            ApprovalAnswer::Denied if one.at.elapsed() < SPEND_WITHIN => {
                return Answer::error(Code::Denied, format!("the reader said no: {summary}"));
            }
            _ => {}
        }
    }
    let one = asking.held(ApprovalAnswer::Pending, Spent::No);
    let approval = one.approval.clone();
    all.push(one);
    drop(all);
    tell(Event::Asked { approval: approval.clone() });
    Answer::NeedsApproval { approval: approval.id, summary: approval.summary }
}
pub fn answer(
    app: &AppHandle,
    window: &str,
    id: &str,
    allow: bool,
    keep: impl FnOnce(&Approval),
) -> Result<Approval, String> {
    answer_telling(id, allow, keep, told_showing(app, Some(window)))
}
pub fn answer_telling(
    id: &str,
    allow: bool,
    keep: impl FnOnce(&Approval),
    tell: impl FnOnce(Event),
) -> Result<Approval, String> {
    let (approval, asker) = {
        let mut all = held();
        let one =
            all.iter_mut().find(|one| one.approval.id == id).ok_or("there is no such question")?;
        if one.approval.answer != ApprovalAnswer::Pending {
            return Ok(one.approval.clone());
        }
        let answer = match (allow, one.approval.category) {
            (true, Category::Takeover) => ApprovalAnswer::Done,
            (true, _) => ApprovalAnswer::Allowed,
            (false, _) => ApprovalAnswer::Denied,
        };
        let given = Approval { answer, ..one.approval.clone() };
        if answer == ApprovalAnswer::Allowed {
            keep(&given);
        }
        one.approval = given;
        one.at = Instant::now();
        (one.approval.clone(), one.asker.take())
    };
    if let Some(asker) = asker {
        asker.hear(approval.answer);
    }
    tell(Event::Answered { approval: approval.clone() });
    Ok(approval)
}
fn latest(which: impl Fn(&Approval) -> bool) -> Option<Approval> {
    held().iter().rev().map(|one| &one.approval).find(|one| which(one)).cloned()
}
pub fn status(agent: &str, id: &str) -> Option<Approval> {
    any(id).filter(|one| one.agent == agent)
}
pub fn any(id: &str) -> Option<Approval> {
    latest(|one| one.id == id)
}
pub fn waits(id: &str) -> bool {
    any(id).is_some_and(|one| one.answer == ApprovalAnswer::Pending)
}
pub fn waiting_on(agent: &str, tab: &str, category: Category) -> Option<Approval> {
    latest(|one| one.agent == agent && one.tab.as_deref() == Some(tab) && one.category == category)
}
pub fn pending(agent: Option<&str>) -> Vec<Approval> {
    held()
        .iter()
        .map(|one| &one.approval)
        .filter(|one| one.answer == ApprovalAnswer::Pending)
        .filter(|one| agent.is_none_or(|agent| one.agent == agent))
        .cloned()
        .collect()
}
fn lapsed(over: impl Fn(&Held) -> bool) -> Vec<Approval> {
    let (gone, askers): (_, Vec<_>) = held()
        .iter_mut()
        .filter(|one| one.approval.answer == ApprovalAnswer::Pending && over(one))
        .map(|one| {
            one.approval.answer = ApprovalAnswer::Expired;
            (one.approval.clone(), one.asker.take())
        })
        .unzip();
    for asker in askers.into_iter().flatten() {
        asker.hear(ApprovalAnswer::Expired);
    }
    gone
}
pub fn ended_in(thread: &str) -> Vec<Approval> {
    lapsed(|one| one.approval.thread.as_deref() == Some(thread))
}
pub fn expire(app: &AppHandle) {
    for approval in lapsed(|one| one.at.elapsed() >= EXPIRES) {
        told(app)(Event::Answered { approval });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::grants::{kept_kind, Threads};
    use crate::Caller;

    fn grant(id: &str, thread: Option<&str>) -> Grant {
        Grant { thread: thread.map(str::to_owned), ..Grant::own(id.into(), id) }
    }
    fn heard(asking: Asking<'_>, kinds: &[String], tell: impl FnOnce(Event)) -> Option<String> {
        match unless_allowed_telling(asking, kinds, tell) {
            Err(Answer::NeedsApproval { approval, .. }) => Some(approval),
            Ok(()) => None,
            other => panic!("{other:?}"),
        }
    }
    fn needs(grant: &Grant, key: &Key) -> Option<String> {
        heard(Asking::of(grant, Category::Paying, "Pay".into(), key.clone()), &[], |_| {})
    }
    fn allow(id: &str) {
        answer_telling(id, true, |_| {}, |_| {}).expect("answered");
    }
    #[test]
    fn an_allowed_question_lets_its_call_through_once() {
        let mine = grant("allowing", None);
        let asked = key("browser_click", &["a1", "e7"]);
        allow(&needs(&mine, &asked).expect("asked"));
        assert_eq!(needs(&mine, &asked), None);
        allow(&needs(&mine, &asked).expect("spent"));
        assert!(needs(&grant("somebody", None), &asked).is_some());
        assert!(needs(&grant("allowing", Some("thread-a")), &asked).is_some());
        assert!(needs(&mine, &key("browser_click", &["a1", "e8"])).is_some());
    }
    #[test]
    fn a_call_is_asked_each_of_its_questions_once_and_its_answers_serve_no_other_call() {
        let caller = Caller::Agent(Box::new(grant("two-questions", None)));
        let made = |args: &str| {
            let mut asked = serde_json::json!({ "verb": "add_picture", "args": args });
            caller.sign(&mut asked).expect("signed")
        };
        let needs =
            |call: &Caller, about: &str| needs(call.grant().expect("an agent"), &key(about, &[]));
        let asking = Answer::NeedsApproval { approval: String::new(), summary: String::new() };
        allow(&needs(&made("a"), "file").expect("asked"));
        let second = made("a");
        assert_eq!(needs(&second, "file"), None);
        let note = needs(&second, "note").expect("asked");
        assert!(needs(&made("a"), "file").is_some());
        second.ended(&asking);
        allow(&note);
        assert!(needs(&made("b"), "file").is_some());
        let third = made("a");
        assert_eq!((needs(&third, "file"), needs(&third, "note")), (None, None));
        third.ended(&Answer::ok(crate::verbs::Nothing {}));
        assert!(needs(&made("a"), "note").is_some());
        allow(&needs(&third, "press").expect("asked"));
        let fourth = made("a");
        assert_eq!(needs(&fourth, "press"), None);
        fourth.grant().and_then(|grant| grant.call.as_ref()).expect("a call").acted();
        fourth.ended(&asking);
        assert!(needs(&made("a"), "press").is_some());
    }
    #[test]
    fn a_question_stays_at_the_step_that_asked_it_when_a_later_call_asks_the_same() {
        let caller = Caller::Agent(Box::new(grant("stepping", Some("thread-s"))));
        let asked_at = |step: &str| {
            let mut asked = serde_json::json!({ "verb": "echo", "args": {}, "step": step });
            let signed = caller.sign(&mut asked).expect("signed");
            assert!(asked.get("step").is_none());
            needs(signed.grant().expect("an agent"), &key("echo", &[])).expect("asked")
        };
        let first = asked_at("call-1");
        assert_eq!(asked_at("call-2"), first);
        assert_eq!(any(&first).and_then(|one| one.step).as_deref(), Some("call-1"));
        allow(&first);
        let again = needs(caller.grant().expect("an agent"), &key("echo", &[]));
        assert_eq!(again, None);
    }
    #[test]
    fn a_waiting_question_is_nobody_elses_to_read() {
        let id = needs(&grant("reading", None), &key("k", &[])).expect("asked");
        assert!(status("reading", &id).is_some());
        assert!(status("other", &id).is_none());
        assert!(pending(Some("reading")).iter().any(|one| one.id == id));
    }
    #[test]
    fn an_allowance_is_for_the_site_and_the_element_it_was_asked_about() {
        let press = key("browser_press", &["a1", "Enter"]);
        let asked = on_page(&press, "http://localhost:9/pay", "Pay now");
        assert_ne!(asked, on_page(&press, "http://127.0.0.1:9/pay", "Pay now"));
        assert_ne!(asked, on_page(&press, "http://localhost:9/pay", "Delete account"));
        assert_eq!(asked, on_page(&press, "http://localhost:9/other", "Pay  now"));
    }
    #[test]
    fn a_question_is_told_and_answered_once_and_waits_as_one() {
        let grant = grant("tools-agent", Some("thread-t"));
        let summary = || "Use echo from Fake".to_owned();
        let asking = || Asking::of(&grant, Category::Tools, summary(), key("mcp__f__echo", &["1"]));
        let mut told = Vec::new();
        let first = heard(asking(), &[], |event| told.push(event)).expect("asked");
        assert_eq!(heard(asking(), &[], |event| told.push(event)).as_ref(), Some(&first));
        let approval = any(&first).expect("held");
        assert_eq!((approval.category, approval.verb.as_str()), (Category::Tools, "mcp__f__echo"));
        assert_eq!(approval.thread.as_deref(), Some("thread-t"));
        assert_eq!(told, [Event::Asked { approval }]);
        for allow in [true, false] {
            let said = answer_telling(&first, allow, |_| {}, |event| told.push(event));
            assert_eq!(said.expect("answered").answer, ApprovalAnswer::Allowed);
            assert_eq!(told.len(), 2);
        }
        assert_eq!(heard(asking(), &[], |_| {}), None);
        assert_ne!(heard(asking(), &[], |_| {}), Some(first));
    }
    #[test]
    fn a_question_spells_out_what_would_change_how_it_is_read() {
        let grant = grant("renaming-agent", None);
        for one in ['\u{61c}', '\u{200f}', '\u{202e}', '\u{2066}', '\u{2069}'] {
            let summary = format!("Rename plan{one}fdp.md to report");
            let asking = Asking::of(&grant, Category::Writing, summary, key("rename", &["plan"]));
            let shown = asking.held(ApprovalAnswer::Allowed, Spent::No).approval.summary;
            let spelled = one.escape_unicode();
            assert_eq!(shown, format!("Rename plan{spelled}fdp.md to report"));
        }
    }
    #[test]
    fn a_shown_tab_opens_in_the_one_window_that_said_yes_or_else_the_host() {
        let grant = grant("showing-agent", None);
        let told = |category, answer| {
            let asking = Asking {
                tab: Some("a7".into()),
                ..Asking::of(&grant, category, "Show".into(), key("browser_show", &["a7"]))
            };
            Event::Answered { approval: asking.held(answer, Spent::No).approval }
        };
        let host = || Some("main".to_owned());
        let shown = |window: &str, front| {
            Some(Event::Show { window: window.into(), tab: "a7".into(), front })
        };
        let yes = told(Category::Showing, ApprovalAnswer::Allowed);
        assert_eq!(showing(&yes, Some("orden-2"), host), shown("orden-2", true));
        assert_eq!(showing(&yes, None, host), shown("main", false));
        assert_eq!(showing(&yes, None, || None), None);
        for (category, answer) in [
            (Category::Showing, ApprovalAnswer::Denied),
            (Category::Showing, ApprovalAnswer::Expired),
            (Category::Paying, ApprovalAnswer::Allowed),
        ] {
            assert_eq!(showing(&told(category, answer), Some("main"), host), None);
        }
    }
    #[test]
    fn a_thread_ended_lets_its_questions_lapse_and_no_other_threads() {
        let ask = |thread| needs(&grant("ending-agent", Some(thread)), &key("edit_note", &["a"]));
        let (mine, other) = (ask("ending-x").expect("asked"), ask("ending-y").expect("asked"));
        let lapsed: Vec<_> = ended_in("ending-x").into_iter().map(|one| one.id).collect();
        assert_eq!(lapsed, [mine.as_str()]);
        assert_eq!(any(&mine).map(|one| one.answer), Some(ApprovalAnswer::Expired));
        assert_eq!(any(&other).map(|one| one.answer), Some(ApprovalAnswer::Pending));
        assert!(ended_in("ending-x").is_empty());
    }
    #[test]
    fn who_asked_for_itself_hears_each_answer_once_and_keeps_its_own_always() {
        let grant = grant("asker", Some("asker-t"));
        let (sent, said) = std::sync::mpsc::channel();
        let ask = |step: &str| {
            let (sent, of) = (sent.clone(), step.to_owned());
            let asking = Asking::of(&grant, Category::Tools, "Run ls".into(), key("Bash", &[step]));
            ask_for_telling(asking, move |one| sent.send((of, one)).expect("the test"), |_| {})
        };
        let answers = |id: &str, yes| answer_telling(id, yes, |_| {}, |_| {}).expect("answered");
        let (yes, no, always, left) = (ask("yes"), ask("no"), ask("always"), ask("left"));
        assert!(asker_keeps_always(&always));
        for (id, allow) in [(&yes, true), (&no, false), (&always, true), (&yes, false)] {
            answers(id, allow);
        }
        assert_eq!(ended_in("asker-t").len(), 1);
        assert!(!asker_keeps_always(&left));
        let heard: Vec<_> = said.try_iter().collect();
        let expected =
            [("yes", Said::Once), ("no", Said::No), ("always", Said::Always), ("left", Said::No)];
        assert_eq!(heard, expected.map(|(of, one)| (of.to_owned(), one)));
        assert!(needs(&grant, &key("Bash", &["yes"])).is_some());
    }
    #[test]
    fn an_always_kept_with_a_yes_lets_every_question_of_that_kind_in_the_thread_through_and_no_other(
    ) {
        let (grant, other) =
            (grant("kinds-agent", Some("kinds-t")), grant("kinds-agent", Some("kinds-other")));
        let mut threads = Threads::new();
        let asks = |by: &Grant, threads: &Threads, category, verb: &str, about, site: Option<_>| {
            let kinds = by.thread.as_ref().and_then(|one| threads.get(one)).cloned();
            let asking = Asking {
                site: site.map(str::to_owned),
                ..Asking::of(by, category, "Ask".into(), key(verb, &[about]))
            };
            heard(asking, &kinds.unwrap_or_default(), |_| {})
        };
        let sites = Category::ALL.iter().map(|one| (*one, None));
        for (category, site) in sites.chain([(Category::Showing, Some("a.example"))]) {
            let verb = format!("verb_{category:?}");
            let first = site.unwrap_or("first");
            let id = asks(&grant, &threads, category, &verb, first, site).expect("asked");
            let keep = |one: &Approval| {
                if let Some((thread, kind)) = kind_in_thread(one) {
                    kept_kind(&mut threads, thread, kind);
                }
            };
            answer_telling(&id, true, keep, |_| {}).expect("answered");
            let again = asks(&grant, &threads, category, &verb, "second", site);
            assert_eq!(again.is_none(), ALWAYS_OFFERED.contains(&category), "{category:?}");
        }
        let showing = Category::Showing;
        for (by, category, verb, site) in [
            (&grant, showing, "verb_Showing", Some("b.example")),
            (&grant, Category::Paying, "verb_Writing", None),
            (&other, Category::Writing, "verb_Writing", None),
        ] {
            assert!(asks(by, &threads, category, verb, "x", site).is_some(), "{verb}");
        }
    }
    #[test]
    fn the_card_offers_always_for_the_very_categories_the_crate_keeps_it_for() {
        let page = include_str!("../../../../src/lib/ai-chat/src/chat/approvals.ts");
        let (_, list) = page.split_once("const EVERYDAY = new Set([").expect("EVERYDAY");
        let (list, _) = list.split_once("])").expect("its end");
        let mut offered: Vec<_> = list.split('\'').skip(1).step_by(2).map(str::to_owned).collect();
        let mut kept = ALWAYS_OFFERED.map(crate::verbs::word);
        offered.sort_unstable();
        kept.sort();
        assert_eq!(offered, kept);
        for unoffered in [Unoffered::Pairing, Unoffered::Takeover] {
            assert!(!ALWAYS_OFFERED.contains(&unoffered.into()), "{unoffered:?}");
        }
    }
    #[test]
    fn an_always_is_kept_only_by_the_yes_that_answers_and_before_anyone_can_see_it() {
        let grant = grant("always-agent", Some("always-t"));
        let mut kept = Vec::new();
        let mut answers = |id: &str, allow| {
            let keep = |one: &Approval| {
                assert!(HELD.held_now().is_none());
                kept.push(one.id.clone());
            };
            answer_telling(id, allow, keep, |_| {}).expect("answered").answer
        };
        let ask = |about| needs(&grant, &key("edit_note", &[about])).expect("asked");
        let (no, yes, always) = (ask("c"), ask("d"), ask("o"));
        assert_eq!(answers(&no, false), ApprovalAnswer::Denied);
        assert_eq!(answers(&no, true), ApprovalAnswer::Denied);
        allow(&yes);
        answers(&yes, true);
        answers(&always, true);
        assert_eq!(kept, [always.as_str()]);
        let alone = any(&yes).map(|one| Approval { thread: None, ..one }).expect("held");
        assert_eq!(kind_in_thread(&alone), None);
    }
}
