#![cfg(not(any(target_os = "android", target_os = "ios")))]
use std::sync::Mutex;

use orden_agents::Host;
use orden_ai::ai_agent::{lent_as, Chat, Mode};
use orden_ai::ai_cli::Tool;
use orden_base::Held as _;

#[test]
fn each_tool_goes_by_the_page_s_name_for_it_and_is_run_by_its_own_command() {
    for (name, command) in [("claude-code", "claude"), ("codex", "codex"), ("gemini-cli", "gemini")]
    {
        let tool: Tool = serde_json::from_value(name.into()).expect(name);
        assert_eq!(tool.command(), command);
    }
}
#[test]
fn an_agent_leaves_with_its_last_loan_though_no_call_of_it_was_heard() {
    static LEFT: Mutex<Vec<String>> = Mutex::new(Vec::new());
    let left = || std::mem::take(&mut *LEFT.held());
    orden_agents::hand(Host {
        answer: |_, _, _, _, _| unreachable!("no call is made"),
        outside: |_, _, _, _, _| unreachable!("no call is made"),
        lent: |_, _| None,
        close_tabs: |_| (),
        left: |agent| LEFT.held().push(agent.to_owned()),
        turned: || (),
        hold_stop: |_, _| None,
        quit: |_| (),
        shown: |_| (),
    });
    let lend = |grant: &str| lent_as(grant.into(), Chat::of(Mode::Auto)).expect("a loan");
    let (first, second, other) = (lend("quiet"), lend("quiet"), lend("other"));
    drop(first);
    assert!(left().is_empty());
    drop(second);
    assert_eq!(left(), ["quiet"]);
    drop(other);
    assert_eq!(left(), ["other"]);
}
