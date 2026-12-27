use std::time::{Duration, Instant};

use orden_base::watched::Watched;
use orden_reminders::{notices, reminders};
use serde_json::json;
use tauri::AppHandle;

use crate::endpoint::Line;
use crate::grants::{Grant, Scope};
use crate::stop::{self, Since};
use crate::verbs::{bad, Answer, AskKind, AskReader, Code, Event, Question};
use crate::{shell, Caller};

const WAIT: u64 = 60_000;
const MOST_WAIT: u64 = 120_000;
const EXPIRES: Duration = Duration::from_secs(24 * 60 * 60);
const MOST_CHOICES: usize = 12;
const MOST_MESSAGE: usize = 2000;
const LONGEST_CHOICE: usize = 200;
const MOST_OPEN: usize = 5;
#[derive(Clone, Debug, PartialEq, Eq)]
enum Said {
    Nothing,
    Given(Option<String>),
    Ended,
}
struct Held {
    question: Question,
    page: Option<String>,
    at: Instant,
    said: Said,
    hearing: bool,
}
impl Held {
    fn open(&self) -> bool {
        self.said == Said::Nothing
    }
    fn asks(&self, question: &Question) -> bool {
        let same = Question { id: self.question.id.clone(), ..question.clone() };
        self.open() && !self.hearing && self.question == same
    }
    fn is(&self, id: &str, grant: &Grant) -> bool {
        self.question.id == id
            && self.question.agent == grant.id
            && self.question.thread == grant.thread
    }
}
static HELD: Watched<Vec<Held>> = Watched::new(Vec::new());
pub fn answer(
    app: &AppHandle,
    caller: &Caller,
    session: &str,
    asked: AskReader,
    since: Since,
) -> Answer {
    let Caller::Agent(grant) = caller else {
        return bad("the command line asks the reader nothing");
    };
    if !grant.holds(Scope::Ask) {
        return Answer::error(
            Code::NotGranted,
            "questions need the ask scope, which the reader grants in Settings > Agents",
        );
    }
    shell::heard(app, &grant.id, session, grant.lease.as_ref());
    let patience = Duration::from_millis(asked.wait_ms.unwrap_or(WAIT).clamp(1, MOST_WAIT));
    let stopped = || stop::cancelled(since) || stop::stopped_for(&grant.id);
    let id = match asked.id {
        Some(id) => heard_again(&id, grant).map(|()| id),
        None => match question(grant, asked) {
            Ok(notice) if notice.kind == AskKind::Notice => {
                show(app, &grant.name, &notice);
                return Answer::ok(json!({ "shown": true }));
            }
            Ok(question) => put(question, grant, stopped, |question| {
                shell::tell(app, Event::Questioned { question: question.clone() });
                show(app, &grant.name, question);
            }),
            Err(why) => Err(bad(why)),
        },
    };
    Answer::of(id.and_then(|id| heard(&id, grant, patience, stopped)))
}
fn question(grant: &Grant, asked: AskReader) -> Result<Question, String> {
    let kind = asked.kind.ok_or("say the kind: notice, choice or text")?;
    let message = asked.message.filter(|one| !one.is_empty()).ok_or("say the message")?;
    if message.chars().count() > MOST_MESSAGE {
        return Err(format!("a message is at most {MOST_MESSAGE} characters"));
    }
    let mut choices = asked.choices.unwrap_or_default();
    choices.retain(|one| kind == AskKind::Choice && !one.trim().is_empty());
    if kind == AskKind::Choice && !(1..=MOST_CHOICES).contains(&choices.len()) {
        return Err(format!("a choice offers 1 to {MOST_CHOICES} choices"));
    }
    if choices.iter().chain(&asked.placeholder).any(|one| one.chars().count() > LONGEST_CHOICE) {
        return Err(format!("a choice or placeholder is at most {LONGEST_CHOICE} characters"));
    }
    Ok(Question {
        id: format!("ask_{}", reminders::fresh_nonce()),
        agent: grant.id.clone(),
        thread: grant.thread.clone(),
        kind,
        message,
        choices,
        placeholder: asked.placeholder,
    })
}
fn put(
    question: Question,
    grant: &Grant,
    stopped: impl Fn() -> bool,
    tell: impl Fn(&Question),
) -> Result<String, Answer> {
    HELD.change(|all| {
        if stopped() {
            return Err(Answer::error(Code::Stopped, "the reader pressed the stop"));
        }
        if let Some(one) = all.iter_mut().find(|one| one.asks(&question)) {
            one.hearing = true;
            return Ok(one.question.id.clone());
        }
        let (agent, thread) = (&question.agent, &question.thread);
        let theirs = |one: &&Held| one.question.agent == *agent && one.question.thread == *thread;
        if all.iter().filter(theirs).filter(|one| one.open()).count() >= MOST_OPEN {
            return Err(bad(format!(
                "the reader has {MOST_OPEN} of your questions open: ask about one by its id first"
            )));
        }
        tell(&question);
        let id = question.id.clone();
        let page = grant.page.clone();
        all.push(Held { question, page, at: Instant::now(), said: Said::Nothing, hearing: true });
        Ok(id)
    })
}
fn heard_again(id: &str, grant: &Grant) -> Result<(), Answer> {
    HELD.change(|all| {
        let one = all.iter_mut().find(|one| one.is(id, grant));
        let one = one.ok_or_else(|| bad(format!("there is no question {id}")))?;
        if one.hearing {
            return Err(bad(format!(
                "another call of yours waits for the answer to question {id}: ask one of your own"
            )));
        }
        one.hearing = true;
        Ok(())
    })
}
fn heard(
    id: &str,
    grant: &Grant,
    patience: Duration,
    stopped: impl Fn() -> bool,
) -> Result<Answer, Answer> {
    let gone = || grant.line.as_ref().is_some_and(Line::gone);
    if let Some(line) = &grant.line {
        line.watch(|| HELD.change(|_| ()));
    }
    HELD.until(patience, |all| gone() || !all.iter().any(|one| one.is(id, grant) && one.open()));
    let said = HELD.change(|all| {
        let at = all.iter().position(|one| one.is(id, grant))?;
        all[at].hearing = false;
        let kept = all[at].open() || all[at].said != Said::Ended && gone();
        Some(if kept { all[at].said.clone() } else { all.remove(at).said })
    });
    match said {
        Some(Said::Nothing) => Ok(Answer::ok(json!({ "id": id, "waiting": true }))),
        Some(Said::Given(Some(answer))) => Ok(Answer::ok(json!({ "id": id, "answer": answer }))),
        Some(Said::Ended) if stopped() => Err(Answer::error(
            Code::Stopped,
            format!("the reader pressed the stop: question {id} was put away"),
        )),
        _ => Ok(Answer::ok(json!({ "id": id, "dismissed": true }))),
    }
}
fn settle(which: impl Fn(&Held) -> bool, said: &Said) -> Vec<String> {
    HELD.change(|all| {
        let mut settled = Vec::new();
        for one in all.iter_mut().filter(|one| one.open() && which(one)) {
            one.said = said.clone();
            settled.push(one.question.id.clone());
        }
        all.retain(|one| one.hearing || one.said != Said::Ended);
        settled
    })
}
fn settled(app: &AppHandle, which: impl Fn(&Held) -> bool, said: &Said) -> bool {
    let ids = settle(which, said);
    for id in &ids {
        shell::tell(app, Event::Settled { id: id.clone() });
        notices::clear(app, id);
    }
    !ids.is_empty()
}
fn show(app: &AppHandle, name: &str, asked: &Question) {
    let window = orden_base::labels::host(app).map(|one| one.label().to_owned());
    let question = (asked.kind != AskKind::Notice).then_some(&asked.id);
    let reply = (asked.kind == AskKind::Text).then(|| notices::Reply {
        placeholder: asked.placeholder.clone().unwrap_or_default(),
        send: "Send".to_owned(),
    });
    let _ = notices::show(
        app,
        &window.unwrap_or_default(),
        notices::Notice {
            tag: asked.id.clone(),
            title: name.to_owned(),
            body: asked.message.clone(),
            from: String::new(),
            silent: false,
            lead: json!({ "to": "agent", "agent": asked.agent, "question": question }).to_string(),
            reply,
        },
    );
}
#[tauri::command(async)]
pub fn agents_reply(app: AppHandle, id: String, answer: Option<String>) -> bool {
    settled(&app, |one| one.question.id == id, &Said::Given(answer))
}
pub fn open() -> Vec<Question> {
    HELD.seen().iter().filter(|one| one.open()).map(|one| one.question.clone()).collect()
}
fn end(app: &AppHandle, over: impl Fn(&Held) -> bool) {
    settled(app, over, &Said::Ended);
}
pub fn end_all(app: &AppHandle, agent: Option<&str>) {
    end(app, |one| agent.is_none_or(|agent| one.question.agent == agent));
}
pub fn end_thread(app: &AppHandle, thread: &str) {
    end(app, |one| one.question.thread.as_deref() == Some(thread));
}
fn of_page(label: &str) -> impl Fn(&Held) -> bool + '_ {
    move |one| one.page.as_deref() == Some(label)
}
pub fn page_gone(app: &AppHandle, label: &str) {
    end(app, of_page(label));
}
pub fn keep_only(app: &AppHandle, connected: &[String]) {
    end(app, |one| one.page.is_none() && !connected.contains(&one.question.agent));
}
pub fn expire(app: &AppHandle) {
    let old = |one: &Held| one.at.elapsed() >= EXPIRES;
    end(app, old);
    HELD.change(|all| all.retain(|one| one.hearing || !old(one)));
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::endpoint::Connection;
    use serde_json::Value;
    use std::cell::RefCell;
    use std::net::{Ipv4Addr, TcpListener, TcpStream};

    const NOW: Duration = Duration::ZERO;
    const LONG: Duration = Duration::from_secs(20);
    fn grant(id: &str, page: Option<&str>) -> Grant {
        let (thread, page) = (page.map(|_| "thread-q".to_owned()), page.map(str::to_owned));
        Grant { thread, page, ..Grant::own(id.into(), id) }
    }
    fn asking(grant: &Grant, more: Value) -> Result<Question, String> {
        question(grant, serde_json::from_value(more).expect("the arguments"))
    }
    fn asked(grant: &Grant, message: &str) -> Result<String, Answer> {
        let one = asking(grant, json!({ "kind": "text", "message": message })).expect("a question");
        put(one, grant, || false, |_| {})
    }
    fn said(id: &str, grant: &Grant, patience: Duration) -> Value {
        match heard(id, grant, patience, || false) {
            Ok(Answer::Ok { result, .. }) => result,
            other => panic!("{other:?}"),
        }
    }
    fn again(id: &str, grant: &Grant) -> Option<Value> {
        heard_again(id, grant).ok().map(|()| said(id, grant, NOW))
    }
    fn given(id: &str, answer: &str) -> bool {
        !settle(|one| one.question.id == id, &Said::Given(Some(answer.into()))).is_empty()
    }
    #[test]
    fn an_answer_waits_for_the_agent_that_asked_and_is_the_first_one_given() {
        let mine = grant("asking", None);
        let id = asked(&mine, "Name?").expect("asked");
        assert_eq!(said(&id, &mine, NOW), json!({ "id": id, "waiting": true }));
        assert!(given(&id, "Ada"));
        assert!(!given(&id, "Grace"));
        assert!(again(&id, &grant("another", None)).is_none());
        assert!(again(&id, &grant("asking", Some("main"))).is_none());
        assert_eq!(again(&id, &mine), Some(json!({ "id": id, "answer": "Ada" })));
        assert_eq!(again(&id, &mine), None);
    }
    #[test]
    fn one_asked_again_is_the_same_question_only_while_open_with_nobody_waiting_for_it() {
        let mine = grant("again", None);
        let told = RefCell::new(Vec::new());
        let ask = || {
            let one = asking(&mine, json!({ "kind": "text", "message": "Go on?" }));
            let tell = |one: &Question| told.borrow_mut().push(one.id.clone());
            put(one.expect("a question"), &mine, || false, tell).expect("asked")
        };
        let first = ask();
        let beside = ask();
        assert_ne!(beside, first);
        assert_eq!(said(&first, &mine, NOW)["waiting"], true);
        assert_eq!(ask(), first);
        assert!(heard_again(&first, &mine).is_err());
        assert_eq!(said(&first, &mine, NOW)["waiting"], true);
        assert!(given(&first, "Yes"));
        let new = ask();
        assert_ne!(new, first);
        assert_eq!(said(&beside, &mine, NOW)["waiting"], true);
        assert_eq!(again(&first, &mine).expect("kept")["answer"], "Yes");
        assert_eq!(*told.borrow(), [first, beside, new]);
    }
    #[test]
    fn a_client_that_hung_up_waits_no_more_takes_no_answer_and_asks_on_when_it_is_back() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("a port");
        let client = TcpStream::connect(listener.local_addr().expect("its address"));
        let served = Connection::over(listener.accept().expect("the client").0);
        let back = grant("hung-up", None);
        let was = Grant { line: Some(served.line()), ..back.clone() };
        let id = asked(&was, "Go?").expect("asked");
        let waiting = {
            let (id, was) = (id.clone(), was.clone());
            orden_base::lane::beside(move || heard(&id, &was, LONG, || false).is_ok())
        };
        let began = Instant::now();
        drop(client);
        assert!(waiting.join() && began.elapsed() < LONG);
        assert_eq!(asked(&back, "Go?").expect("asked"), id);
        assert_eq!(said(&id, &back, NOW)["waiting"], true);
        assert!(given(&id, "Yes"));
        again(&id, &was);
        assert_eq!(again(&id, &back).expect("kept")["answer"], "Yes");
    }
    #[test]
    fn a_page_that_goes_ends_the_questions_of_its_own_turns_and_no_agents_outside() {
        let (outside, inside) = (grant("outside", None), grant("inside", Some("orden-7")));
        let theirs = asked(&outside, "Where?").expect("asked");
        let own = asked(&inside, "Where?").expect("asked");
        said(&own, &inside, NOW);
        assert_eq!(settle(of_page("orden-7"), &Said::Ended), [own.as_str()]);
        assert!(!given(&own, "late"));
        assert!(again(&own, &inside).is_none());
        assert!(given(&theirs, "Here"));
        assert_eq!(said(&theirs, &outside, NOW)["answer"], "Here");
    }
    #[test]
    fn a_stop_ends_the_wait_and_none_is_put_after_it() {
        let mine = grant("stopping", None);
        let id = asked(&mine, "Deploy?").expect("asked");
        let waiting = {
            let (id, mine) = (id.clone(), mine.clone());
            orden_base::lane::beside(move || heard(&id, &mine, EXPIRES, || true))
        };
        settle(|one| one.question.id == id, &Said::Ended);
        let stopped = |said| matches!(said, Err(Answer::Error { code: Code::Stopped, .. }));
        assert!(stopped(waiting.join()));
        let late = asking(&mine, json!({ "kind": "text", "message": "Late?" })).expect("one");
        assert!(put(late, &mine, || true, |_| panic!("told")).is_err());
    }
    #[test]
    fn an_agent_has_five_open_at_most_and_each_within_its_limits() {
        let mine = grant("limits", None);
        for one in 0..5 {
            asked(&mine, &format!("{one}?")).expect("asked");
        }
        assert!(asked(&mine, "5?").is_err());
        assert!(asked(&grant("limits", Some("main")), "5?").is_ok());
        let long = |many: usize| "x".repeat(many);
        let refused = |more: Value| asking(&mine, more).is_err();
        assert!(refused(json!({ "kind": "choice", "message": "Which?", "choices": [" "] })));
        assert!(refused(json!({ "kind": "choice", "message": "?", "choices": vec!["a"; 13] })));
        assert!(refused(json!({ "kind": "choice", "message": "?", "choices": [long(201)] })));
        assert!(refused(json!({ "kind": "text", "message": "?", "placeholder": long(201) })));
        assert!(refused(json!({ "kind": "text", "message": long(2001) })));
        assert!(refused(json!({ "kind": "text" })));
        assert!(refused(json!({ "message": "?" })));
    }
}
