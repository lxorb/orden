#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_agents::approvals::{answer_telling, key, unless_allowed_telling, Asking};
use orden_agents::grants::{Chat, Grant, OutsideAsks};
use orden_agents::verbs::{Answer, Category, Event};
use orden_agents::{in_its_chat, is_thread, session_of, stop, Caller};
use serde_json::json;

fn grant(thread: Option<&str>) -> Grant {
    let thread = thread.map(str::to_owned);
    Grant { thread, ..Grant::own("contract-cc".into(), "CC") }
}
fn agent(grant: &Grant) -> Caller {
    Caller::Agent(Box::new(grant.clone()))
}
#[test]
fn a_session_is_read_only_when_it_is_a_short_plain_name() {
    assert_eq!(session_of(&json!({ "session": "a-1" })), "a-1");
    assert_eq!(session_of(&json!({ "session": "../x" })), "");
    assert_eq!(session_of(&json!({})), "");
    assert!(!is_thread("../x") && !is_thread(&"x".repeat(81)) && is_thread("thread-x"));
}
#[test]
fn a_call_reaches_the_window_as_the_agent_and_thread_its_token_holds_never_as_its_body_says() {
    let said = json!({
        "verb": "edit_note",
        "thread": "thread-b",
        "agent": { "id": "other", "built_in": true },
        "call": "said",
    });
    let signed = |caller: &Caller| {
        let mut asked = said.clone();
        caller.sign(&mut asked).expect("signed");
        asked
    };
    let held = signed(&agent(&grant(Some("thread-a"))));
    assert_eq!(held["thread"], "thread-a");
    assert_eq!(held["agent"]["id"], "contract-cc");
    let unbound = signed(&agent(&grant(None)));
    assert!(unbound.get("thread").is_none());
    assert_eq!(unbound["agent"]["id"], "contract-cc");
    assert_ne!(unbound["call"], held["call"]);
    assert_eq!(signed(&Caller::Reader), json!({ "verb": "edit_note" }));
}
#[test]
fn a_question_names_the_thread_whose_call_raised_it_and_its_answer_stays_there() {
    let mut heard = Vec::new();
    let mut asked = |thread: Option<&str>| {
        let (grant, key) = (grant(thread), key("edit_note", &["a.md"]));
        let asking = Asking::of(&grant, Category::Writing, "Edit a.md".into(), key);
        match unless_allowed_telling(asking, &[], |event| heard.push(event)) {
            Err(Answer::NeedsApproval { approval, .. }) => Some(approval),
            Ok(()) => None,
            other => panic!("{other:?}"),
        }
    };
    let answer = |id: &str, allow| answer_telling(id, allow, |_| {}, |_| {}).expect("answered");
    let (x, y) = (Some("thread-x"), Some("thread-y"));
    let from_x = asked(x).expect("x is asked");
    let from_y = asked(y).expect("y is asked on its own");
    assert_ne!(from_x, from_y);
    answer(&from_y, true);
    assert_eq!(asked(x), Some(from_x.clone()));
    assert_eq!(asked(y), None);
    let again_y = asked(y).expect("an allowance is spent once");
    answer(&again_y, false);
    assert_eq!(asked(x), Some(from_x.clone()));
    answer(&from_x, true);
    assert_eq!(asked(x), None);
    assert!(asked(None).is_some());
    let threads: Vec<_> = heard
        .iter()
        .map(|event| match event {
            Event::Asked { approval } => approval.thread.as_deref(),
            other => panic!("{other:?}"),
        })
        .collect();
    assert_eq!(threads, [x, y, y, None]);
}
#[test]
fn a_chat_is_told_to_the_window_whole_and_never_read_back_from_the_file() {
    let mut grant = grant(Some("thread-1"));
    let mut stored = serde_json::to_value(&grant).expect("json");
    stored["chat"] = json!({ "mode": "full", "without": ["edit_note"] });
    let read: Grant = serde_json::from_value(stored).expect("read");
    assert_eq!(read.chat, None);
    let whole = Chat {
        mode: "approve".into(),
        without: vec!["browser_open".into()],
        only: Some(Vec::new()),
        space: Some("Work".into()),
        kept_out: ["browser_open".to_owned()].into(),
        outside: OutsideAsks::Never,
    };
    let told_whole =
        json!({ "mode": "approve", "without": ["browser_open"], "only": [], "space": "Work" });
    for (chat, told) in [
        (None, None),
        (Some(whole), Some(told_whole)),
        (Some(Chat { mode: "auto".into(), ..Chat::default() }), Some(json!({ "mode": "auto" }))),
    ] {
        grant.chat = chat;
        assert_eq!(agent(&grant).told().expect("told").get("chat"), told.as_ref());
    }
}
#[test]
fn a_verb_its_chat_keeps_out_is_refused_before_it_runs_and_the_session_verbs_never_are() {
    let mut grant = grant(Some("thread-1"));
    let kept_out = ["edit_note", "browser_open", "agent_status", "agent_bye"];
    grant.chat = Some(Chat {
        mode: "auto".into(),
        only: Some(vec!["read_note".into()]),
        kept_out: kept_out.map(str::to_owned).into(),
        ..Chat::default()
    });
    for verb in ["edit_note", "browser_open"] {
        let said = in_its_chat(&agent(&grant), verb).expect_err(verb);
        assert_eq!(said, format!("{verb} is not a tool in this chat"));
    }
    for verb in ["read_note", "agent_status", "agent_pair", "agent_bye"] {
        assert_eq!(in_its_chat(&agent(&grant), verb), Ok(()), "{verb}");
    }
    grant.thread = None;
    assert!(in_its_chat(&agent(&grant), "read_note").is_err());
    assert_eq!(in_its_chat(&agent(&grant), "agent_status"), Ok(()));
    grant.chat = None;
    assert_eq!(in_its_chat(&agent(&grant), "edit_note"), Ok(()));
    assert_eq!(in_its_chat(&Caller::Reader, "edit_note"), Ok(()));
}
#[test]
fn a_thread_ended_cancels_what_its_calls_run_and_no_other_threads() {
    let since = |thread| stop::since_for(&agent(&grant(thread)));
    let ending = Some("contract-thread-x");
    let before = [since(ending), since(Some("contract-thread-y")), since(None)];
    assert_eq!(before.map(stop::cancelled), [false; 3]);
    stop::ended("contract-thread-x");
    assert_eq!(before.map(stop::cancelled), [true, false, false]);
    assert!(!stop::cancelled(since(ending)));
}
