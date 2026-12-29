use std::fs;
use std::path::{Path, PathBuf};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("linux/tauri-runtime-cef")
}
fn read(path: &Path) -> String {
    fs::read_to_string(path)
        .unwrap_or_else(|error| panic!("{} is not there: {error}", path.display()))
        .replace("\r\n", "\n")
}
fn linux_sources() -> Vec<(PathBuf, String)> {
    let folder = root().join("src/platform/linux");
    let mut found: Vec<(PathBuf, String)> = fs::read_dir(&folder)
        .expect("the patched crate's Linux code is in the tree")
        .filter_map(Result::ok)
        .map(|one| one.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "rs"))
        .map(|path| {
            let text = read(&path);
            let code = text.split("#[cfg(test)]").next().unwrap_or_default().to_owned();
            (path, code)
        })
        .collect();
    found.sort();
    found
}
#[test]
fn no_x_window_asked_for_is_asserted_expected_or_unwrapped() {
    let sources = linux_sources();
    assert!(sources.len() >= 5, "the Linux platform code: {sources:?}");
    for (path, code) in &sources {
        for (number, line) in code.lines().enumerate() {
            let at = format!("{}:{}", path.display(), number + 1);
            let asks = line.contains("window_handle()") || line.contains("xid");
            if !asks {
                continue;
            }
            for crash in ["assert", "expect(", "unwrap()", "panic!"] {
                assert!(!line.contains(crash), "{at} crashes on a missing X window: {line}");
            }
            if line.contains("window_handle()") {
                assert!(
                    line.contains("known(") || line.contains(".ok()"),
                    "{at} reads an X window without asking whether there is one: {line}"
                );
            }
        }
    }
}
#[test]
fn the_browsers_window_is_read_through_one_place() {
    let webview = read(&root().join("src/platform/linux/webview.rs"));
    let code = webview.split("#[cfg(test)]").next().unwrap_or_default();
    assert_eq!(code.matches("self.host.window_handle()").count(), 1);
    assert!(code.contains("fn xid(&self) -> Option<xlib::Window>"));
}
#[test]
fn linux_builds_the_patched_copy_at_the_pinned_version() {
    let app = Path::new(env!("CARGO_MANIFEST_DIR"));
    let linux = read(&app.join("linux/Cargo.toml"));
    assert!(linux.contains("\n[patch.crates-io]\n"));
    assert!(linux.contains("\ntauri-runtime-cef = { path = \"linux/tauri-runtime-cef\" }\n"));
    let pinned = linux
        .lines()
        .find_map(|line| {
            line.strip_prefix("tauri-runtime-cef = { version = \"=")
                .and_then(|rest| rest.split('"').next())
        })
        .expect("Linux's manifest pins tauri-runtime-cef");
    let copy = read(&root().join("Cargo.toml"));
    assert!(
        copy.contains(&format!("\nversion = \"{pinned}\"\n")),
        "the copy is not tauri-runtime-cef {pinned}: move it with the pin"
    );
}
fn rust_under(folder: &Path, found: &mut Vec<PathBuf>) {
    for path in fs::read_dir(folder).expect("a source folder").map(|one| one.expect("read").path())
    {
        if path.is_dir() {
            rust_under(&path, found);
        } else if path.extension().is_some_and(|ext| ext == "rs") {
            found.push(path);
        }
    }
}
#[test]
fn a_protocol_is_registered_in_one_place_alone() {
    let app = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut sources = Vec::new();
    for folder in ["src", "crates", "linux/tauri-runtime-cef/src"] {
        rust_under(&app.join(folder), &mut sources);
    }
    let serving: Vec<_> = sources
        .iter()
        .filter(|path| read(path).contains("register_scheme_handler_factory("))
        .collect();
    let one = root().join("src/cef_impl/request_context.rs");
    assert_eq!(serving, [&one]);
    assert_eq!(read(&one).matches("register_scheme_handler_factory(").count(), 1);
}
#[test]
fn every_window_is_orden_s_and_none_chromium_s() {
    let runtime = read(&root().join("src/runtime.rs"));
    assert!(runtime.contains("use_views_default_popup: 1,"));
    let named = runtime
        .find("crate::platform::linux::name_windows();")
        .expect("the runtime names its windows");
    let built = runtime
        .find("event_loop_builder\n      .build()")
        .expect("the runtime builds its event loop");
    assert!(named < built, "the windows are named after GTK starts");
    let class = read(&root().join("src/platform/linux/class.rs"));
    assert!(class.contains("gtk::glib::set_prgname("));
    assert!(class.contains("\"CHROME_DESKTOP\""));
    assert!(class.contains("(xlib.XSetClassHint)("));
    let popup = read(&root().join("src/popup.rs"));
    assert!(popup.contains("crate::platform::linux::name_popup(host.window_handle());"));
    let process = read(&root().join("src/cef_impl/client/process.rs"));
    assert!(process.contains("fn default_client(&self) -> Option<Client>"));
    let unhosted = read(&root().join("src/cef_impl/client/unhosted.rs"));
    assert!(unhosted.contains("host.close_browser(1);"));
}
#[test]
fn a_tab_chrome_s_own_ui_opens_is_handed_over_before_it_is_closed() {
    let process = read(&root().join("src/cef_impl/client/process.rs"));
    let served = process.split("super::unhosted::serve(").nth(1).unwrap_or_default();
    assert!(served.trim_start().starts_with("self.unhosted_tab_handler.clone(),"), "{served}");
    assert!(process.contains(
        "fn default_client(&self) -> Option<Client> {\n      super::unhosted::client()\n    }"
    ));
    let unhosted = read(&root().join("src/cef_impl/client/unhosted.rs"));
    let browsing = unhosted.find("fn on_before_browse(").expect("its first navigation is heard");
    let handing = unhosted
        .find("handler(url, profile_of(browser));")
        .expect("the address is handed over with the profile it was opened in");
    assert!(
        unhosted.contains("host.request_context()") && unhosted.contains("context.cache_path()")
    );
    let closing = unhosted.find("host.close_browser(1);").expect("the browser is closed");
    assert!(browsing < handing && handing < closing);
    assert!(unhosted.contains("crate::platform::put_out_of_sight(host.window_handle());"));
    assert!(!unhosted.contains("#[cfg("));
    let platform = read(&root().join("src/platform/mod.rs"));
    for (system, at) in [
        ("windows", "src/platform/windows/unhosted.rs"),
        ("macos", "src/platform/macos/unhosted.rs"),
        ("linux", "src/platform/linux/unhosted.rs"),
    ] {
        assert!(platform.contains(&format!("pub(crate) use {system}::put_out_of_sight;")));
        assert!(read(&root().join(at)).contains("pub(crate) fn put_out_of_sight("));
    }
    let runtime = read(&root().join("src/runtime.rs"));
    assert!(runtime.contains("pub fn on_unhosted_tab<F>(mut self, handler: F) -> Self"));
    assert!(runtime.contains("F: Fn(url::Url, std::path::PathBuf) + Send + Sync + 'static,"));
    let engine = read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src/engine.rs"));
    assert!(engine.contains(".on_unhosted_tab(orden_extensions::extensions::tabs::opened)"));
}
#[test]
fn the_eval_observer_never_lets_go_of_its_own_registration_from_inside_its_callback() {
    let source = read(&root().join("src/webview.rs"));
    let observer = body(&source, "struct EvalScriptWithCallbackDevToolsObserver", "\n}\n");
    assert!(
        !observer.contains("self.registration.lock().unwrap().take()"),
        "the observer drops the registration that keeps it alive while it is still running"
    );
    assert!(
        observer.contains("LetGoOfRegistrationTask::new(self.registration.clone())")
            && observer.contains("cef::post_task("),
        "the registration is let go of by a task on the UI thread, after the callback returned"
    );
    assert!(source.contains("struct LetGoOfRegistrationTask"));
}
fn body<'a>(source: &'a str, start: &str, end: &str) -> &'a str {
    source.split(start).nth(1).unwrap_or_default().split(end).next().unwrap_or_default()
}
#[test]
fn every_callback_asked_about_a_new_window_first_gives_back_what_it_is_lent() {
    let app = Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut sources = Vec::new();
    for folder in ["src", "crates", "linux/tauri-runtime-cef/src"] {
        rust_under(&app.join(folder), &mut sources);
    }
    let mut handlers = 0;
    for path in &sources {
        let source = read(path);
        for handler in source.split("impl LifeSpanHandler {").skip(1) {
            handlers += 1;
            for asked in ["fn on_before_popup(", "fn on_before_dev_tools_popup("] {
                let answer = body(handler, asked, "fn ").split_once('{').unwrap_or_default().1;
                let first = answer.trim_start().trim_start_matches("let client = ");
                let given_back = first.starts_with("given_back(client, extra_info);");
                assert!(given_back, "{asked} in {} keeps what it is lent", path.display());
            }
        }
    }
    assert_eq!(handlers, 3);
}
#[test]
fn every_browser_is_heard_and_closed_and_its_client_back_before_the_runtime_exits() {
    let unhosted = read(&root().join("src/cef_impl/client/unhosted.rs"));
    let made = body(&unhosted, "fn on_after_created(", "\n    }\n");
    assert!(made.contains("(self.heard)(Unhosted::Made(browser.clone()));"), "{made}");
    let closed = body(&unhosted, "fn on_before_close(", "\n    }\n");
    assert!(closed.contains("(self.heard)(Unhosted::Closed(browser.identifier()));"), "{closed}");
    let clients = unhosted.matches("  impl Client {\n").count();
    let listening = "Some(UnhostedLifeSpanHandler::new(self.heard.clone()))";
    assert_eq!((clients, unhosted.matches(listening).count()), (2, 2));
    assert_eq!(unhosted.matches("browser_host_create_browser_sync(\n").count(), 1);
    let carry = body(&unhosted, "pub(crate) fn carry(", "\n}\n");
    assert!(carry.contains("windowed(&mut client, "), "{carry}");
    let page = body(&unhosted, "pub(crate) fn page(", "\n}\n");
    let browsing = page.find("PageRequestHandler::new(handler, address.to_owned(), own.clone())");
    let client = page.find("PageClient::new(label.to_owned(), heard, browsing, Lent::new())");
    let opened = page.find("windowed(&mut client, address, context)?");
    assert!(browsing.is_some() && browsing < client && client < opened, "{page}");
    let kept = body(&unhosted, "struct PageRequestHandler {", "\n}\n");
    let refused = kept.find("c_int::from(address != self.address)").expect("kept at its address");
    let handed = kept.find("handed_over(self.handler.as_deref(), browser, &address)");
    assert!(handed.is_some_and(|handed| refused < handed), "{kept}");
    let runtime = read(&root().join("src/runtime.rs"));
    let closing = body(&runtime, "fn close_all_browsers(&mut self) {", "\n  }\n");
    assert!(closing.contains("self.state.unhosted.values()"), "{closing}");
    assert!(closing.contains("host.close_browser(1);"), "{closing}");
    let done = body(&runtime, "fn exit_if_done(", "\n  }\n");
    let asked = done
        .find("self.request_exit(None)\n    {\n      self.close_all_browsers();")
        .expect("all is closed once leaving");
    let left = done
        .find("if self.state.exiting && lent::is_all_back() && !event_loop.exiting() {")
        .expect("left once the engine let go of every client");
    let hosted = read(&root().join("src/cef_impl/client/mod.rs"));
    for source in [&unhosted, &hosted] {
        let counted = source.matches("\n    lent: Arc<Lent>,\n").count();
        assert_eq!(counted, source.matches("  impl Client {\n").count());
    }
    let gone = done.rfind("event_loop.exit();").expect("left at all");
    assert!(asked < left && left < gone, "{done}");
    let heard = body(
        &runtime,
        "Message::Unhosted(browser_client::Unhosted::Closed(id)) => {",
        "\n      }\n",
    );
    assert!(heard.contains("self.state.unhosted.remove(&id);"), "{heard}");
    assert!(heard.contains("self.exit_if_done(event_loop);"), "{heard}");
}
#[test]
fn on_macos_a_chrome_window_never_comes_forward_nor_brings_orden_forward() {
    let process = read(&root().join("src/cef_impl/client/process.rs"));
    let initialized = body(&process, "fn on_context_initialized(&self) {", "\n    }\n");
    assert!(initialized.contains("crate::platform::keep_chrome_windows_away();"), "{initialized}");
    let away = read(&root().join("src/platform/macos/unhosted.rs"));
    assert!(away.contains("c\"BrowserNativeWidgetWindow\""));
    for kept in
        ["makeKeyAndOrderFront:", "orderFront:", "orderFrontRegardless", "orderWindow:relativeTo:"]
    {
        assert!(away.contains(&format!("sel!({kept})")), "{kept}");
    }
    let ordered = body(&away, "extern \"C-unwind\" fn ordered(", "\n}\n");
    assert!(ordered.contains("if place != ORDERED_OUT {\n    hold();\n    return;"), "{ordered}");
    let held = body(&away, "fn hold() {", "\n}\n");
    assert!(held.contains("ASKED.store(NOT_ASKED, Ordering::SeqCst);"), "{held}");
    let asked = body(&away, "pub(crate) fn activate_unless_held(asked: u8) {", "\n}\n");
    let later =
        asked.find("Some(&mut Activated::new())").expect("an activation is carried out later");
    assert!(
        asked.find("if HELD.load(Ordering::SeqCst) {").is_some_and(|held| held < later),
        "{asked}"
    );
    let application = read(&root().join("src/platform/macos/application.rs"));
    for activation in ["activateIgnoringOtherApps:", "activate"] {
        let method = body(&application, &format!("#[unsafe(method({activation}))]"), "\n    }\n");
        assert!(method.contains("super::unhosted::activate_unless_held("), "{method}");
    }
}
