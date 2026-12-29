use orden_base::Held as _;
use std::collections::HashMap;
use std::io;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use super::args::{Effort, Tool, SERVER};
use super::run::{self, Heard, Running};
use super::say::{Image, Message, Say};
use crate::mcp::rpc;
use crate::mcp::server::Session;

enum Asked {
    Window(&'static str),
    Crate(mpsc::Sender<Result<Value, String>>),
}
type Waiting = Arc<Mutex<HashMap<String, Asked>>>;
pub trait Questions: Send + Sync {
    fn asked(&self, id: &str, request: &Value, answer: Box<dyn FnOnce(Value) + Send>);
    fn taken_back(&self, id: &str);
    fn over(&self);
}
#[derive(Clone)]
pub struct Serving {
    pub tools: Arc<Session>,
    pub hello: Value,
    pub card: Option<Arc<dyn Questions>>,
}
pub struct Claude {
    running: Running,
    next: AtomicU64,
    waiting: Waiting,
    serving: Option<Serving>,
}
impl Claude {
    pub fn start(
        command: Command,
        idle: Duration,
        serving: Option<Serving>,
        output: impl Fn(Message) + Send + 'static,
    ) -> io::Result<Self> {
        let waiting = Waiting::default();
        let held = Arc::clone(&waiting);
        let ours = serving.clone();
        let hello = serving.as_ref().map(|one| one.hello.clone());
        let running = run::open(command, idle, move |running, heard| match heard {
            Heard::Line(line) => {
                let asked = |id: &str, request: Option<&Value>| {
                    let card = ours.as_ref().and_then(|one| one.card.as_ref());
                    let Some(request) = request else {
                        return card.into_iter().for_each(|one| one.taken_back(id));
                    };
                    let (running, of) = (running.clone(), id.to_owned());
                    answered(ours.as_ref(), id, request, move |answer| {
                        let _ = running.write_line(&response_line(&of, answer));
                    });
                };
                if let Some(message) = read(&line, &held, asked) {
                    output(message);
                }
            }
            Heard::End(ended) => {
                for (_, asked) in held.held().drain() {
                    if let Asked::Crate(sent) = asked {
                        let _ = sent.send(Err("Claude Code ended".to_owned()));
                    }
                }
                if let Some(card) = ours.as_ref().and_then(|one| one.card.as_ref()) {
                    card.over();
                }
                output(Message::End(ended));
            }
        })?;
        let claude = Self { running, next: AtomicU64::new(1), waiting, serving };
        if let Some(hello) = hello {
            claude.running.write_line(&claude.control(hello, None))?;
        }
        Ok(claude)
    }
    fn relisted(&self) {
        if let Some(serving) = &self.serving {
            serving.tools.refreshed(|message| {
                let rung =
                    json!({ "subtype": "mcp_message", "server_name": SERVER, "message": message });
                let _ = self.running.write_line(&self.control(rung, None));
            });
        }
    }
    pub fn stop(&self) {
        self.running.stop();
    }
    pub fn say(&self, say: &Say) -> Result<(), String> {
        if matches!(say, Say::Turn { .. } | Say::Command { .. }) {
            self.relisted();
        }
        let line = match say {
            Say::Turn { text, images } => message(words(text, images)),
            Say::Command { text, images, command } => commanded(text, images, command),
            Say::Steer { text } => message(words(text, &[])),
            Say::Interrupt => self.control(json!({ "subtype": "interrupt" }), None),
            Say::Model { model } => {
                self.control(json!({ "subtype": "set_model", "model": model }), Some("model"))
            }
            Say::Effort { effort } => {
                return self.ask(effort_set(*effort)?, super::TELLING).map(drop)
            }
            Say::Fast { .. } => return Err("Claude Code has no fast mode headless".into()),
        };
        self.running
            .write_line(&line)
            .map_err(|error| format!("Claude Code is not listening: {error}"))
    }
    pub fn ask(&self, request: Value, patience: Duration) -> Result<Value, String> {
        let (sent, answer) = mpsc::channel();
        let id = self.id();
        self.waiting.held().insert(id.clone(), Asked::Crate(sent));
        self.running.write_line(&control_line(&id, request)).map_err(|error| error.to_string())?;
        answer.recv_timeout(patience).map_err(|_| "Claude Code did not answer".to_owned())?
    }
    pub fn close_input(&self) {
        self.running.close_input();
    }
    fn id(&self) -> String {
        format!("orden-{}", self.next.fetch_add(1, Ordering::SeqCst))
    }
    fn control(&self, request: Value, to: Option<&'static str>) -> String {
        let id = self.id();
        if let Some(to) = to {
            self.waiting.held().insert(id.clone(), Asked::Window(to));
        }
        control_line(&id, request)
    }
}
fn control_line(id: &str, request: Value) -> String {
    json!({ "type": "control_request", "request_id": id, "request": request }).to_string()
}
fn words(text: &str, images: &[Image]) -> Vec<Value> {
    let mut content: Vec<Value> = images
        .iter()
        .map(|image| {
            json!({
                "type": "image",
                "source": { "type": "base64", "media_type": image.mime, "data": image.data },
            })
        })
        .collect();
    let words = if text.trim_start().starts_with('/') {
        format!(" {}", text.trim_start())
    } else {
        text.to_owned()
    };
    content.push(json!({ "type": "text", "text": words }));
    content
}
fn commanded(text: &str, images: &[Image], command: &str) -> String {
    let mut content = words(text, images);
    if text.is_empty() {
        content.pop();
    }
    content.push(json!({ "type": "text", "text": command }));
    message(content)
}
fn message(content: Vec<Value>) -> String {
    json!({
        "type": "user",
        "message": { "role": "user", "content": content },
        "parent_tool_use_id": null,
    })
    .to_string()
}
fn read(line: &str, held: &Waiting, asked: impl Fn(&str, Option<&Value>)) -> Option<Message> {
    let event: Value = match serde_json::from_str(line) {
        Ok(event) => event,
        Err(_) => return Some(Message::Line { line: line.to_owned() }),
    };
    match event["type"].as_str() {
        Some("control_response") => {
            let response = &event["response"];
            let id = response["request_id"].as_str().unwrap_or_default();
            let waiting = held.held().remove(id)?;
            let error = (response["subtype"] == "error")
                .then(|| response["error"].as_str().unwrap_or("Claude Code refused").to_owned());
            let result = response.get("response").cloned().unwrap_or(Value::Null);
            match waiting {
                Asked::Window(to) => Some(Message::Reply { to: to.to_owned(), result, error }),
                Asked::Crate(sent) => {
                    let _ = sent.send(error.map_or(Ok(result), Err));
                    None
                }
            }
        }
        Some("control_request" | "control_cancel_request") => {
            if let Some(id) = event["request_id"].as_str() {
                asked(id, event.get("request"));
            }
            None
        }
        _ => Some(Message::Line { line: line.to_owned() }),
    }
}
fn answered(
    serving: Option<&Serving>,
    id: &str,
    request: &Value,
    answer: impl FnOnce(Result<Value, &'static str>) + Send + 'static,
) {
    let tools = serving.map(|one| &one.tools).filter(|_| request["server_name"] == SERVER);
    match (request["subtype"].as_str(), tools) {
        (Some("mcp_message"), Some(serving)) => {
            let message = &request["message"];
            let said = |message| Ok(json!({ "mcp_response": message }));
            if message.get("id").is_some() {
                serving.hear(rpc::read_value(message), move |reply| answer(said(reply)));
            } else {
                serving.hear(rpc::read_value(message), drop);
                answer(said(rpc::answer(&json!(0), json!({}))));
            }
        }
        (Some("can_use_tool"), _) => match serving.and_then(|one| one.card.as_ref()) {
            Some(card) => card.asked(id, request, Box::new(|reply| answer(Ok(reply)))),
            None => {
                answer(Ok(json!({ "behavior": "deny", "message": "Orden asks at its own tools" })));
            }
        },
        _ => answer(Err("not answered by Orden")),
    }
}
fn response_line(id: &str, answer: Result<Value, &str>) -> String {
    let response = match answer {
        Ok(response) => json!({ "subtype": "success", "request_id": id, "response": response }),
        Err(error) => json!({ "subtype": "error", "request_id": id, "error": error }),
    };
    json!({ "type": "control_response", "response": response }).to_string()
}
fn effort_set(effort: Option<Effort>) -> Result<Value, String> {
    let level = effort.map(|one| one.word(Tool::ClaudeCode)).transpose()?;
    Ok(json!({ "subtype": "apply_flag_settings", "settings": { "effortLevel": level } }))
}
#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(line: &str) -> Value {
        serde_json::from_str(line).expect("JSON")
    }
    #[test]
    fn a_turn_is_a_user_message_with_its_pictures_first() {
        let image = Image { mime: "image/png".into(), data: "iVBO".into() };
        let content = words("what is this", &[image]);
        assert_eq!(parsed(&message(content.clone()))["type"], "user");
        assert_eq!(content[0]["type"], "image");
        assert_eq!(content[0]["source"]["media_type"], "image/png");
        assert_eq!(content[1]["text"], "what is this");
    }
    #[test]
    fn the_reader_s_slash_is_words_not_a_command() {
        assert_eq!(words("/clear everything", &[])[0]["text"], " /clear everything");
        assert_eq!(words("  /model opus", &[])[0]["text"], " /model opus");
    }
    #[test]
    fn a_command_is_the_last_thing_said_and_stands_as_it_was_typed() {
        let told =
            |text: &str| parsed(&commanded(text, &[], "/tidy up"))["message"]["content"].clone();
        assert_eq!(told(""), json!([{ "type": "text", "text": "/tidy up" }]));
        assert_eq!(told("before")[0]["text"], "before");
        assert_eq!(told("before")[1]["text"], "/tidy up");
    }
    #[test]
    fn effort_is_a_setting_and_never_a_message_with_an_answer_of_its_own() {
        let asked = effort_set(Some(Effort::Xhigh)).expect("request");
        assert_eq!(asked["subtype"], "apply_flag_settings");
        assert_eq!(asked["settings"]["effortLevel"], "xhigh");
        let asked = effort_set(None).expect("request");
        assert_eq!(asked["settings"], json!({ "effortLevel": null }));
        assert!(effort_set(Some(Effort::Off)).is_err());
    }
    #[test]
    fn a_reply_goes_to_who_asked_and_a_request_of_its_own_is_refused() {
        let held = Waiting::default();
        held.held().insert("orden-1".into(), Asked::Window("context"));
        let (sent, answers) = mpsc::channel();
        let said = |line: &str| {
            read(line, &held, |id, request| {
                let (sent, of) = (sent.clone(), id.to_owned());
                answered(None, id, request.expect("a request"), move |one| {
                    sent.send(parsed(&response_line(&of, one))).expect("the test");
                });
            })
        };
        let reply = r#"{"type":"control_response","response":{"subtype":"success","request_id":"orden-1","response":{"totalTokens":5}}}"#;
        let result = json!({ "totalTokens": 5 });
        assert_eq!(said(reply), Some(Message::Reply { to: "context".into(), result, error: None }));
        assert_eq!(said(reply), None, "nobody asked twice");
        let asked =
            r#"{"type":"control_request","request_id":"x","request":{"subtype":"can_use_tool"}}"#;
        assert_eq!(said(asked), None);
        assert_eq!(
            answers.try_recv().expect("answered")["response"]["response"]["behavior"],
            "deny"
        );
        let line = r#"{"type":"assistant","message":{"content":[]}}"#;
        assert_eq!(said(line), Some(Message::Line { line: line.into() }));
    }
}
