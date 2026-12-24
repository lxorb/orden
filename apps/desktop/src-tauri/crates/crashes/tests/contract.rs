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
fn a_broken_invariant_is_one_report_of_its_own_kind_summed_up_by_its_name_alone() {
    let report = crashes::invariant_report("a tab is in one pane").expect("a report");
    assert_eq!(report.kind, "invariant");
    assert_eq!(report.summary, "a tab is in one pane");
    assert_eq!((report.place, report.doing, report.stack, report.reason), (None, None, None, None));
    assert!(report.threads.is_empty());
    assert!(crashes::invariant_report("a tab is in one pane").is_none());
}
#[test]
fn a_broken_invariant_stays_in_the_crash_reports_and_is_never_handed_out_to_send() {
    let dir = tempfile::tempdir().expect("a folder");
    let invariant = crashes::invariant_report("a pane holds its tabs").expect("a report");
    let js = crashes::js_report("TypeError: kept to send", "").expect("a report");
    for one in [&invariant, &js] {
        orden_base::paths::put(
            dir.path().join(format!("{}.json", one.id)),
            serde_json::to_vec(one).expect("json"),
        )
        .expect("kept");
    }
    let to_send: Vec<String> = crashes::to_send(dir.path()).into_iter().map(|one| one.id).collect();
    assert_eq!(to_send, vec![js.id]);
    assert!(dir.path().join(format!("{}.json", invariant.id)).exists());
}
#[test]
fn a_quit_that_hangs_says_its_last_words_and_ends_well_once_its_seconds_are_up() {
    const HANGS: &str = "ORDEN_TEST_QUIT_HANGS";
    let second = std::time::Duration::from_secs(1);
    if std::env::var_os(HANGS).is_some() {
        crashes::end_within(second, || println!("the last words"));
        let (_kept, never) = std::sync::mpsc::channel::<()>();
        let _ = never.recv_timeout(second * 30);
        std::process::exit(1);
    }
    let at = std::time::Instant::now();
    let ended = std::process::Command::new(std::env::current_exe().expect("the test binary"))
        .args([
            "--exact",
            "a_quit_that_hangs_says_its_last_words_and_ends_well_once_its_seconds_are_up",
        ])
        .args(["--nocapture", "--test-threads=1"])
        .env(HANGS, "1")
        .output()
        .expect("a process");
    assert_eq!(ended.status.code(), Some(0));
    assert!(at.elapsed() >= second);
    assert!(String::from_utf8_lossy(&ended.stdout).contains("the last words"));
}
#[cfg(unix)]
mod asked_to_end {
    use std::io::{BufRead as _, Write as _};
    use std::process::{Child, Command, ExitStatus, Stdio};
    use std::sync::mpsc::{channel, Receiver};
    use std::time::Duration;

    const ASKED: &str = "ORDEN_TEST_ASKED_TO_END";
    const ENDING: [libc::c_int; 3] = [libc::SIGTERM, libc::SIGINT, libc::SIGHUP];
    struct Asked {
        child: Child,
        said: Receiver<String>,
        heard: Vec<libc::c_int>,
    }
    fn as_a_process() {
        let Ok(quit) = std::env::var(ASKED) else { return };
        let heard = orden_crashes::crashes::asked_to_end(move || {
            say("asked");
            if quit == "starts" {
                let test = std::env::args().nth(2).expect("the test's name");
                let next = started(&test, "ends", "");
                say(&format!("next {:?}", next.heard));
                next.sent(&[libc::SIGTERM]);
                assert_eq!(next.ended(Duration::from_secs(10)).code(), Some(0));
            }
            if quit == "waits" {
                let _ = std::io::stdin().lock().read_line(&mut String::new());
            }
            std::process::exit(0);
        });
        let heard: Vec<String> = heard.iter().map(ToString::to_string).collect();
        say(&format!("listening {}", heard.join(" ")));
        loop {
            std::thread::park();
        }
    }
    fn say(word: &str) {
        let mut out = std::io::stdout();
        writeln!(out, "orden-test {word}").and_then(|()| out.flush()).expect("said");
    }
    fn started(test: &str, quit: &str, first: &str) -> Asked {
        let mut child = Command::new("sh")
            .args(["-c", &format!("{first} exec \"$0\" \"$@\"")])
            .arg(std::env::current_exe().expect("the test binary"))
            .args(["--exact", test, "--nocapture", "--test-threads=1", "-q"])
            .env(ASKED, quit)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("a process");
        let out = child.stdout.take().expect("its output");
        let (tell, said) = channel();
        orden_base::lane::aside(move || {
            for line in std::io::BufReader::new(out).lines().map_while(Result::ok) {
                if let Some(word) = line.split("orden-test ").nth(1) {
                    if tell.send(word.to_owned()).is_err() {
                        return;
                    }
                }
            }
        });
        let listening = said.recv_timeout(Duration::from_secs(30)).expect("an answer");
        let heard = listening
            .strip_prefix("listening")
            .expect("listening")
            .split_whitespace()
            .map(|one| one.parse().expect("a signal"))
            .collect();
        Asked { child, said, heard }
    }
    impl Asked {
        fn heard(&self, word: &str) {
            let said = self.said.recv_timeout(Duration::from_secs(30)).expect("an answer");
            assert_eq!(said, word);
        }
        fn go(&mut self) {
            let input = self.child.stdin.as_mut().expect("its input");
            writeln!(input, "go").and_then(|()| input.flush()).expect("told");
        }
        fn sent(&self, signals: &[libc::c_int]) {
            let id = self.child.id().to_string();
            let mut kills = Command::new("sh");
            kills.args(["-c", r#"for one; do kill -"$one" "$0"; done"#, &id]);
            kills.args(signals.iter().map(ToString::to_string));
            assert!(kills.status().expect("sh").success());
        }
        fn ended(self, within: Duration) -> ExitStatus {
            let id = self.child.id();
            let mut child = self.child;
            let (tell, ended) = channel();
            orden_base::lane::aside(move || {
                let _ = tell.send(child.wait().expect("its end"));
            });
            ended.recv_timeout(within).unwrap_or_else(|_| {
                let _ = Command::new("kill").arg("-KILL").arg(id.to_string()).status();
                panic!("the process did not end within {within:?}")
            })
        }
    }
    #[test]
    fn signals_sent_together_or_one_after_the_other_run_one_quit_that_ends_well() {
        as_a_process();
        let pairs = [
            (libc::SIGTERM, libc::SIGHUP),
            (libc::SIGHUP, libc::SIGTERM),
            (libc::SIGHUP, libc::SIGHUP),
            (libc::SIGINT, libc::SIGINT),
        ];
        for (first, second) in pairs {
            for (at_once, after) in [(&[first, second][..], None), (&[first][..], Some(second))] {
                let mut asked = started(
                    "asked_to_end::signals_sent_together_or_one_after_the_other_run_one_quit_that_ends_well",
                    "waits",
                    "",
                );
                assert_eq!(asked.heard, ENDING);
                asked.sent(at_once);
                asked.heard("asked");
                if let Some(second) = after {
                    asked.sent(&[second]);
                }
                asked.go();
                let status = asked.ended(Duration::from_secs(10));
                assert_eq!(status.code(), Some(0), "{at_once:?} then {after:?}: {status:?}");
            }
        }
    }
    #[test]
    fn a_process_the_quit_starts_hears_every_signal_that_asks_to_end() {
        as_a_process();
        let asked = started(
            "asked_to_end::a_process_the_quit_starts_hears_every_signal_that_asks_to_end",
            "starts",
            "",
        );
        asked.sent(&[libc::SIGTERM]);
        asked.heard("asked");
        asked.heard(&format!("next {ENDING:?}"));
        assert_eq!(asked.ended(Duration::from_secs(20)).code(), Some(0));
    }
    #[test]
    fn a_signal_the_parent_ignored_stays_ignored() {
        as_a_process();
        let asked = started(
            "asked_to_end::a_signal_the_parent_ignored_stays_ignored",
            "ends",
            "trap '' HUP;",
        );
        assert_eq!(asked.heard, [libc::SIGTERM, libc::SIGINT]);
        asked.sent(&[libc::SIGHUP]);
        asked.sent(&[libc::SIGTERM]);
        asked.heard("asked");
        assert_eq!(asked.ended(Duration::from_secs(10)).code(), Some(0));
    }
}
