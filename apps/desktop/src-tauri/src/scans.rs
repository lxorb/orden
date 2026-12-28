#[test]
fn a_command_on_the_window_s_thread_waits_for_nothing_itself() {
    let waits = [
        "fs::",
        "File::",
        "outside::command(",
        ".recv(",
        ".recv_timeout(",
        ".wait(",
        ".wait_timeout(",
        ".join()",
        "window::named(",
        "window::configured(",
        "WebviewBuilder::",
        ".slowly()",
    ];
    let (mut late, mut checked) = (Vec::new(), 0);
    for (name, path) in crate::sources() {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        for command in text.split("#[tauri::command]\n").skip(1) {
            let body = command.split("\n}\n").next().unwrap_or_default();
            let signature = body.split('{').next().unwrap_or_default().trim();
            if signature.contains("async fn ") {
                continue;
            }
            checked += 1;
            late.extend(
                waits
                    .iter()
                    .filter(|one| body.contains(*one))
                    .map(|one| format!("{name}: {one} in {signature}")),
            );
        }
    }
    assert!(checked > 40, "the scan found the commands it is about ({checked})");
    assert!(late.is_empty(), "waits on the window's thread, say async: {late:#?}");
}
fn holds_over_something_slow(lines: &[&str], at: usize) -> bool {
    const SLOW: [&str; 25] = [
        "fs::",
        "File::",
        "delete_own_file(",
        "added_to(",
        "draft_file(",
        "lock_file(",
        "open_again(",
        "remove_empty(",
        "stamped(",
        "itself(",
        "Draft::",
        "made_new(",
        "write_atomically(",
        "write_privately(",
        ".write_all(",
        "carry::",
        "outside::command(",
        "devtools::call(",
        ".recv(",
        ".recv_timeout(",
        ".join();",
        ".update(",
        ".tell(",
        ".tell_all(",
        "run_on_main_thread(",
    ];
    let depth = |line: &str| line.len() - line.trim_start().len();
    let line = lines[at].trim();
    let bound = line.strip_prefix("let ").filter(|rest| rest.ends_with(".held();"));
    let bound = bound.filter(|rest| !rest.contains("= *"));
    let opens = ["if let ", "while let ", "match ", "for "].iter().any(|one| line.starts_with(one));
    let name = bound.map(|rest| rest.trim_start_matches("mut "));
    let name = name.and_then(|rest| rest.split([' ', ':']).next()).unwrap_or_default();
    let least = depth(lines[at]) + usize::from(bound.is_none());
    let held = lines[at + 1..]
        .iter()
        .take_while(|_| bound.is_some() || (opens && line.ends_with('{')))
        .take_while(|one| one.trim().is_empty() || depth(one) >= least)
        .take_while(|one| bound.is_none() || !one.contains(&format!("drop({name})")));
    held.chain([&lines[at]]).any(|one| SLOW.iter().any(|slow| one.contains(slow)))
}
#[test]
fn a_lock_the_window_s_thread_may_take_is_never_held_over_something_slow() {
    let judged = |code: &str| {
        let lines: Vec<&str> = code.lines().collect();
        let taken = (0..lines.len()).filter(|at| lines[*at].contains(".held()"));
        taken.filter(|at| holds_over_something_slow(&lines, *at)).collect::<Vec<_>>()
    };
    assert_eq!(judged("{\n    let a = A.held();\n    fs::read(a);\n}"), [1]);
    assert!(judged("{\n    let a = A.held();\n    drop(a);\n    fs::read(b);\n}").is_empty());
    assert!(judged("{\n    {\n        let a = A.held();\n    }\n    fs::read(b);\n}").is_empty());
    assert_eq!(judged("if let Some(a) = A.held().take() {\n    fs::read(a);\n}\n"), [0]);
    assert!(judged("if A.held().is_some() {\n    fs::read(a);\n}\n").is_empty());
    let mut found = Vec::new();
    for (name, path) in crate::sources() {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let code = text.split("mod tests {").next().unwrap_or_default();
        found.extend(judged(code).into_iter().map(|at| format!("{name}:{}", at + 1)));
    }
    assert!(found.is_empty(), "say orden_base::Slow, or let it go first: {found:#?}");
}
#[test]
fn nothing_blocks_on_the_runtime_but_what_an_agent_s_own_thread_runs() {
    let own_thread = ["crates/agents/src/files.rs", "crates/base/src/lane.rs"];
    let blocks = ["block_on(", ".blocking_recv(", ".blocking_send(", ".blocking_lock("];
    let found: Vec<String> = crate::sources()
        .into_iter()
        .filter(|(name, path)| {
            let text = std::fs::read_to_string(path).unwrap_or_default();
            let code = text.split("mod tests {").next().unwrap_or("");
            !own_thread.contains(&&**name) && blocks.iter().any(|one| code.contains(one))
        })
        .map(|(name, _)| name)
        .collect();
    assert!(found.is_empty(), "blocks a worker of the runtime: {found:?}");
}
#[test]
fn every_window_is_built_where_the_run_sends_them() {
    let excused = ["crates/documents/src/pdf.rs", "engine.rs"];
    let mut unplaced = Vec::new();
    for (name, path) in crate::sources() {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let builds = text.contains("window::named(") || text.contains("window::configured(");
        let placed = text.contains("placement::built(") || text.contains("placement::built_away(");
        if builds
            && !placed
            && name != "crates/placement/src/placement.rs"
            && !excused.contains(&&*name)
        {
            unplaced.push(name);
        }
    }
    assert!(unplaced.is_empty(), "built past `placement::built`: {unplaced:?}");
}
#[test]
fn every_window_is_made_where_the_files_of_the_app_are_typed_by_name() {
    let makes = ["WebviewWindowBuilder::new(", "::from_config(", "on_web_resource_request("];
    let mut places = Vec::new();
    for (name, path) in crate::sources() {
        let text = std::fs::read_to_string(path).unwrap_or_default();
        let foreign = |made: &str| {
            made.split(';').next().is_some_and(|one| one.contains("WebviewUrl::External("))
        };
        let within = text.split("[cfg(test)]").next().unwrap_or_default();
        if makes.iter().any(|one| text.contains(one))
            || !within.split("WebviewBuilder::new(").skip(1).all(foreign)
        {
            places.push(name);
        }
    }
    assert_eq!(places, ["crates/base/src/window.rs"], "say orden_base::window");
}
#[test]
fn nothing_takes_the_keyboard_or_the_front_past_the_guard() {
    let asks_the_system = [
        "SetForegroundWindow",
        "AllowSetForegroundWindow",
        "BringWindowToTop",
        "SetActiveWindow",
        "SwitchToThisWindow",
        "SetFocus",
        "SendInput",
        "keybd_event",
        "MoveFocus",
        "focus_parent",
    ];
    let mut found = Vec::new();
    for (name, path) in crate::sources() {
        if name == "crates/placement/src/placement.rs"
            || name == "crates/placement/src/foreground.rs"
        {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        if name == "crates/web/src/keyboard.rs" {
            for once in [".set_focus(", "orden_placement::placement::away().is_none()"] {
                assert_eq!(text.matches(once).count(), 1, "keyboard.rs: {once} in one place");
            }
            continue;
        }
        for (at, line) in text.lines().enumerate() {
            let code = line.trim_start();
            if code.starts_with("//") {
                continue;
            }
            let named = asks_the_system.iter().any(|call| {
                code.split(call)
                    .zip(code.split(call).skip(1))
                    .any(|(before, _)| !before.ends_with(|c: char| c.is_alphanumeric() || c == '_'))
            });
            if code.contains(".set_focus(") || named {
                found.push(format!("{name}:{}", at + 1));
            }
        }
    }
    assert!(
        found.is_empty(),
        "the keyboard or the front asked for past `raised` and `keyboard_to`: {found:?}"
    );
}
#[test]
fn nothing_moves_a_window_but_moved_as_it_is() {
    let calls = [".set_position(", ".set_size(", ".set_outer_position("];
    let mut found = Vec::new();
    for (name, path) in crate::sources() {
        if name == "quick_add.rs" {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let code = text.split("mod tests {").next().unwrap_or("");
        for (at, line) in code.lines().enumerate() {
            let line = line.trim_start();
            if !line.starts_with("//") && calls.iter().any(|call| line.contains(call)) {
                found.push(format!("{name}:{}", at + 1));
            }
        }
    }
    let inside_moved =
        found.iter().filter(|at| at.starts_with("crates/placement/src/placement.rs:")).count();
    found.retain(|at| !at.starts_with("crates/placement/src/placement.rs:"));
    assert_eq!(inside_moved, 1, "placement.rs moves a window past `moved_as_it_is`");
    assert!(found.is_empty(), "a window moved past `moved_as_it_is`: {found:?}");
}
#[test]
fn every_page_but_a_tab_is_named_as_orden_s_own_so_it_is_never_taken_for_one() {
    let (mut found, mut checked) = (Vec::new(), 0);
    for (name, path) in crate::sources() {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let code = text.split("mod tests {").next().unwrap_or("");
        let maker = if name == "crates/web/src/web_tabs.rs" { "label_of(" } else { "own_page(" };
        for (at, call) in code.split("WebviewBuilder::new(").skip(1).enumerate() {
            checked += 1;
            let given = call.split(',').next().unwrap_or("").trim();
            let given = given.trim_start_matches('&').trim_end_matches(".clone()");
            let bound = code.lines().any(|line| {
                line.trim_start().starts_with(&format!("let {given} = ")) && line.contains(maker)
            });
            if !bound {
                found.push(format!("{name} #{at}: {given}"));
            }
        }
    }
    assert!(checked >= 4, "the scan found the pages it is about ({checked})");
    assert!(found.is_empty(), "a page built past `web_tabs::own_page`: {found:?}");
}
#[test]
fn no_window_is_built_to_show_the_desk_where_nothing_is_drawn() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let mut through = Vec::new();
    for name in [
        "tauri.conf.json",
        "tauri.linux.conf.json",
        "tauri.macos.conf.json",
        "tauri.windows.conf.json",
    ] {
        let text = std::fs::read_to_string(root.join(name)).expect("the config");
        if text.contains("\"transparent\": true") {
            through.push(name.to_string());
        }
    }
    for (name, path) in crate::sources() {
        if std::fs::read_to_string(&path)
            .unwrap_or_default()
            .contains(concat!(".transparent", "(true)"))
        {
            through.push(name);
        }
    }
    assert!(through.is_empty(), "built to show through: {through:?}");
}
#[test]
fn no_message_to_a_page_is_built_with_its_window_lock_held() {
    let runtime = include_str!("../linux/tauri-runtime-cef/src/webview.rs");
    assert!(
        !runtime.contains("window_id: *self.window_id.lock()"),
        "the lock lives until the message is handled, and focusing a page then deadlocks with any event sent to it: use `current_window()`"
    );
}
#[test]
fn every_program_orden_starts_leaves_what_orden_set_for_itself() {
    let starts = ["Command::new(", "CommandBuilder::new(", "tauri_plugin_opener::open_"];
    let mut found = Vec::new();
    for (name, path) in crate::sources() {
        if name == "crates/base/src/outside.rs" || path.extension().is_none_or(|ext| ext != "rs") {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let lines: Vec<&str> = text.lines().collect();
        for (at, line) in lines.iter().enumerate() {
            let code = line.trim_start();
            let tests = code.starts_with("#[cfg(test)]") || code.starts_with("#[cfg(all(test");
            if tests
                && lines.get(at + 1).is_some_and(|next| {
                    let next = next.trim();
                    next.trim_start_matches("pub ").starts_with("mod ") && next.ends_with('{')
                })
            {
                break;
            }
            let given = code.contains("CommandBuilder::new(") && text.contains("outside::env()");
            if !code.starts_with("//") && !given && starts.iter().any(|one| code.contains(one)) {
                found.push(format!("{name}:{}", at + 1));
            }
        }
    }
    assert!(found.is_empty(), "started past `orden_base::outside`: {found:?}");
}
#[test]
fn a_program_is_started_through_a_copy_of_orden_in_one_place_only() {
    let mut found = crate::sources();
    found.retain(|(_, path)| {
        std::fs::read_to_string(path).is_ok_and(|text| text.contains(concat!(".pre_", "exec(")))
    });
    let found: Vec<_> = found.into_iter().map(|(name, _)| name).collect();
    assert_eq!(found, ["crates/base/src/family.rs"], "a copy that hangs keeps every file of Orden");
}
#[test]
fn what_the_engine_hands_over_is_read_in_one_place_that_gives_it_back() {
    let reads = ["CefStringList", "CefStringMap", "CefStringMultimap"];
    let raw = ["string_list_", "string_map_", "string_multimap_", "string_userfree_"];
    let runtime = crate::app_dir().join("linux/tauri-runtime-cef/src");
    let (mut found, mut lent) = (Vec::new(), 0);
    for (name, path) in crate::sources()
        .into_iter()
        .chain(crate::sources_in(vec![("runtime/".to_owned(), runtime)]))
    {
        if name == "runtime/cef_impl/given.rs" || path.extension().is_none_or(|ext| ext != "rs") {
            continue;
        }
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        for (at, line) in text.lines().enumerate() {
            let unused = line.trim_start().starts_with('_');
            let code =
                if unused { line.replace(": Option<&mut CefStringList>", "") } else { line.into() };
            lent += usize::from(code != line);
            if reads.iter().chain(&raw).any(|one| code.contains(one)) {
                found.push(format!("{name}:{}", at + 1));
            }
        }
    }
    assert!(lent > 3, "the scan found the engine's calls ({lent})");
    assert!(
        found.is_empty(),
        "read it through cef_impl/given.rs: `into_iter` and `Debug` of these types in the cef crate 156.7.0 keep every string they read, and its `CefStringMultimap` keeps the map; once the crate frees both, given.rs can go: {found:?}"
    );
}
