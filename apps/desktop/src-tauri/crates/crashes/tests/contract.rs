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
#[cfg(unix)]
mod asked_to_end {
    use std::io::{BufRead as _, Write as _};
    use std::os::unix::process::ExitStatusExt as _;
    use std::process::{Child, Command, ExitStatus, Stdio};
    use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
    use std::time::{Duration, Instant};

    const ASKED: &str = "ORDEN_TEST_ASKED_TO_END";
    struct Asked {
        child: Child,
        said: Receiver<String>,
        heard: Vec<libc::c_int>,
    }
    fn as_a_process() -> bool {
        let Ok(how) = std::env::var(ASKED) else {
            return false;
        };
        let (quit, within) = how.split_once(' ').expect("a quit and its seconds");
        let quit = quit.to_owned();
        let heard =
            orden_crashes::crashes::asked_to_end(within.parse().expect("seconds"), move || {
                say("asked");
                if quit == "starts" {
                    let test = std::env::args().nth(2).expect("the test's name");
                    let next = started(&test, "ends", 30);
                    say(&format!("next {:?}", next.heard));
                    next.sent(libc::SIGTERM);
                    assert_eq!(next.ended(Duration::from_secs(10)).code(), Some(0));
                }
                if quit == "waits" {
                    let _ = std::io::stdin().lock().read_line(&mut String::new());
                }
                if quit != "hangs" {
                    std::process::exit(0);
                }
                loop {
                    std::thread::park();
                }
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
    fn started(test: &str, quit: &str, within: u32) -> Asked {
        started_ignoring(test, quit, within, "")
    }
    fn started_ignoring(test: &str, quit: &str, within: u32, ignored: &str) -> Asked {
        let test_binary = std::env::current_exe().expect("the test binary");
        let mut command = if ignored.is_empty() {
            Command::new(test_binary)
        } else {
            let mut shell = Command::new("sh");
            shell.args(["-c", &format!("trap '' {ignored}; exec \"$0\" \"$@\"")]).arg(test_binary);
            shell
        };
        let mut child = command
            .args(["--exact", test, "--nocapture", "--test-threads=1", "-q"])
            .env(ASKED, format!("{quit} {within}"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("a process");
        let out = child.stdout.take().expect("its output");
        let (tell, said) = channel();
        std::thread::spawn(move || {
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
        fn sent_together(&self, first: libc::c_int, second: libc::c_int) {
            let sent = Command::new("sh")
                .arg("-c")
                .arg(format!("kill -{first} $0; kill -{second} $0"))
                .arg(self.child.id().to_string())
                .status()
                .expect("sh");
            assert!(sent.success());
        }
        fn go(&mut self) {
            let input = self.child.stdin.as_mut().expect("its input");
            writeln!(input, "go").and_then(|()| input.flush()).expect("told");
        }
        fn sent(&self, signal: libc::c_int) {
            let sent = Command::new("kill")
                .arg(format!("-{signal}"))
                .arg(self.child.id().to_string())
                .status()
                .expect("kill");
            assert!(sent.success());
        }
        fn ended(self, within: Duration) -> ExitStatus {
            let id = self.child.id();
            let mut child = self.child;
            let (tell, ended) = channel();
            std::thread::spawn(move || {
                let _ = tell.send(child.wait().expect("its end"));
            });
            ended.recv_timeout(within).unwrap_or_else(|_| {
                let _ = Command::new("kill").arg("-KILL").arg(id.to_string()).status();
                panic!("the process did not end within {within:?}")
            })
        }
    }
    #[test]
    fn a_quit_that_hangs_is_ended_by_the_alarm_once_its_seconds_are_up() {
        if as_a_process() {
            return;
        }
        let asked = started(
            "asked_to_end::a_quit_that_hangs_is_ended_by_the_alarm_once_its_seconds_are_up",
            "hangs",
            1,
        );
        let at = Instant::now();
        asked.sent(libc::SIGTERM);
        asked.heard("asked");
        while asked.said.recv_timeout(Duration::from_millis(100)) == Err(RecvTimeoutError::Timeout)
        {
            assert!(at.elapsed() < Duration::from_secs(10), "each signal put the alarm off");
            asked.sent(libc::SIGHUP);
        }
        let status = asked.ended(Duration::from_secs(10));
        let took = at.elapsed();
        assert_eq!(status.signal(), Some(libc::SIGALRM), "{status:?}");
        assert!((Duration::from_millis(900)..=Duration::from_secs(3)).contains(&took), "{took:?}");
    }
    #[test]
    fn signals_sent_together_or_one_after_the_other_run_one_quit_that_ends_well() {
        if as_a_process() {
            return;
        }
        let pairs = [
            (libc::SIGTERM, libc::SIGHUP),
            (libc::SIGHUP, libc::SIGTERM),
            (libc::SIGHUP, libc::SIGHUP),
        ];
        for (first, second) in pairs {
            for together in [true, false] {
                let mut asked = started(
                    "asked_to_end::signals_sent_together_or_one_after_the_other_run_one_quit_that_ends_well",
                    "waits",
                    30,
                );
                if together {
                    asked.sent_together(first, second);
                    asked.heard("asked");
                } else {
                    asked.sent(first);
                    asked.heard("asked");
                    asked.sent(second);
                }
                asked.go();
                let status = asked.ended(Duration::from_secs(10));
                assert_eq!(
                    status.code(),
                    Some(0),
                    "{first} then {second}, together {together}: {status:?}"
                );
            }
        }
    }
    #[test]
    fn a_process_the_quit_starts_hears_every_signal_that_asks_to_end() {
        if as_a_process() {
            return;
        }
        let asked = started(
            "asked_to_end::a_process_the_quit_starts_hears_every_signal_that_asks_to_end",
            "starts",
            30,
        );
        asked.sent(libc::SIGTERM);
        asked.heard("asked");
        asked.heard(&format!("next {:?}", [libc::SIGTERM, libc::SIGINT, libc::SIGHUP]));
        assert_eq!(asked.ended(Duration::from_secs(20)).code(), Some(0));
    }
    #[test]
    fn each_signal_that_asks_to_end_runs_the_quit_and_a_clean_quit_ends_well() {
        if as_a_process() {
            return;
        }
        for signal in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP] {
            let asked = started(
                "asked_to_end::each_signal_that_asks_to_end_runs_the_quit_and_a_clean_quit_ends_well",
                "ends",
                30,
            );
            assert_eq!(asked.heard, [libc::SIGTERM, libc::SIGINT, libc::SIGHUP]);
            asked.sent(signal);
            asked.heard("asked");
            let status = asked.ended(Duration::from_secs(10));
            assert_eq!(status.code(), Some(0), "{signal}: {status:?}");
        }
    }
    #[test]
    fn a_signal_the_parent_ignored_stays_ignored_and_the_alarm_ends_a_hung_quit_even_if_ignored() {
        if as_a_process() {
            return;
        }
        let asked = started_ignoring(
            "asked_to_end::a_signal_the_parent_ignored_stays_ignored_and_the_alarm_ends_a_hung_quit_even_if_ignored",
            "hangs",
            1,
            "HUP ALRM",
        );
        assert_eq!(asked.heard, [libc::SIGTERM, libc::SIGINT]);
        let at = Instant::now();
        asked.sent(libc::SIGHUP);
        asked.sent(libc::SIGTERM);
        asked.heard("asked");
        let status = asked.ended(Duration::from_secs(10));
        let took = at.elapsed();
        assert_eq!(status.signal(), Some(libc::SIGALRM), "{status:?}");
        assert!((Duration::from_millis(900)..=Duration::from_secs(3)).contains(&took), "{took:?}");
    }
}
