use orden_base::Held as _;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter as _};

use crate::grants::Grant;
use crate::verbs::{Answer, Approval, ApprovalAnswer, Category, Event, EVENT};
use orden_base::letters::spelled_out;

const EXPIRES: Duration = Duration::from_secs(24 * 60 * 60);
const SPEND_WITHIN: Duration = Duration::from_secs(10 * 60);
struct Held {
    approval: Approval,
    key: String,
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
fn always_kept(kinds: &[String], key: &str, site: Option<&str>, category: Category) -> bool {
    ALWAYS_OFFERED.contains(&category) && kinds.contains(&kind_of(verb_of(key), site))
}
pub fn key(verb: &str, tab: Option<&str>, element: Option<&str>) -> String {
    format!("{verb}:{}:{}", tab.unwrap_or_default(), element.unwrap_or_default())
}
pub fn on_page(key: &str, url: &str, element: &str) -> String {
    let host = crate::policy::host_of(url).unwrap_or_default();
    let element = element.split_whitespace().collect::<Vec<_>>().join(" ");
    format!("{key}:{host}:{element}")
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
    let mut all = held();
    let found =
        all.iter_mut().find(|one| one.answers(asking) && one.spendable(asking.call.as_ref()));
    match found {
        Some(one) => {
            one.spent = Spent::By(asking.call.clone());
            true
        }
        None => false,
    }
}
pub struct Asking<'a> {
    pub built_in: bool,
    pub agent: &'a str,
    pub name: &'a str,
    pub category: Category,
    pub summary: String,
    pub site: Option<String>,
    pub tab: Option<String>,
    pub key: String,
    pub thread: Option<String>,
    pub call: Option<Call>,
}
impl<'a> Asking<'a> {
    pub fn of(grant: &'a Grant, category: Category, summary: String, key: String) -> Self {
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
    move |event| {
        let _ = app.emit(EVENT, event);
    }
}
pub fn granted(app: &AppHandle, asking: Asking<'_>, answer: ApprovalAnswer) -> Approval {
    let approval = Approval {
        id: format!("q{}", NEXT.fetch_add(1, Ordering::Relaxed)),
        agent: asking.agent.to_string(),
        name: spelled_out(asking.name),
        category: asking.category,
        summary: spelled_out(&asking.summary),
        site: asking.site,
        tab: asking.tab,
        verb: verb_of(&asking.key).to_owned(),
        thread: asking.thread.clone(),
        asked: orden_base::clock::now(),
        answer,
    };
    held().push(Held {
        approval: approval.clone(),
        key: asking.key,
        at: Instant::now(),
        spent: Spent::By(None),
    });
    let _ = app.emit(EVENT, Event::Answered { approval: approval.clone() });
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
    let approval = Approval {
        id: format!("q{}", NEXT.fetch_add(1, Ordering::Relaxed)),
        agent: asking.agent.to_string(),
        name: spelled_out(asking.name),
        category: asking.category,
        summary: spelled_out(&asking.summary),
        site: asking.site,
        tab: asking.tab,
        verb: verb_of(&asking.key).to_owned(),
        thread: asking.thread.clone(),
        asked: orden_base::clock::now(),
        answer: ApprovalAnswer::Pending,
    };
    all.push(Held {
        approval: approval.clone(),
        key: asking.key,
        at: Instant::now(),
        spent: Spent::No,
    });
    drop(all);
    tell(Event::Asked { approval: approval.clone() });
    Answer::NeedsApproval { approval: approval.id, summary: approval.summary }
}
fn verb_of(key: &str) -> &str {
    key.split(':').next().unwrap_or_default()
}
pub fn answer(
    app: &AppHandle,
    id: &str,
    allow: bool,
    keep: impl FnOnce(&Approval),
) -> Result<Approval, String> {
    answer_telling(id, allow, keep, told(app))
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
    held()
        .iter()
        .find(|one| one.approval.id == id && one.approval.agent == agent)
        .map(|one| one.approval.clone())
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
pub fn ended_in(thread: &str) -> Vec<Approval> {
    held()
        .iter_mut()
        .filter(|one| {
            one.approval.answer == ApprovalAnswer::Pending
                && one.approval.thread.as_deref() == Some(thread)
        })
        .map(|one| {
            one.approval.answer = ApprovalAnswer::Expired;
            one.approval.clone()
        })
        .collect()
}
pub fn expire(app: &AppHandle) {
    let expired: Vec<Approval> = held()
        .iter_mut()
        .filter(|one| one.approval.answer == ApprovalAnswer::Pending && one.at.elapsed() >= EXPIRES)
        .map(|one| {
            one.approval.answer = ApprovalAnswer::Expired;
            one.approval.clone()
        })
        .collect();
    for approval in expired {
        let _ = app.emit(EVENT, Event::Answered { approval });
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

    fn needs(grant: &Grant, key: &str) -> Option<String> {
        let asking = Asking::of(grant, Category::Paying, "Pay".into(), key.into());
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
        let key = key("browser_click", Some("a1"), Some("e7"));
        allow(&needs(&mine, &key).expect("asked"));
        assert_eq!(needs(&mine, &key), None);
        allow(&needs(&mine, &key).expect("spent"));
        assert!(needs(&Grant::own("somebody".into(), "Somebody"), &key).is_some());
        let threaded = Grant { thread: Some("thread-a".into()), ..mine.clone() };
        assert!(needs(&threaded, &key).is_some());
        assert!(needs(&mine, "browser_click:a1:e8").is_some());
    }
    #[test]
    fn a_call_is_asked_each_of_its_questions_once_and_its_answers_serve_no_other_call() {
        let caller = Caller::Agent(Box::new(Grant::own("two-questions".into(), "Two")));
        let made = |args: &str| {
            let mut asked = serde_json::json!({ "verb": "add_picture", "args": args });
            caller.sign(&mut asked).expect("signed")
        };
        let needs = |call: &Caller, key: &str| match call {
            Caller::Agent(grant) => needs(grant, key),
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
        let id = needs(&Grant::own("reading".into(), "Reading"), "k").expect("asked");
        assert!(status("reading", &id).is_some());
        assert!(status("other", &id).is_none());
        assert!(pending(Some("reading")).iter().any(|one| one.id == id));
    }
    #[test]
    fn a_question_names_the_verb_that_asked() {
        assert_eq!(verb_of("browser_click:a1:e7"), "browser_click");
        assert_eq!(verb_of(r#"edit_note:{"path":"a.md"}"#), "edit_note");
        assert_eq!(verb_of(""), "");
    }
    #[test]
    fn an_allowance_is_for_the_site_and_the_element_it_was_asked_about() {
        let asked = on_page("browser_press:a1:Enter", "http://localhost:9/pay", "Pay now");
        assert_ne!(asked, on_page("browser_press:a1:Enter", "http://127.0.0.1:9/pay", "Pay now"));
        assert_ne!(
            asked,
            on_page("browser_press:a1:Enter", "http://localhost:9/pay", "Delete account")
        );
        assert_eq!(
            asked,
            on_page("browser_press:a1:Enter", "http://localhost:9/other", "Pay  now")
        );
        assert_eq!(verb_of(&asked), "browser_press");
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
                "mcp__f__echo:1".into(),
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
    fn a_thread_ended_lets_its_questions_lapse_and_no_other_threads() {
        let mut grant = Grant::own("ending-agent".into(), "Ending");
        grant.thread = Some("ending-x".into());
        let mine = unless_allowed_telling(
            Asking::of(&grant, Category::Writing, "Edit".into(), "edit_note:a".into()),
            |_| {},
        );
        grant.thread = Some("ending-y".into());
        let other = unless_allowed_telling(
            Asking::of(&grant, Category::Writing, "Edit".into(), "edit_note:a".into()),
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
        key: &str,
        site: Option<&str>,
    ) {
        let asking = Asking {
            site: site.map(str::to_owned),
            ..Asking::of(grant, category, "Ask".into(), key.into())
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
        key: &str,
        site: Option<&str>,
    ) -> bool {
        let kinds =
            grant.thread.as_deref().and_then(|one| threads.get(one)).cloned().unwrap_or_default();
        let asking = Asking {
            site: site.map(str::to_owned),
            ..Asking::of(grant, category, "Ask".into(), key.into())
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
            always_said(&grant, &mut threads, category, &format!("{verb}:first"), None);
            let offered = ALWAYS_OFFERED.contains(&category);
            assert_eq!(
                asks(&grant, &threads, category, &format!("{verb}:second"), None),
                !offered,
                "{category:?}"
            );
        }
        always_said(&grant, &mut threads, Category::Showing, "browser_show:a1:", Some("a.example"));
        assert!(!asks(&grant, &threads, Category::Showing, "browser_show:a2:", Some("a.example")));
        assert!(asks(&grant, &threads, Category::Showing, "browser_show:a2:", Some("b.example")));
        assert!(asks(&grant, &threads, Category::Paying, "verb_writing:x", None));
        let mut other = grant.clone();
        other.thread = Some("kinds-other".into());
        assert!(asks(&other, &threads, Category::Writing, "verb_writing:x", None));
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
        let asking = Asking::of(&grant, Category::Writing, "Edit".into(), "edit_note:o".into());
        let Some(Answer::NeedsApproval { approval, .. }) = ask_with(asking, &[], |_| {}) else {
            panic!("asked nothing");
        };
        let mut kept = false;
        answer_telling(
            &approval,
            true,
            |_| {
                assert!(HELD.try_lock().is_err());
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
        let ask = |key: &str| match ask_with(
            Asking::of(&grant, Category::Writing, "Edit".into(), key.into()),
            &[],
            |_| {},
        ) {
            Some(Answer::NeedsApproval { approval, .. }) => approval,
            other => panic!("asked nothing: {other:?}"),
        };
        let mut kept = Vec::new();
        let no = ask("edit_note:c");
        answer_telling(&no, false, |one| kept.push(one.id.clone()), |_| {}).expect("answered");
        let late =
            answer_telling(&no, true, |one| kept.push(one.id.clone()), |_| {}).expect("answered");
        assert_eq!(late.answer, ApprovalAnswer::Denied);
        let yes = ask("edit_note:d");
        answer_telling(&yes, true, |_| {}, |_| {}).expect("answered");
        answer_telling(&yes, true, |one| kept.push(one.id.clone()), |_| {}).expect("answered");
        assert!(kept.is_empty());
        let alone = any(&yes).map(|one| Approval { thread: None, ..one }).expect("held");
        assert_eq!(kind_in_thread(&alone), None);
    }
    #[test]
    fn a_key_names_the_verb_the_tab_and_the_element() {
        assert_eq!(key("browser_click", Some("a1"), Some("e7")), "browser_click:a1:e7");
        assert_eq!(key("browser_show", Some("a1"), None), "browser_show:a1:");
    }
}
