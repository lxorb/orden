use orden_base::Held as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use crate::grants::Grant;
use crate::verbs::{Answer, Approval, ApprovalAnswer, Category, Event};
use orden_base::letters::spelled_out;

const EXPIRES: Duration = Duration::from_secs(24 * 60 * 60);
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
}
impl Call {
    pub fn new(verb: Option<&Value>, args: Option<&Value>) -> Self {
        Self {
            run: NEXT.fetch_add(1, Ordering::Relaxed),
            of: crate::grants::hashed(&serde_json::json!([verb, args]).to_string()),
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
fn always_kept(kinds: &[String], key: &Key, site: Option<&str>, category: Category) -> bool {
    ALWAYS_OFFERED.contains(&category) && kinds.contains(&kind_of(&key.verb, site))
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
            agent: &grant.id,
            name: &grant.name,
            category,
            summary,
            site: None,
            tab: None,
            key,
            thread: grant.thread.clone(),
            call: grant.call.clone(),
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
            asked: orden_base::clock::now(),
            answer,
        };
        Held { approval, key: self.key, at: Instant::now(), spent }
    }
}
pub fn unless_allowed(app: &AppHandle, asking: Asking<'_>) -> Option<Answer> {
    if allowed(&asking) {
        return None;
    }
    ask(app, asking)
}
pub fn unless_allowed_telling(asking: Asking<'_>, tell: impl FnOnce(Event)) -> Option<Answer> {
    if allowed(&asking) {
        return None;
    }
    ask_with(asking, &[], tell)
}
fn kinds_for(app: &AppHandle, asking: &Asking<'_>) -> Vec<String> {
    match (asking.built_in, asking.thread.as_deref()) {
        (true, Some(thread)) => crate::state(app).grants.thread_kinds(app, thread),
        _ => Vec::new(),
    }
}
pub fn ask_with(asking: Asking<'_>, kinds: &[String], tell: impl FnOnce(Event)) -> Option<Answer> {
    if always_kept(kinds, &asking.key, asking.site.as_deref(), asking.category) {
        return None;
    }
    Some(ask_telling(asking, tell))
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
pub fn ask(app: &AppHandle, asking: Asking<'_>) -> Option<Answer> {
    let kinds = kinds_for(app, &asking);
    ask_with(asking, &kinds, told(app))
}
fn ask_telling(asking: Asking<'_>, tell: impl FnOnce(Event)) -> Answer {
    let mut all = held();
    if let Some(one) = all.iter().rev().find(|one| one.answers(&asking)) {
        match one.approval.answer {
            ApprovalAnswer::Pending => {
                return Answer::NeedsApproval {
                    approval: one.approval.id.clone(),
                    summary: one.approval.summary.clone(),
                };
            }
            ApprovalAnswer::Denied if one.at.elapsed() < SPEND_WITHIN => {
                return Answer::error(
                    crate::verbs::Code::Denied,
                    format!("the reader said no: {}", one.approval.summary),
                );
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
    let approval = {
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
        one.approval.clone()
    };
    tell(Event::Answered { approval: approval.clone() });
    Ok(approval)
}
pub fn status(agent: &str, id: &str) -> Option<Approval> {
    any(id).filter(|one| one.agent == agent)
}
pub fn any(id: &str) -> Option<Approval> {
    held().iter().find(|one| one.approval.id == id).map(|one| one.approval.clone())
}
pub fn pending(agent: Option<&str>) -> Vec<Approval> {
    held()
        .iter()
        .filter(|one| one.approval.answer == ApprovalAnswer::Pending)
        .filter(|one| agent.is_none_or(|agent| one.approval.agent == agent))
        .map(|one| one.approval.clone())
        .collect()
}
fn lapsed(over: impl Fn(&Held) -> bool) -> Vec<Approval> {
    held()
        .iter_mut()
        .filter(|one| one.approval.answer == ApprovalAnswer::Pending && over(one))
        .map(|one| {
            one.approval.answer = ApprovalAnswer::Expired;
            one.approval.clone()
        })
        .collect()
}
pub fn ended_in(thread: &str) -> Vec<Approval> {
    lapsed(|one| one.approval.thread.as_deref() == Some(thread))
}
pub fn expire(app: &AppHandle) {
    for approval in lapsed(|one| one.at.elapsed() >= EXPIRES) {
        told(app)(Event::Answered { approval });
    }
}
pub fn waiting_on(agent: &str, tab: &str, category: Category) -> Option<Approval> {
    held()
        .iter()
        .rev()
        .find(|one| {
            one.approval.agent == agent
                && one.approval.tab.as_deref() == Some(tab)
                && one.approval.category == category
        })
        .map(|one| one.approval.clone())
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::Caller;

    fn needs(grant: &Grant, key: &Key) -> Option<String> {
        let asking = Asking::of(grant, Category::Paying, "Pay".into(), key.clone());
        match unless_allowed_telling(asking, |_| {}) {
            Some(Answer::NeedsApproval { approval, .. }) => Some(approval),
            None => None,
            other => panic!("{other:?}"),
        }
    }
    fn allow(id: &str) {
        answer_telling(id, true, |_| {}, |_| {}).expect("answered");
    }
    #[test]
    fn an_allowed_question_lets_its_call_through_once() {
        let mine = Grant::own("allowing".into(), "Allowing");
        let asked = key("browser_click", &["a1", "e7"]);
        allow(&needs(&mine, &asked).expect("asked"));
        assert_eq!(needs(&mine, &asked), None);
        allow(&needs(&mine, &asked).expect("spent"));
        assert!(needs(&Grant::own("somebody".into(), "Somebody"), &asked).is_some());
        let threaded = Grant { thread: Some("thread-a".into()), ..mine.clone() };
        assert!(needs(&threaded, &asked).is_some());
        assert!(needs(&mine, &key("browser_click", &["a1", "e8"])).is_some());
    }
    #[test]
    fn a_call_is_asked_each_of_its_questions_once_and_its_answers_serve_no_other_call() {
        let caller = Caller::Agent(Box::new(Grant::own("two-questions".into(), "Two")));
        let made = |args: &str| {
            let mut asked = serde_json::json!({ "verb": "add_picture", "args": args });
            caller.sign(&mut asked).expect("signed")
        };
        let needs = |call: &Caller, about: &str| match call {
            Caller::Agent(grant) => needs(grant, &key(about, &[])),
            Caller::Reader => None,
        };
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
        let Caller::Agent(grant) = &fourth else { panic!("an agent") };
        grant.call.as_ref().expect("a call").acted();
        fourth.ended(&asking);
        assert!(needs(&made("a"), "press").is_some());
    }
    #[test]
    fn a_waiting_question_is_nobody_elses_to_read() {
        let id = needs(&Grant::own("reading".into(), "Reading"), &key("k", &[])).expect("asked");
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
    fn a_tools_question_is_told_answered_and_spent_once() {
        let mut grant = Grant::own("tools-agent".into(), "Tools");
        grant.thread = Some("thread-t".into());
        let asking = || {
            Asking::of(
                &grant,
                Category::Tools,
                "Use echo from Fake".into(),
                key("mcp__f__echo", &["1"]),
            )
        };
        let mut heard = Vec::new();
        let first = unless_allowed_telling(asking(), |event| heard.push(event));
        let Some(Answer::NeedsApproval { approval, .. }) = first else {
            panic!("asked nothing: {first:?}");
        };
        assert!(
            matches!(&heard[..], [Event::Asked { approval: one }] if one.category == Category::Tools && one.verb == "mcp__f__echo" && one.thread.as_deref() == Some("thread-t"))
        );
        assert!(
            matches!(unless_allowed_telling(asking(), |_| {}), Some(Answer::NeedsApproval { approval: again, .. }) if again == approval)
        );
        let said =
            answer_telling(&approval, true, |_| {}, |event| heard.push(event)).expect("answered");
        assert_eq!(said.answer, ApprovalAnswer::Allowed);
        assert!(matches!(heard.last(), Some(Event::Answered { .. })));
        assert!(unless_allowed_telling(asking(), |_| {}).is_none());
        assert!(
            matches!(unless_allowed_telling(asking(), |_| {}), Some(Answer::NeedsApproval { approval: fresh, .. }) if fresh != approval)
        );
    }
    #[test]
    fn a_shown_tab_opens_in_the_one_window_that_said_yes_or_else_the_host() {
        let grant = Grant::own("showing-agent".into(), "Showing");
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
        for answer in [ApprovalAnswer::Denied, ApprovalAnswer::Expired] {
            assert_eq!(showing(&told(Category::Showing, answer), Some("main"), host), None);
        }
        let paid = told(Category::Paying, ApprovalAnswer::Allowed);
        assert_eq!(showing(&paid, Some("main"), host), None);
    }
    #[test]
    fn a_thread_ended_lets_its_questions_lapse_and_no_other_threads() {
        let mut grant = Grant::own("ending-agent".into(), "Ending");
        grant.thread = Some("ending-x".into());
        let mine = unless_allowed_telling(
            Asking::of(&grant, Category::Writing, "Edit".into(), key("edit_note", &["a"])),
            |_| {},
        );
        grant.thread = Some("ending-y".into());
        let other = unless_allowed_telling(
            Asking::of(&grant, Category::Writing, "Edit".into(), key("edit_note", &["a"])),
            |_| {},
        );
        let (
            Some(Answer::NeedsApproval { approval: mine, .. }),
            Some(Answer::NeedsApproval { approval: other, .. }),
        ) = (mine, other)
        else {
            panic!("both asked");
        };
        let lapsed = ended_in("ending-x");
        assert_eq!(lapsed.iter().map(|one| one.id.as_str()).collect::<Vec<_>>(), [mine.as_str()]);
        assert_eq!(any(&mine).map(|one| one.answer), Some(ApprovalAnswer::Expired));
        assert_eq!(any(&other).map(|one| one.answer), Some(ApprovalAnswer::Pending));
        assert!(ended_in("ending-x").is_empty());
    }
    const EVERY: [Category; 15] = [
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
        Category::Pairing,
        Category::Tools,
    ];
    fn always_said(
        grant: &Grant,
        threads: &mut crate::grants::Threads,
        category: Category,
        key: Key,
        site: Option<&str>,
    ) {
        let asking = Asking {
            site: site.map(str::to_owned),
            ..Asking::of(grant, category, "Ask".into(), key)
        };
        let Some(Answer::NeedsApproval { approval, .. }) = ask_with(asking, &[], |_| {}) else {
            panic!("asked nothing");
        };
        answer_telling(
            &approval,
            true,
            |one| {
                if let Some((thread, kind)) = kind_in_thread(one) {
                    crate::grants::kept_kind(threads, thread, kind);
                }
            },
            |_| {},
        )
        .expect("answered");
    }
    fn asks(
        grant: &Grant,
        threads: &crate::grants::Threads,
        category: Category,
        key: Key,
        site: Option<&str>,
    ) -> bool {
        let kinds =
            grant.thread.as_deref().and_then(|one| threads.get(one)).cloned().unwrap_or_default();
        let asking = Asking {
            site: site.map(str::to_owned),
            ..Asking::of(grant, category, "Ask".into(), key)
        };
        ask_with(asking, &kinds, |_| {}).is_some()
    }
    #[test]
    fn an_always_kept_with_a_yes_lets_every_question_of_that_kind_in_the_thread_through_and_no_other(
    ) {
        let mut grant = Grant::own("kinds-agent".into(), "Kinds");
        grant.thread = Some("kinds-t".into());
        let mut threads = crate::grants::Threads::new();
        for category in EVERY {
            let verb = format!("verb_{category:?}").to_lowercase();
            always_said(&grant, &mut threads, category, key(&verb, &["first"]), None);
            let offered = ALWAYS_OFFERED.contains(&category);
            assert_eq!(
                asks(&grant, &threads, category, key(&verb, &["second"]), None),
                !offered,
                "{category:?}"
            );
        }
        always_said(
            &grant,
            &mut threads,
            Category::Showing,
            key("browser_show", &["a1"]),
            Some("a.example"),
        );
        assert!(!asks(
            &grant,
            &threads,
            Category::Showing,
            key("browser_show", &["a2"]),
            Some("a.example")
        ));
        assert!(asks(
            &grant,
            &threads,
            Category::Showing,
            key("browser_show", &["a2"]),
            Some("b.example")
        ));
        assert!(asks(&grant, &threads, Category::Paying, key("verb_writing", &["x"]), None));
        let mut other = grant.clone();
        other.thread = Some("kinds-other".into());
        assert!(asks(&other, &threads, Category::Writing, key("verb_writing", &["x"]), None));
    }
    #[test]
    fn a_category_never_offered_an_always_is_none_the_card_offers_it_for() {
        for unoffered in [Unoffered::Pairing, Unoffered::Takeover] {
            assert!(!ALWAYS_OFFERED.contains(&unoffered.into()), "{unoffered:?}");
        }
    }
    #[test]
    fn the_card_offers_always_for_the_very_categories_the_crate_keeps_it_for() {
        let page = include_str!("../../../../src/lib/ai-chat/src/chat/approvals.ts");
        let (_, list) = page.split_once("const EVERYDAY = new Set([").expect("EVERYDAY");
        let (list, _) = list.split_once("])").expect("its end");
        let mut offered: Vec<&str> = list.split('\'').skip(1).step_by(2).collect();
        let mut kept: Vec<String> = ALWAYS_OFFERED
            .iter()
            .map(|category| {
                serde_json::to_value(category).expect("a name").as_str().expect("text").to_owned()
            })
            .collect();
        offered.sort_unstable();
        kept.sort();
        assert_eq!(offered, kept);
    }
    #[test]
    fn an_always_is_kept_before_anyone_can_see_the_question_allowed() {
        let mut grant = Grant::own("order-agent".into(), "Order");
        grant.thread = Some("order-t".into());
        let asking = Asking::of(&grant, Category::Writing, "Edit".into(), key("edit_note", &["o"]));
        let Some(Answer::NeedsApproval { approval, .. }) = ask_with(asking, &[], |_| {}) else {
            panic!("asked nothing");
        };
        let mut kept = false;
        answer_telling(
            &approval,
            true,
            |_| {
                assert!(HELD.held_now().is_none());
                kept = true;
            },
            |_| {},
        )
        .expect("answered");
        assert!(kept);
    }
    #[test]
    fn an_always_is_handed_to_its_keeper_only_by_the_yes_that_answered_the_question() {
        let mut grant = Grant::own("always-agent".into(), "Always");
        grant.thread = Some("always-t".into());
        let ask = |about: &str| match ask_with(
            Asking::of(&grant, Category::Writing, "Edit".into(), key("edit_note", &[about])),
            &[],
            |_| {},
        ) {
            Some(Answer::NeedsApproval { approval, .. }) => approval,
            other => panic!("asked nothing: {other:?}"),
        };
        let mut kept = Vec::new();
        let no = ask("c");
        answer_telling(&no, false, |one| kept.push(one.id.clone()), |_| {}).expect("answered");
        let late =
            answer_telling(&no, true, |one| kept.push(one.id.clone()), |_| {}).expect("answered");
        assert_eq!(late.answer, ApprovalAnswer::Denied);
        let yes = ask("d");
        answer_telling(&yes, true, |_| {}, |_| {}).expect("answered");
        answer_telling(&yes, true, |one| kept.push(one.id.clone()), |_| {}).expect("answered");
        assert!(kept.is_empty());
        let alone = any(&yes).map(|one| Approval { thread: None, ..one }).expect("held");
        assert_eq!(kind_in_thread(&alone), None);
    }
}
