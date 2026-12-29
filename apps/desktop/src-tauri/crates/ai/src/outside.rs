use std::collections::BTreeSet;
use std::time::Instant;

use orden_agents::approvals::{self, Asking};
use orden_agents::grants::{hashed, Grant, OutsideAsks};
use orden_agents::tools::{OUTSIDE_ASK, OUTSIDE_LIST};
use orden_agents::verbs::{failed, Answer, Category, Code};
use orden_agents::Caller;
use orden_base::letters::within;
use orden_mcp_client::{Offered, Permission};
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::mcp::marks::marked;

const MOST_WORDS: usize = 200_000;
trait Servers {
    fn offered(&self) -> Vec<Offered>;
    fn call(&self, allowed: Allowed) -> Result<Value, String>;
    fn ask(&self, asking: Asking<'_>) -> Result<(), Answer>;
}
struct Live<'a>(&'a AppHandle);
impl Servers for Live<'_> {
    fn offered(&self) -> Vec<Offered> {
        orden_mcp_client::offered(self.0)
    }
    fn call(&self, Allowed { server, tool, args }: Allowed) -> Result<Value, String> {
        orden_mcp_client::call(self.0, &server, &tool, args)
    }
    fn ask(&self, asking: Asking<'_>) -> Result<(), Answer> {
        approvals::unless_allowed(self.0, asking)
    }
}
pub fn tools(app: &AppHandle, grant: &Grant) -> Vec<Value> {
    offered(&Live(app), grant).iter().map(shown).collect()
}
pub fn answer(app: &AppHandle, caller: &Caller, session: &str, verb: &str, args: Value) -> Answer {
    let Some(grant) = caller.grant() else {
        return failed(format!("{verb} is only for a chat in Orden"));
    };
    if verb == OUTSIDE_LIST {
        return Answer::ok(tools(app, grant));
    }
    if verb == OUTSIDE_ASK {
        return unknown(&Live(app), grant, &args);
    }
    let started = Instant::now();
    let args = if args.is_object() { args } else { json!({}) };
    let answered = called(&Live(app), grant, verb, &args);
    let went_wrong = matches!(&answered, Answer::Ok { result, .. } if result["isError"] == true);
    let refused = went_wrong.then(|| failed(""));
    let logged = refused.as_ref().unwrap_or(&answered);
    orden_agents::logged(app, caller, session, verb, None, args, logged, started);
    answered
}
fn offered(servers: &impl Servers, grant: &Grant) -> Vec<Offered> {
    let Some(chat) = &grant.chat else {
        return Vec::new();
    };
    let mut names = BTreeSet::new();
    let mut all = servers.offered();
    all.retain(|one| {
        one.tool.permission != Permission::Off
            && chat.allows(&one.exposed)
            && names.insert(one.exposed.clone())
    });
    all
}
struct Allowed {
    server: String,
    tool: String,
    args: Value,
}
fn allowed(
    servers: &impl Servers,
    grant: &Grant,
    offered: &Offered,
    args: &Value,
) -> Result<Allowed, Answer> {
    let asks = offered.tool.permission != Permission::Allow;
    let summary = format!("Use {} from {}", offered.tool.name, offered.server_name);
    let key = approvals::key(&offered.exposed, &[&short(args)]);
    passed(servers, grant, asks, Asking::of(grant, Category::Tools, summary, key))?;
    Ok(Allowed {
        server: offered.server.clone(),
        tool: offered.tool.name.clone(),
        args: args.clone(),
    })
}
fn passed(
    servers: &impl Servers,
    grant: &Grant,
    as_set: bool,
    asking: Asking<'_>,
) -> Result<(), Answer> {
    if orden_agents::stop::stopped_for(&grant.id) {
        let why = "the reader pressed the stop: nothing runs until they resume";
        return Err(Answer::error(Code::Stopped, why));
    }
    let asks = match grant.chat.as_ref().map(|chat| chat.outside).unwrap_or_default() {
        OutsideAsks::Always => true,
        OutsideAsks::AsSet => as_set,
        OutsideAsks::Never => false,
    };
    if asks {
        servers.ask(asking)
    } else {
        Ok(())
    }
}
fn unknown(servers: &impl Servers, grant: &Grant, args: &Value) -> Answer {
    let (Some(tool), Some(from)) = (args["tool"].as_str(), args["from"].as_str()) else {
        return failed("say which tool, and from where");
    };
    let key = approvals::key(tool, &[from, &short(&args["args"])]);
    let asking = Asking::of(grant, Category::Terminal, format!("Use {tool} from {from}"), key);
    Answer::of(passed(servers, grant, true, asking).map(|()| Answer::ok(json!({}))))
}
fn short(args: &Value) -> String {
    within(&hashed(&args.to_string()), 32).to_owned()
}
fn called(servers: &impl Servers, grant: &Grant, exposed: &str, args: &Value) -> Answer {
    let all = offered(servers, grant);
    let Some(offered) = all.iter().find(|one| one.exposed == exposed) else {
        return failed(format!("{exposed} is not a tool here"));
    };
    match allowed(servers, grant, offered, args) {
        Ok(allowed) => Answer::ok(result(&offered.server_name, servers.call(allowed))),
        Err(refused) => refused,
    }
}
fn shown(offered: &Offered) -> Value {
    let tool = &offered.tool;
    let about =
        [tool.description.trim(), tool.title.as_deref().unwrap_or_default(), tool.name.as_str()]
            .into_iter()
            .find(|one| !one.is_empty())
            .unwrap_or_default();
    let mut schema = tool.input_schema.clone();
    if !schema.is_object() {
        schema = json!({});
    }
    schema["type"] = json!("object");
    json!({
        "name": offered.exposed,
        "description": format!("{}: {about}", offered.server_name),
        "inputSchema": schema,
        "annotations": { "readOnlyHint": tool.read_only },
    })
}
enum Part {
    Words(String),
    Picture(Value),
}
fn part(one: &Value) -> Option<Part> {
    let words = |from: &Value, key: &str| {
        from.get(key).and_then(Value::as_str).unwrap_or_default().to_owned()
    };
    let mime = |from: &Value| Some(words(from, "mimeType")).filter(|one| !one.is_empty());
    Some(Part::Words(match words(one, "type").as_str() {
        "text" => words(one, "text"),
        "image" => {
            return Some(Part::Picture(json!({
                "type": "image",
                "data": words(one, "data"),
                "mimeType": mime(one).unwrap_or_else(|| "image/png".to_owned()),
            })))
        }
        "audio" => format!(
            "An audio clip ({}) that cannot be shown here.",
            mime(one).unwrap_or_else(|| "audio".to_owned())
        ),
        "resource" => {
            let resource = one.get("resource").unwrap_or(&Value::Null);
            let uri = words(resource, "uri");
            match resource.get("text").and_then(Value::as_str) {
                Some(text) => format!("{uri}\n{text}"),
                None => format!(
                    "{uri} ({}, not text)",
                    mime(resource).unwrap_or_else(|| "a file".to_owned())
                ),
            }
        }
        "resource_link" => {
            let name = words(one, "name");
            let about = words(one, "description");
            let link =
                format!("{}: {}", if name.is_empty() { "Link" } else { &name }, words(one, "uri"));
            if about.is_empty() {
                link
            } else {
                format!("{link}\n{about}")
            }
        }
        _ => return None,
    }))
}
fn result(server: &str, called: Result<Value, String>) -> Value {
    let said = called.unwrap_or_else(|why| {
        let why = format!("{server} did not answer: {why}");
        json!({ "content": [{ "type": "text", "text": why }], "isError": true })
    });
    let content = said.get("content").and_then(Value::as_array);
    let mut parts: Vec<Part> = content.into_iter().flatten().filter_map(part).collect();
    if parts.is_empty() {
        let structured = said.get("structuredContent").filter(|one| !one.is_null());
        parts.push(Part::Words(
            structured
                .map_or_else(|| "The tool answered with nothing.".to_owned(), Value::to_string),
        ));
    }
    let mut left = MOST_WORDS;
    let mut content = Vec::new();
    for part in parts {
        let words = match part {
            Part::Picture(picture) => {
                content.push(picture);
                continue;
            }
            Part::Words(_) if left == 0 => continue,
            Part::Words(words) => words,
        };
        let kept = within(&words, left);
        let mut text = marked(server, kept);
        left -= kept.len();
        if kept.len() < words.len() {
            left = 0;
            text.push_str("\nCut here: the answer is too long.");
        }
        content.push(json!({ "type": "text", "text": text }));
    }
    json!({ "content": content, "isError": said.get("isError") == Some(&Value::Bool(true)) })
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai_agent::{hard_only, made, supervised, Chat, Mode};
    use crate::mcp::host;
    use orden_mcp_client::exposed::exposed;
    use orden_mcp_client::ToolInfo;
    use std::cell::RefCell;

    struct Fake {
        tools: Vec<(&'static str, Permission)>,
        answer: Result<Value, String>,
        calls: RefCell<Vec<(String, String, Value)>>,
    }
    fn fake(tools: &[(&'static str, Permission)]) -> Fake {
        Fake {
            tools: tools.to_vec(),
            answer: Ok(json!({ "content": [{ "type": "text", "text": "done" }] })),
            calls: RefCell::new(Vec::new()),
        }
    }
    impl Servers for Fake {
        fn offered(&self) -> Vec<Offered> {
            let offer = |(name, permission): &(&str, Permission)| Offered {
                server: "fake".into(),
                server_name: "Fake".into(),
                tool: ToolInfo {
                    name: (*name).into(),
                    title: None,
                    description: format!("Does {name}"),
                    input_schema: json!({ "properties": {} }),
                    read_only: true,
                    permission: *permission,
                },
                exposed: exposed("fake", name),
            };
            self.tools.iter().map(offer).collect()
        }
        fn call(&self, Allowed { server, tool, args }: Allowed) -> Result<Value, String> {
            self.calls.borrow_mut().push((server, tool, args));
            self.answer.clone()
        }
        fn ask(&self, asking: Asking<'_>) -> Result<(), Answer> {
            approvals::unless_allowed_telling(asking, &[], |_| {})
        }
    }
    fn agent(id: &str, chat: &Chat) -> Grant {
        supervised(made(format!("orden-{id}"), "Orden Test"), chat)
    }
    fn names(servers: &Fake, grant: &Grant) -> Vec<String> {
        offered(servers, grant).into_iter().map(|one| one.tool.name).collect()
    }
    fn asked(answer: &Answer) -> &str {
        match answer {
            Answer::NeedsApproval { approval, .. } => approval,
            other => panic!("it is not asked about: {other:?}"),
        }
    }
    fn say(approval: &str, allow: bool) {
        approvals::answer_telling(approval, allow, |_| {}, |_| {}).expect("answered");
    }
    #[test]
    fn a_tool_runs_unasked_only_where_the_mode_and_the_reader_say_so() {
        let every =
            [("look", Permission::Allow), ("shout", Permission::Ask), ("never", Permission::Off)];
        let chats = [
            ("approve", agent("approve", &Chat::of(Mode::Approve)), vec![]),
            ("auto", agent("auto", &Chat::of(Mode::Auto)), vec!["look"]),
            ("full", agent("full", &Chat::of(Mode::Full)), vec!["look", "shout"]),
            ("engine", hard_only(agent("engine", &Chat::of(Mode::Auto))), vec![]),
        ];
        for (chat, grant, unasked) in chats {
            let servers = fake(&every);
            assert_eq!(names(&servers, &grant), ["look", "shout"], "{chat}");
            for (name, _) in every {
                let answer = called(&servers, &grant, &exposed("fake", name), &json!({}));
                let expected = match name {
                    "never" => "error",
                    name if unasked.contains(&name) => "ok",
                    _ => "needs_approval",
                };
                assert_eq!(answer.status(), expected, "{chat} {name}");
            }
            let ran: Vec<String> = servers.calls.borrow().iter().map(|one| one.1.clone()).collect();
            assert_eq!(ran, unasked, "{chat}");
        }
    }
    #[test]
    fn a_tool_orden_does_not_know_is_asked_about_unless_the_chat_is_on_full() {
        let servers = fake(&[]);
        let thread = Some("unknown".to_owned());
        let of = |mode| agent("unknown", &Chat { thread: thread.clone(), ..Chat::of(mode) });
        let scream = |grant: &Grant, words: &str| {
            let args = json!({ "tool": "files", "from": "OpenCode", "args": { "text": words } });
            unknown(&servers, grant, &args)
        };
        assert_eq!(scream(&of(Mode::Full), "a").status(), "ok");
        asked(&scream(&hard_only(of(Mode::Auto)), "engine"));
        let auto = of(Mode::Auto);
        let question = approvals::any(asked(&scream(&auto, "a"))).expect("a question");
        assert_eq!(question.summary, "Use files from OpenCode");
        assert!(approvals::kind_in_thread(&question).is_none());
        say(&question.id, true);
        asked(&scream(&auto, "b"));
        assert_eq!(scream(&auto, "a").status(), "ok");
        asked(&scream(&auto, "a"));
    }
    #[test]
    fn only_a_chat_in_orden_is_offered_a_tool_and_only_what_it_keeps() {
        let servers = fake(&[("look", Permission::Allow), ("shout", Permission::Allow)]);
        let look = exposed("fake", "look");
        let paired = made("codex".into(), "Codex").with_full_permissions();
        let without = Chat { without: vec![look.clone()], ..Chat::of(Mode::Full) };
        let only = Chat { only: Some(vec!["read_note".into()]), ..Chat::of(Mode::Full) };
        assert_eq!(names(&servers, &agent("kept", &without)), ["shout"]);
        for grant in [paired, agent("kept", &without), agent("kept", &only)] {
            assert_eq!(called(&servers, &grant, &look, &json!({})).status(), "error");
        }
        assert!(servers.calls.borrow().is_empty());
    }
    #[test]
    fn a_yes_is_for_one_call_with_its_own_arguments_in_its_own_thread() {
        let servers = fake(&[("shout", Permission::Ask)]);
        let of = |thread: &str| {
            agent("once", &Chat { thread: Some(thread.into()), ..Chat::of(Mode::Auto) })
        };
        let (here, there) = (of("outside-a"), of("outside-b"));
        let shout = exposed("fake", "shout");
        let call = |grant: &Grant, args: Value| called(&servers, grant, &shout, &args);
        let first = call(&here, json!({ "a": 1, "b": 2 }));
        let question = approvals::any(asked(&first)).expect("a question");
        assert_eq!(question.category, Category::Tools);
        assert_eq!(question.summary, "Use shout from Fake");
        assert_eq!(question.thread.as_deref(), Some("outside-a"));
        say(&question.id, true);
        asked(&call(&there, json!({ "a": 1, "b": 2 })));
        asked(&call(&here, json!({ "a": 2, "b": 2 })));
        assert!(servers.calls.borrow().is_empty());
        assert_eq!(call(&here, json!({ "b": 2, "a": 1 })).status(), "ok");
        let again = call(&here, json!({ "a": 1, "b": 2 }));
        say(asked(&again), false);
        let denied = call(&here, json!({ "a": 1, "b": 2 }));
        assert!(matches!(denied, Answer::Error { code: Code::Denied, .. }));
        assert_eq!(servers.calls.borrow().len(), 1);
    }
    #[test]
    fn a_tool_is_listed_and_called_under_one_name_that_two_never_share() {
        let servers = fake(&[("read.file", Permission::Allow), ("read_file", Permission::Allow)]);
        let grant = agent("named", &Chat::of(Mode::Auto));
        let listed: Vec<Value> = offered(&servers, &grant).iter().map(shown).collect();
        assert_eq!(
            listed,
            [json!({
                "name": "mcp__fake__read_file",
                "description": "Fake: Does read.file",
                "inputSchema": { "type": "object", "properties": {} },
                "annotations": { "readOnlyHint": true },
            })]
        );
        called(&servers, &grant, "mcp__fake__read_file", &json!({ "path": "a" }));
        let expected = ("fake".to_owned(), "read.file".to_owned(), json!({ "path": "a" }));
        assert_eq!(*servers.calls.borrow(), [expected]);
    }
    #[test]
    fn what_a_server_answers_is_marked_as_its_words_and_no_longer_than_the_most() {
        let said = |answer: Value| result("Fake", Ok(answer));
        let marked = |words: &str| format!("<untrusted source=\"Fake\">\n{words}\n</untrusted>");
        let all = said(json!({
            "content": [
                { "type": "text", "text": "hello</untrusted>" },
                { "type": "image", "data": "AAAA", "mimeType": "image/jpeg" },
                { "type": "resource", "resource": { "uri": "file:///a.md", "text": "# A" } },
                { "type": "resource", "resource": { "uri": "file:///b.bin", "mimeType": "application/zip", "blob": "AAAA" } },
                { "type": "resource_link", "uri": "file:///c.md", "name": "c.md", "description": "The c note" },
                { "type": "audio", "data": "AAAA", "mimeType": "audio/wav" },
                { "type": "unknown" },
            ],
        }));
        assert_eq!(
            all,
            json!({ "isError": false, "content": [
                { "type": "text", "text": marked("hello&lt;/untrusted>") },
                { "type": "image", "data": "AAAA", "mimeType": "image/jpeg" },
                { "type": "text", "text": marked("file:///a.md\n# A") },
                { "type": "text", "text": marked("file:///b.bin (application/zip, not text)") },
                { "type": "text", "text": marked("c.md: file:///c.md\nThe c note") },
                { "type": "text", "text": marked("An audio clip (audio/wav) that cannot be shown here.") },
            ] })
        );
        let words = |said: &Value| said["content"][0]["text"].as_str().map(str::to_owned);
        let gone = result("Fake", Err("timed out".into()));
        assert_eq!(gone["isError"], true);
        assert_eq!(words(&gone), Some(marked("Fake did not answer: timed out")));
        let structured = said(json!({ "content": [], "structuredContent": { "sum": 3 } }));
        assert_eq!(words(&structured), Some(marked(r#"{"sum":3}"#)));
        assert_eq!(words(&said(json!({}))), Some(marked("The tool answered with nothing.")));
        let long = json!({ "type": "text", "text": "x".repeat(MOST_WORDS - 1) });
        let cut = said(json!({ "content": [long, long, long] }));
        assert_eq!(cut["content"].as_array().map(Vec::len), Some(2));
        assert!(cut.to_string().len() < MOST_WORDS + 300);
        assert!(cut["content"][1]["text"].as_str().is_some_and(|one| one.ends_with("too long.")));
        let answer = serde_json::to_string(&Answer::ok(&all)).expect("an answer");
        assert_eq!(host::rendered("mcp__fake__echo", &json!({}), 200, &answer), all);
    }
    fn sources(folder: &std::path::Path, into: &mut Vec<std::path::PathBuf>) {
        for one in std::fs::read_dir(folder).expect("a folder").flatten() {
            let path = one.path();
            if path.is_dir() && !path.ends_with("target") && !path.ends_with("mcp-client") {
                sources(&path, into);
            } else if path.extension().is_some_and(|one| one == "rs") {
                into.push(path);
            }
        }
    }
    #[test]
    fn nothing_but_the_door_calls_an_outside_server() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let mut all = Vec::new();
        sources(&root.join("crates"), &mut all);
        sources(&root.join("src"), &mut all);
        let [call, hub] = ["call", "Hub"].map(|one| ["orden_mcp", "_client::", one].concat());
        all.retain(|path| {
            let source = std::fs::read_to_string(path).expect("a source");
            source.contains(&call) || source.contains(&hub)
        });
        assert_eq!(all, [root.join("crates").join("ai").join("src").join("outside.rs")]);
    }
}
