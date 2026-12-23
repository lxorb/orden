use std::path::Path;
use std::sync::{Arc, Mutex};

use orden_web_engine::policy::signs_in;
use orden_web_engine::switches::OWN;
use orden_web_engine::{
    allowed, app_host, becomes, debug_port, from_a_site, from_run, handed_out, internal,
    local_page, switches, tab_may_open, Becomes, StoreName, Url, DISABLED_FEATURES,
    ENABLED_FEATURES, LONGEST_STORE_NAME,
};

fn url(text: &str) -> Url {
    Url::parse(text).expect(text)
}
fn no_extension(_url: &Url) -> bool {
    false
}
#[test]
fn a_profile_names_the_store_it_holds_and_the_shared_profile_none() {
    let of = |folder: &str| StoreName::of_profile(&Path::new("/config/chromium").join(folder));
    let note = of("store-note_3f9a0c17e2b4d685").expect("a store");
    assert_eq!(note.as_str(), "note_3f9a0c17e2b4d685");
    for none in ["", "app", "store-..."] {
        assert_eq!(of(none), None, "{none}");
    }
}
#[test]
fn a_store_name_is_one_plain_folder_with_a_known_prefix() {
    assert_eq!(StoreName::parse(None), Ok(None));
    assert_eq!(StoreName::parse(Some("")), Ok(None));
    for good in ["note_3f9a0c17e2b4d685", "space_0-k3j9x2", "site_7-a_xn--mnchen-3ya.de"] {
        assert_eq!(StoreName::parse(Some(good)).expect("a name").expect("named").as_str(), good);
    }
    for bad in [
        "..",
        "nul",
        "app",
        "note_",
        "../web",
        "space/0",
        "space_/0",
        "space_\\0",
        "Space_0",
        "space_ 0",
        "space_0\0",
        "site_0_é.ch",
        "space_0_",
    ] {
        assert!(StoreName::parse(Some(bad)).is_err(), "{bad}");
    }
    let long = format!("space_{}", "a".repeat(LONGEST_STORE_NAME - 6));
    assert!(StoreName::parse(Some(&long)).is_ok());
    assert!(StoreName::parse(Some(&format!("{long}a"))).is_err());
}
#[test]
fn the_app_s_own_hosts_are_no_web_page() {
    for host in
        ["tauri.localhost", "ipc.localhost", "asset.localhost", "IPC.localhost", "TAURI.localhost."]
    {
        assert!(app_host(host), "{host}");
    }
    assert!(!app_host("localhost"));
    assert!(!app_host("example.com"));
    for (page, fine) in [
        ("https://example.com/a", true),
        ("http://127.0.0.1:8080/", true),
        ("http://tauri.localhost/index.html", false),
        ("file:///etc/passwd", false),
        ("javascript:alert(1)", false),
        ("chrome-extension://abc/popup.html", false),
        ("view-source:https://example.com/", true),
        ("view-source:view-source:https://example.com/", false),
        ("view-source:http://ipc.localhost/", false),
    ] {
        assert_eq!(allowed(&url(page)), fine, "{page}");
    }
}
#[test]
fn only_a_local_html_file_is_a_local_page_and_no_page_opens_one() {
    for (page, local) in [
        ("file:///home/me/Site/index.html", true),
        ("file:///C:/Users/me/Site/Index.HTM", true),
        ("file://server/share/a%20b.html", true),
        ("file:///etc/passwd", false),
        ("file:///home/me/", false),
        ("file:///home/me/a.html/", false),
        ("https://example.com/index.html", false),
        ("view-source:file:///home/me/a.html", false),
    ] {
        assert_eq!(local_page(&url(page)), local, "{page}");
    }
    let page = url("file:///home/me/Site/index.html");
    assert!(!tab_may_open(&page, no_extension));
    assert_eq!(becomes(&page, false, no_extension), Becomes::Nothing);
}
#[test]
fn a_new_window_becomes_a_tab_a_window_or_nothing() {
    let site = "https://example.com/page";
    let popup = "chrome-extension://abc/popup.html";
    let known = |one: &Url| one.scheme() == "chrome-extension" && one.host_str() == Some("abc");
    let tab = |page: &str| Becomes::Tab(page.to_owned());
    for (page, sized, wanted) in [
        (site, false, tab(site)),
        (site, true, Becomes::Window),
        ("https://accounts.example.com/x", false, Becomes::Window),
        ("about:blank", false, Becomes::Window),
        ("data:text/html,<p>x</p>", false, Becomes::Window),
        ("blob:https://example.com/1234", false, Becomes::Window),
        ("blob:http://ipc.localhost/1234", false, Becomes::Nothing),
        ("blob:blob:https://example.com/1", false, Becomes::Nothing),
        ("http://ipc.localhost/x", false, Becomes::Nothing),
        (popup, true, tab(popup)),
        ("chrome-extension://xyz/popup.html", false, Becomes::Nothing),
    ] {
        assert_eq!(becomes(&url(page), sized, known), wanted, "{page}");
    }
    assert!(tab_may_open(&url(popup), known));
    assert!(!tab_may_open(&url(popup), no_extension));
}
#[test]
fn a_sign_in_page_is_known_by_its_host_or_its_path() {
    for yes in [
        "https://accounts.google.com/o/x",
        "https://login.microsoftonline.com/",
        "https://example.com/oauth2/authorize",
        "https://example.com/users/sign_in",
        "https://example.com/Log-On",
        "https://example.com/pay/3ds/challenge",
    ] {
        assert!(signs_in(&url(yes)), "{yes}");
    }
    for no in [
        "https://example.com/",
        "https://example.com/blog/signals",
        "https://docs.example.com/authors",
    ] {
        assert!(!signs_in(&url(no)), "{no}");
    }
}
#[test]
fn the_engine_s_own_first_page_is_nobody_s_address() {
    assert!(internal(concat!(
        "data:text/html;charset=utf-8,%3C!doctype%20html%3E",
        "%3Chtml%20data-tauri-cef-internal%3D%22initial-load%22%3E"
    )));
    assert!(!internal("about:blank"));
    assert!(!internal("https://example.com/?q=data-tauri-cef-internal"));
    assert!(!internal("data:text/html,<p>a page somebody made</p>"));
}
#[test]
fn a_site_s_address_is_http_or_https_with_a_host() {
    assert!(from_a_site(&url("https://example.com/")));
    assert!(from_a_site(&url("http://[::1]:8/")));
    for not in ["file:///etc/passwd", "about:blank", "blob:https://a.example/x", "data:,x"] {
        assert!(!from_a_site(&url(not)), "{not}");
    }
}
#[test]
fn the_command_line_reads_pairs_and_bare_keys() {
    let bare = |key: &str| (key.to_owned(), None);
    let pair = |key: &str, value: &str| (key.to_owned(), Some(value.to_owned()));
    assert_eq!(
        switches("enable-logging=stderr, no-sandbox ,,--v=1,--mute"),
        [pair("enable-logging", "stderr"), bare("--no-sandbox"), pair("--v", "1"), bare("--mute")]
    );
    assert!(switches("").is_empty());
    let own = switches(OWN);
    assert!(own.contains(&pair("overscroll-history-navigation", "0")));
    assert!(own.contains(&bare("--noerrdialogs")));
    let one_scale = own.contains(&pair("--force-device-scale-factor", "1"));
    assert_eq!(one_scale, cfg!(target_os = "linux"));
}
#[test]
fn every_feature_orden_names_to_chromium_is_one_its_chromium_has() {
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let pinned = std::fs::read_to_string(here.join("../../Cargo.toml")).unwrap();
    let major = pinned
        .lines()
        .filter_map(|line| line.strip_prefix("cef = "))
        .flat_map(|value| value.split('"'))
        .map(|part| part.trim_start_matches('='))
        .find(|part| part.starts_with(|c: char| c.is_ascii_digit()))
        .and_then(|version| version.split('.').next())
        .unwrap();
    let table = here.join(format!("tests/chromium-{major}-features.txt"));
    let known = std::fs::read_to_string(&table).unwrap_or_else(|_| {
        panic!("no {}: python3 scripts/chromium-features.py <Chromium version>", table.display())
    });
    let known: Vec<&str> = known.lines().collect();
    assert!(known.contains(&"OverlayScrollbar") && !known.contains(&"FluentOverlayScrollbar"));
    for one in ENABLED_FEATURES.iter().chain(&DISABLED_FEATURES) {
        let name = one.split([':', '<', '.']).next().unwrap_or(one);
        assert!(known.contains(&name), "Chromium {major} has no feature {name}");
    }
}
#[test]
fn a_debug_port_is_a_number_an_ordinary_program_may_take() {
    for (asked, port) in
        [(Some("9222"), Some(9222)), (Some("1023"), None), (Some("nine"), None), (None, None)]
    {
        assert_eq!(debug_port(asked), port, "{asked:?}");
    }
}
#[test]
fn a_build_that_ships_reads_nothing_from_its_environment() {
    assert_eq!(from_run(false, "PATH"), None);
    assert!(from_run(true, "PATH").is_some());
}
#[test]
fn a_page_handed_inline_is_used_once_the_runtime_lets_go() {
    let lock = Arc::new(Mutex::new(()));
    let held = Arc::clone(&lock);
    let ran = Arc::new(Mutex::new(None));
    let saw = Arc::clone(&ran);
    let asked: Result<(), ()> = handed_out(
        |f: Box<dyn FnOnce(u8) + Send>| {
            let _runtime = held.lock().expect("the runtime's lock");
            f(7);
            Ok(())
        },
        move |platform| {
            let free = lock.try_lock().is_ok();
            *saw.lock().expect("saw") = Some((platform, free));
        },
    );
    assert!(asked.is_ok());
    assert_eq!(*ran.lock().expect("ran"), Some((7, true)));
}
#[test]
fn a_page_handed_later_is_used_where_it_is_handed() {
    let (said, heard) = std::sync::mpsc::channel();
    let elsewhere = said.clone();
    handed_out::<u8, ()>(
        |f: Box<dyn FnOnce(u8) + Send>| {
            std::thread::scope(|scope| drop(scope.spawn(move || f(1))));
            Ok(())
        },
        move |platform| {
            let _ = elsewhere.send((platform, std::thread::current().id()));
        },
    )
    .expect("asked");
    let (platform, on) = heard.recv().expect("handed");
    assert_eq!(platform, 1);
    assert_ne!(on, std::thread::current().id());
    let kept = Arc::new(Mutex::new(None::<Box<dyn FnOnce(u8) + Send>>));
    let keeping = Arc::clone(&kept);
    handed_out::<u8, ()>(
        move |f: Box<dyn FnOnce(u8) + Send>| {
            *keeping.lock().expect("kept") = Some(f);
            Ok(())
        },
        move |platform| {
            let _ = said.send((platform, std::thread::current().id()));
        },
    )
    .expect("asked");
    assert!(heard.try_recv().is_err(), "nothing ran yet");
    let later = kept.lock().expect("kept").take().expect("posted");
    later(2);
    assert_eq!(heard.try_recv().expect("handed"), (2, std::thread::current().id()));
}
