#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_agents::approvals::{
    answer_telling, ask_with, key, kind_of, unless_allowed_telling, Asking,
};
use orden_agents::grants::{kept_kind, Chat, Grant, Scope, Threads};
use orden_agents::verbs::{Answer, ApprovalAnswer, Category, Event};
use orden_agents::{is_thread, may_ask_the_window, session_of, Caller};

#[test]
fn a_session_is_read_only_when_it_is_a_short_plain_name() {
    assert_eq!(session_of(&serde_json::json!({ "session": "a-1" })), "a-1");
    assert_eq!(session_of(&serde_json::json!({ "session": "../x" })), "");
    assert_eq!(session_of(&serde_json::json!({})), "");
}
#[test]
fn an_agent_asks_the_window_only_for_what_it_was_granted() {
    let mut grant = Grant::own("a".into(), "A");
    grant.scopes.retain(|one| *one != Scope::NotesWrite);
    let agent = Caller::Agent(Box::new(grant));
    assert!(may_ask_the_window(&agent, "read_note").is_ok());
    assert!(may_ask_the_window(&agent, "edit_note").is_err());
    assert!(may_ask_the_window(&Caller::Reader, "edit_note").is_ok());
}
fn in_thread(thread: &str) -> Grant {
    Grant { thread: Some(thread.into()), ..Grant::own("contract-cc".into(), "CC") }
}
#[test]
fn a_call_reaches_the_window_as_the_agent_and_thread_its_token_holds_never_as_its_body_says() {
    let said = serde_json::json!({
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
    let held = signed(&Caller::Agent(Box::new(in_thread("thread-a"))));
    assert_eq!(held["thread"], "thread-a");
    assert_eq!(held["agent"]["id"], "contract-cc");
    let unbound = signed(&Caller::Agent(Box::new(Grant::own("contract-cc".into(), "CC"))));
    assert!(unbound.get("thread").is_none());
    assert_eq!(unbound["agent"]["id"], "contract-cc");
    assert_ne!(unbound["call"], held["call"]);
    let reader = signed(&Caller::Reader);
    assert!(["thread", "agent", "call"].iter().all(|name| reader.get(name).is_none()));
    assert_eq!(reader["verb"], "edit_note");
}
fn asked(grant: &Grant, heard: &mut Vec<Event>) -> Option<String> {
    let asking =
        Asking::of(grant, Category::Writing, "Edit a.md".into(), key("edit_note", &["a.md"]));
    match unless_allowed_telling(asking, |event| heard.push(event)) {
        Some(Answer::NeedsApproval { approval, .. }) => Some(approval),
        Some(other) => panic!("{other:?}"),
        None => None,
    }
}
#[test]
fn a_question_names_the_thread_whose_call_raised_it_and_its_answer_stays_there() {
    let (x, y) = (in_thread("thread-x"), in_thread("thread-y"));
    assert_eq!(x.thread.as_deref(), Some("thread-x"));
    let mut heard = Vec::new();
    let from_x = asked(&x, &mut heard).expect("x is asked");
    assert!(
        matches!(&heard[..], [Event::Asked { approval }] if approval.thread.as_deref() == Some("thread-x"))
    );
    let from_y = asked(&y, &mut heard).expect("y is asked on its own");
    assert_ne!(from_x, from_y);
    answer_telling(&from_y, true, |_| {}, |_| {}).expect("answered");
    assert_eq!(asked(&x, &mut heard), Some(from_x.clone()));
    assert_eq!(asked(&y, &mut heard), None);
    let again_y = asked(&y, &mut heard).expect("an allowance is spent once");
    answer_telling(&again_y, false, |_| {}, |_| {}).expect("answered");
    assert_eq!(asked(&x, &mut heard), Some(from_x.clone()));
    answer_telling(&from_x, true, |_| {}, |_| {}).expect("answered");
    assert_eq!(asked(&x, &mut heard), None);
    let bare = Grant::own("contract-cc".into(), "CC");
    assert!(asked(&bare, &mut heard).is_some());
    assert!(!is_thread("../x") && !is_thread(&"x".repeat(81)) && is_thread("thread-x"));
}
#[test]
fn an_always_in_a_thread_covers_every_call_of_its_kind_in_that_thread_and_no_other() {
    let (x, y) = (in_thread("always-x"), in_thread("always-y"));
    let mut heard = Vec::new();
    let first = asked(&x, &mut heard).expect("x is asked");
    let mut threads = Threads::new();
    answer_telling(
        &first,
        true,
        |one| {
            kept_kind(
                &mut threads,
                one.thread.as_deref().expect("a thread"),
                kind_of(&one.verb, one.site.as_deref()),
            );
        },
        |_| {},
    )
    .expect("answered");
    let again = |grant: &Grant| {
        let kinds =
            threads.get(grant.thread.as_deref().unwrap_or_default()).cloned().unwrap_or_default();
        ask_with(
            Asking::of(grant, Category::Writing, "Edit".into(), key("edit_note", &["b.md"])),
            &kinds,
            |_| {},
        )
        .is_some()
    };
    assert!(!again(&x));
    assert!(again(&y));
}
#[test]
fn a_question_keeps_its_first_answer_and_a_later_one_changes_nothing_and_tells_nothing() {
    let grant = Grant::own("contract-once".into(), "Once");
    let mut heard = Vec::new();
    let id = asked(&grant, &mut heard).expect("asked");
    heard.clear();
    let first = answer_telling(&id, true, |_| {}, |event| heard.push(event)).expect("answered");
    assert_eq!(first.answer, ApprovalAnswer::Allowed);
    assert_eq!(heard.len(), 1);
    let again =
        answer_telling(&id, false, |_| {}, |event| heard.push(event)).expect("answered again");
    assert_eq!(again.answer, ApprovalAnswer::Allowed);
    assert_eq!(heard.len(), 1);
}
#[test]
fn an_agent_path_on_another_computer_is_refused_by_its_words_alone() {
    for far in [r"\\host\share\a.md", "//host/share/a.md", r"\\?\UNC\host\share", r"\\.\pipe\x"] {
        assert!(orden_agents::files::under_home(far, None).is_err(), "{far}");
    }
    assert!(orden_agents::files::on_this_computer(r"\\?\C:\a.md").is_ok());
}
#[test]
fn a_chat_is_told_to_the_window_whole_and_never_read_back_from_the_file() {
    let mut grant = Grant::own("contract-chat".into(), "Chat");
    let mut stored = serde_json::to_value(&grant).expect("json");
    stored["chat"] = serde_json::json!({ "mode": "full", "without": ["edit_note"] });
    let read: Grant = serde_json::from_value(stored).expect("read");
    assert_eq!(read.chat, None);
    let told = Caller::Agent(Box::new(grant.clone())).told().expect("told");
    assert!(told.get("chat").is_none() && told.get("chat_mode").is_none());
    grant.chat = Some(Chat {
        mode: "plan".into(),
        without: vec!["browser_open".into()],
        only: Some(Vec::new()),
        space: Some("Work".into()),
        kept_out: ["browser_open".to_owned()].into(),
    });
    let told = Caller::Agent(Box::new(grant.clone())).told().expect("told");
    assert_eq!(
        told["chat"],
        serde_json::json!({ "mode": "plan", "without": ["browser_open"], "only": [], "space": "Work" })
    );
    let threaded =
        Caller::Agent(Box::new(Grant { thread: Some("thread-1".into()), ..grant.clone() }));
    assert_eq!(threaded.told().expect("told")["chat"], told["chat"]);
    grant.chat = Some(Chat { mode: "auto".into(), ..Chat::default() });
    let told = Caller::Agent(Box::new(grant)).told().expect("told");
    assert_eq!(told["chat"], serde_json::json!({ "mode": "auto" }));
}
#[test]
fn a_verb_its_chat_keeps_out_is_refused_before_it_runs_and_the_session_verbs_never_are() {
    let mut grant = Grant::own("contract-kept".into(), "Kept");
    grant.thread = Some("thread-1".into());
    grant.chat = Some(Chat {
        mode: "auto".into(),
        only: Some(vec!["read_note".into()]),
        kept_out: ["edit_note", "browser_open", "agent_status", "agent_bye"]
            .into_iter()
            .map(str::to_owned)
            .collect(),
        ..Chat::default()
    });
    let caller = Caller::Agent(Box::new(grant.clone()));
    for verb in ["edit_note", "browser_open"] {
        let said = orden_agents::in_its_chat(&caller, verb).expect_err(verb);
        assert_eq!(said, format!("{verb} is not a tool in this chat"));
    }
    for verb in ["read_note", "agent_status", "agent_pair", "agent_bye"] {
        assert!(orden_agents::in_its_chat(&caller, verb).is_ok(), "{verb}");
    }
    grant.thread = None;
    let of_no_chat = Caller::Agent(Box::new(grant.clone()));
    assert!(orden_agents::in_its_chat(&of_no_chat, "read_note").is_err());
    assert!(orden_agents::in_its_chat(&of_no_chat, "agent_status").is_ok());
    grant.chat = None;
    assert!(orden_agents::in_its_chat(&Caller::Agent(Box::new(grant)), "edit_note").is_ok());
    assert!(orden_agents::in_its_chat(&Caller::Reader, "edit_note").is_ok());
}
#[test]
fn a_thread_ended_cancels_what_its_calls_run_and_no_other_threads() {
    let caller = |thread: Option<&str>| {
        Caller::Agent(Box::new(Grant {
            thread: thread.map(str::to_owned),
            ..Grant::own("contract-ending".into(), "Ending")
        }))
    };
    let mine = orden_agents::stop::since_for(&caller(Some("contract-thread-x")));
    let other = orden_agents::stop::since_for(&caller(Some("contract-thread-y")));
    let bare = orden_agents::stop::since_for(&caller(None));
    assert!(!orden_agents::stop::cancelled(mine));
    orden_agents::stop::ended("contract-thread-x");
    assert!(orden_agents::stop::cancelled(mine));
    assert!(!orden_agents::stop::cancelled(other));
    assert!(!orden_agents::stop::cancelled(bare));
    let after = orden_agents::stop::since_for(&caller(Some("contract-thread-x")));
    assert!(!orden_agents::stop::cancelled(after));
}
