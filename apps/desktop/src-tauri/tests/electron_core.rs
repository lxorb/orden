#![cfg(all(feature = "electron", unix))]

use std::io::{Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::{json, Value};
use tauri_runtime_electron::wire::{
    Bounds, FromShell, MenuRow, Picking, Point, StandIn, SystemItem, ToShell, Transport,
    WebviewCall, WindowCall, PIPE_ENV, PROTOCOL,
};

const ORIGIN: &str = "tauri://localhost/";
const KEY: &str = "const __TAURI_INVOKE_KEY__ = ";

fn core(home: &Path) -> Command {
    let mut core = Command::new(env!("CARGO_BIN_EXE_orden"));
    core.env("HOME", home)
        .env("ORDEN_USAGE", "off")
        .env_remove("XDG_CONFIG_HOME")
        .env_remove("XDG_DATA_HOME")
        .env_remove(PIPE_ENV)
        .stdin(Stdio::null());
    core
}
fn read(stream: &mut UnixStream) -> Option<(ToShell, Vec<u8>)> {
    let mut sizes = [0u8; 8];
    stream.read_exact(&mut sizes).ok()?;
    let head = u32::from_le_bytes([sizes[0], sizes[1], sizes[2], sizes[3]]);
    let body = u32::from_le_bytes([sizes[4], sizes[5], sizes[6], sizes[7]]);
    let mut head = vec![0u8; usize::try_from(head).ok()?];
    stream.read_exact(&mut head).ok()?;
    let mut body = vec![0u8; usize::try_from(body).ok()?];
    stream.read_exact(&mut body).ok()?;
    Some((serde_json::from_slice(&head).expect("a message of the protocol"), body))
}
fn write(stream: &mut UnixStream, message: &FromShell, body: &[u8]) {
    let head = serde_json::to_vec(message).expect("a message");
    let mut frame = Vec::new();
    frame.extend_from_slice(&u32::try_from(head.len()).expect("a head").to_le_bytes());
    frame.extend_from_slice(&u32::try_from(body.len()).expect("a body").to_le_bytes());
    frame.extend_from_slice(&head);
    frame.extend_from_slice(body);
    stream.write_all(&frame).expect("the core still listens");
}
fn canned(message: &ToShell) -> Option<(u64, Value)> {
    let bounds = || json!(Bounds { x: 0, y: 0, width: 1180, height: 760 });
    match message {
        ToShell::WindowCall { id: Some(id), call, .. } => Some((
            *id,
            match call {
                WindowCall::ScaleFactor => json!(1.0),
                WindowCall::InnerBounds | WindowCall::OuterBounds => bounds(),
                WindowCall::GetTitle => json!("Orden"),
                _ => json!(false),
            },
        )),
        ToShell::WebviewCall { id: Some(id), call, .. } => Some((
            *id,
            match call {
                WebviewCall::GetUrl => json!(ORIGIN),
                WebviewCall::Bounds => bounds(),
                _ => json!(false),
            },
        )),
        ToShell::Eval { id: Some(id), .. } => Some((*id, Value::Null)),
        ToShell::Screen { id, .. } => Some((*id, json!([]))),
        ToShell::Cursor { id } => Some((*id, json!(Point { x: 0.0, y: 0.0 }))),
        ToShell::Dark { id } => Some((*id, json!(false))),
        ToShell::Version { id } => Some((*id, json!("156.0"))),
        _ => None,
    }
}
fn until<R>(stream: &mut UnixStream, mut pick: impl FnMut(&ToShell) -> Option<R>) -> R {
    loop {
        let (message, _) = read(stream).expect("the core left before it said this");
        if let Some((id, value)) = canned(&message) {
            write(stream, &FromShell::Reply { id, value }, &[]);
        }
        if let Some(found) = pick(&message) {
            return found;
        }
    }
}
fn told(
    stream: &mut UnixStream,
    webview: u32,
    key: &str,
    command: &str,
    payload: Value,
    callback: u32,
) {
    let message = json!({
        "cmd": command,
        "callback": callback,
        "error": callback + 1,
        "payload": payload,
        "options": null,
        "__TAURI_INVOKE_KEY__": key,
    });
    write(
        stream,
        &FromShell::Post { webview: Some(webview), url: ORIGIN.to_owned() },
        message.to_string().as_bytes(),
    );
}
fn answered(stream: &mut UnixStream, callback: u32) -> String {
    let (ok, failed) =
        (format!("runCallback({callback},"), format!("runCallback({},", callback + 1));
    until(stream, |message| match message {
        ToShell::Eval { script, .. } if script.contains(&ok) || script.contains(&failed) => {
            Some(script.clone())
        }
        _ => None,
    })
}
fn asked(stream: &mut UnixStream, webview: u32, key: &str, command: &str, callback: u32) -> String {
    told(stream, webview, key, command, json!({ "channel": "stable" }), callback);
    answered(stream, callback)
}
fn made(stream: &mut UnixStream, webview: u32, key: &str, payload: Value, callback: u32) -> u64 {
    told(stream, webview, key, "plugin:menu|new", payload, callback);
    let said = answered(stream, callback);
    let rest = said.split_once(&format!("runCallback({callback},")).expect("a made row").1;
    let rest = rest.split_once('[').expect("a row's number and name").1;
    rest.split_once(',').expect("a number").0.trim().parse().expect("a number")
}
#[test]
fn without_a_shell_the_core_says_so_and_leaves() {
    let home = tempfile::tempdir().expect("a home");
    let ran = core(home.path()).output().expect("the core");
    let said = String::from_utf8_lossy(&ran.stderr);
    assert_eq!(ran.status.code(), Some(2), "{said}");
    assert!(said.contains("Electron shell") && said.contains(PIPE_ENV), "{said}");
}

#[test]
#[allow(
    clippy::too_many_lines,
    reason = "one start of the core serves every question of the shell"
)]
fn the_shell_is_greeted_and_dialogs_menus_spelling_and_a_restart_are_its_own() {
    let home = tempfile::tempdir().expect("a home");
    let at = home.path().join("shell.sock");
    let listener = UnixListener::bind(&at).expect("a socket");
    let mut running = core(home.path())
        .env(PIPE_ENV, &at)
        .args(["--kept", "orden://open?path=Idea.md"])
        .spawn()
        .expect("the core");
    let (mut stream, _) = listener.accept().expect("the core's call");
    let (hello, _) = read(&mut stream).expect("a hello");
    let ToShell::Hello { protocol, transport, .. } = hello else {
        panic!("the first message was {hello:?}");
    };
    assert_eq!((protocol, transport), (PROTOCOL, Transport::PostMessage));
    write(&mut stream, &FromShell::Welcome { protocol: PROTOCOL, pid: Some(1) }, &[]);
    let (webview, key) = until(&mut stream, |message| match message {
        ToShell::WebviewCreate { webview, label, scripts, .. } if label == "main" => {
            let key = scripts.iter().find_map(|one| {
                let rest = one.script.split_once(KEY)?.1;
                let rest = rest.strip_prefix("JSON.parse('").unwrap_or(rest);
                Some(rest.strip_prefix('"')?.split_once('"')?.0.to_owned())
            });
            Some((*webview, key.expect("the page's invoke key")))
        }
        _ => None,
    });
    let root = asked(&mut stream, webview, &key, "spaces_root", 11);
    assert!(root.contains("runCallback(11,") && root.contains("Spaces"), "{root}");
    let update = asked(&mut stream, webview, &key, "check_update", 21);
    assert!(update.contains("runCallback(22,") && update.contains("its own updates"), "{update}");
    let plugin = asked(&mut stream, webview, &key, "plugin:updater|check", 31);
    assert!(plugin.contains("runCallback(32,"), "{plugin}");
    let away = home.path().join("Away");
    std::fs::create_dir(&away).expect("a folder");
    let file = away.join("Chosen.md");
    let content = json!({ "path": file, "content": "words" });
    told(&mut stream, webview, &key, "write_note", content.clone(), 51);
    assert!(answered(&mut stream, 51).contains("runCallback(52,"));
    let options = json!({ "options": { "defaultPath": "Chosen.md", "filters": [] } });
    told(&mut stream, webview, &key, "plugin:dialog|save", options, 61);
    let (id, window) = until(&mut stream, |message| match message {
        ToShell::Pick { id, window, pick } if pick.picking == Picking::Save => Some((*id, *window)),
        _ => None,
    });
    assert!(window.is_some());
    write(&mut stream, &FromShell::Reply { id, value: json!([file]) }, &[]);
    let saved = answered(&mut stream, 61);
    assert!(saved.contains("runCallback(61,") && saved.contains("Chosen.md"), "{saved}");
    told(&mut stream, webview, &key, "write_note", content, 71);
    assert!(answered(&mut stream, 71).contains("runCallback(71,"));
    assert_eq!(std::fs::read_to_string(&file).expect("the chosen file"), "words");
    told(
        &mut stream,
        webview,
        &key,
        "plugin:dialog|open",
        json!({ "options": { "directory": true } }),
        81,
    );
    let id = until(&mut stream, |message| match message {
        ToShell::Pick { id, pick, .. } if pick.picking == Picking::Folder => Some(*id),
        _ => None,
    });
    write(&mut stream, &FromShell::Reply { id, value: Value::Null }, &[]);
    let none = answered(&mut stream, 81);
    assert!(none.contains("runCallback(81,") && none.contains("null"), "{none}");
    let item = made(
        &mut stream,
        webview,
        &key,
        json!({
            "kind": "Check",
            "options": { "id": "main/view.1", "text": "Reading", "checked": true, "accelerator": "Cmd+E" },
            "handler": "__CHANNEL__:9001",
        }),
        101,
    );
    let quit = made(
        &mut stream,
        webview,
        &key,
        json!({
            "kind": "Predefined",
            "options": { "item": "Quit", "text": "Quit Orden" },
            "handler": "__CHANNEL__:9002",
        }),
        111,
    );
    let view = made(
        &mut stream,
        webview,
        &key,
        json!({
            "kind": "Submenu",
            "options": {
                "id": "main/view",
                "text": "View",
                "items": [[item, "Check"], [quit, "Predefined"]],
            },
            "handler": "__CHANNEL__:9003",
        }),
        121,
    );
    let menu = made(
        &mut stream,
        webview,
        &key,
        json!({
            "kind": "Menu",
            "options": { "items": [[view, "Submenu"]] },
            "handler": "__CHANNEL__:9004",
        }),
        131,
    );
    told(&mut stream, webview, &key, "plugin:menu|set_as_app_menu", json!({ "rid": menu }), 141);
    let rows = |checked: bool| {
        vec![MenuRow::Submenu {
            id: "main/view".to_owned(),
            text: "View".to_owned(),
            enabled: true,
            rows: vec![
                MenuRow::Item {
                    id: "main/view.1".to_owned(),
                    text: "Reading".to_owned(),
                    enabled: true,
                    checked: Some(checked),
                    accelerator: Some("Cmd+E".to_owned()),
                },
                MenuRow::System {
                    id: "row-1".to_owned(),
                    item: SystemItem::Quit,
                    text: Some("Quit Orden".to_owned()),
                },
            ],
            role: None,
        }]
    };
    let shown = until(&mut stream, |message| match message {
        ToShell::Menu { rows } => Some(rows.clone()),
        _ => None,
    });
    assert_eq!(shown, rows(true));
    let unchecked = json!({ "rid": item, "kind": "Check", "checked": false });
    told(&mut stream, webview, &key, "plugin:menu|set_checked", unchecked, 151);
    let shown = until(&mut stream, |message| match message {
        ToShell::Menu { rows } => Some(rows.clone()),
        _ => None,
    });
    assert_eq!(shown, rows(false));
    write(&mut stream, &FromShell::MenuPicked { id: "main/view.1".to_owned() }, &[]);
    until(&mut stream, |message| match message {
        ToShell::Eval { script, .. } if script.contains("9001") => Some(()),
        _ => None,
    });
    let undo = json!({ "action": "selectAll" });
    told(&mut stream, webview, &key, "hand_to_keyboard", undo, 161);
    until(&mut stream, |message| match message {
        ToShell::StandIn { action: StandIn::SelectAll } => Some(()),
        _ => None,
    });
    let spelled = json!({ "languages": ["de-DE", "not a tag"] });
    told(&mut stream, webview, &key, "spell_languages", spelled, 171);
    let languages = until(&mut stream, |message| match message {
        ToShell::Spelling { languages } => Some(languages.clone()),
        _ => None,
    });
    assert_eq!(languages, ["de-DE"]);
    told(&mut stream, webview, &key, "plugin:process|restart", json!({}), 41);
    let args = until(&mut stream, |message| match message {
        ToShell::Relaunch { args } => Some(args.clone()),
        _ => None,
    });
    assert_eq!(args, ["--kept"]);
    let code = until(&mut stream, |message| match message {
        ToShell::Exit { code } => Some(*code),
        _ => None,
    });
    assert_eq!(code, i32::MAX);
    stream.shutdown(std::net::Shutdown::Both).expect("a hang up");
    assert!(running.wait().expect("the core's end").code().is_some());
}

#[test]
fn the_updater_is_registered_only_beside_cef() {
    let source = include_str!("../src/lib.rs");
    let at = source.find(".plugin(tauri_plugin_updater::").expect("the updater's registration");
    let before = &source[..at];
    let guard = before.rfind("#[cfg(").expect("a guard");
    assert!(
        before[guard..].starts_with("#[cfg(not(feature = \"electron\"))]"),
        "{}",
        &before[guard..]
    );
    assert_eq!(source.matches("tauri_plugin_updater::").count(), 1);
}
