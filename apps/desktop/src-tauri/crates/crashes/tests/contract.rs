#![cfg(not(any(target_os = "android", target_os = "ios")))]
use orden_crashes::{crashes, stall};

#[test]
fn what_is_being_done_is_said_innermost_first_and_ends_with_its_guard() {
    assert_eq!(stall::doing_now(), None);
    let outer = stall::doing("a command");
    let inner = stall::doing("its page");
    assert_eq!(stall::doing_now().as_deref(), Some("its page < a command"));
    drop(inner);
    assert_eq!(stall::doing_now().as_deref(), Some("a command"));
    drop(outer);
    assert_eq!(stall::doing_now(), None);
}
#[test]
fn a_broken_invariant_is_a_report_of_its_own_kind_summed_up_by_its_name_alone() {
    let report = crashes::invariant_report("a tab is in one pane");
    assert_eq!(report.kind, "invariant");
    assert_eq!(report.summary, "a tab is in one pane");
    assert_eq!((report.place, report.doing, report.stack, report.reason), (None, None, None, None));
    assert!(report.threads.is_empty());
}
#[test]
fn a_page_reports_each_broken_invariant_once_by_a_short_plain_name_and_at_most_ten() {
    let first = crashes::page_invariant_report(&"x".repeat(500)).expect("a report");
    assert_eq!(first.kind, "invariant");
    assert_eq!(first.summary, "x".repeat(200));
    assert!(crashes::page_invariant_report(&"x".repeat(300)).is_none());
    let plain = crashes::page_invariant_report(" a <b>tab</b>'s pane, 2.\n").expect("a report");
    assert_eq!(plain.summary, "a btabb's pane, 2.");
    assert!(crashes::page_invariant_report(" <>/\n ").is_none());
    let more = (0..20)
        .filter(|index| {
            crashes::page_invariant_report(&format!("a page invariant {index}")).is_some()
        })
        .count();
    assert_eq!(more, 8);
}
#[test]
fn a_broken_invariant_stays_in_the_crash_reports_and_is_never_handed_out_to_send() {
    let dir = tempfile::tempdir().expect("a folder");
    let invariant = crashes::invariant_report("a pane holds its tabs");
    let js = crashes::js_report("TypeError: kept to send", "").expect("a report");
    for one in [&invariant, &js] {
        std::fs::write(
            dir.path().join(format!("{}.json", one.id)),
            serde_json::to_vec(one).expect("json"),
        )
        .expect("kept");
    }
    let to_send: Vec<String> = crashes::to_send(dir.path()).into_iter().map(|one| one.id).collect();
    assert_eq!(to_send, vec![js.id]);
    assert!(dir.path().join(format!("{}.json", invariant.id)).exists());
}
