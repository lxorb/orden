use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type TabId = String;
pub type Ref = String;
macro_rules! words {
    ($( $(#[$how:meta])* enum $name:ident { $( $(#[$said:meta])* $word:ident, )* } )*) => { $(
        #[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
        #[serde(rename_all = "snake_case")]
        $(#[$how])*
        pub enum $name { $( $(#[$said])* $word, )* }
        impl $name {
            pub const ALL: &'static [Self] = &[$( Self::$word, )*];
        }
    )* };
}
macro_rules! asked {
    ($( $(#[$how:meta])* struct $name:ident { $( $(#[$said:meta])* $field:ident: $type:ty, )* } )*) => { $(
        $(#[$how])*
        #[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
        #[serde(deny_unknown_fields)]
        pub struct $name { $( $(#[$said])* pub $field: $type, )* }
    )* };
}
macro_rules! told {
    ($( $(#[$how:meta])* struct $name:ident { $( $(#[$said:meta])* $field:ident: $type:ty, )* } )*) => { $(
        #[serde_with::skip_serializing_none]
        #[derive(Clone, Debug, PartialEq, Serialize)]
        $(#[$how])*
        pub struct $name { $( $(#[$said])* pub $field: $type, )* }
    )* };
}
words! {
    #[derive(Default)]
    enum Store {
        #[default]
        Reader,
        Agent,
        Space,
    }
    enum Moment {
        Load,
        NetworkIdle,
    }
    #[derive(Default)]
    enum ReadAs {
        Text,
        #[default]
        Markdown,
        Article,
    }
    enum CaptureAs {
        Clip,
        Screenshot,
        Pdf,
    }
    #[derive(Default)]
    enum Button {
        #[default]
        Left,
        Right,
        Middle,
    }
    #[derive(Default)]
    enum World {
        #[default]
        Isolated,
        Page,
    }
    enum StorageOp {
        Cookies,
        SetCookie,
        Clear,
        Local,
    }
    #[derive(Default)]
    enum FilesOp {
        #[default]
        Read,
        Write,
        Append,
        List,
        Stat,
        Mkdir,
        Move,
        Copy,
        Delete,
        Search,
        Changes,
    }
    enum FileKind {
        File,
        Folder,
        Link,
    }
    enum ProcessOp {
        Run,
        Start,
        List,
        Read,
        Write,
        Kill,
    }
    enum Ended {
        TimedOut,
        Killed,
    }
    enum AskKind {
        Notice,
        Choice,
        Text,
    }
    enum SystemOp {
        Open,
        Reveal,
        Env,
        Info,
    }
    enum Code {
        UnsupportedOnThisEngine,
        BadArguments,
        NotGranted,
        SiteDenied,
        NoSuchTab,
        NoSuchRef,
        Stopped,
        PasswordField,
        Limit,
        Timeout,
        Failed,
        NoDialog,
        Denied,
    }
    enum DialogKind {
        Alert,
        Confirm,
        Prompt,
        Beforeunload,
        SignIn,
        Certificate,
    }
    enum DownloadState {
        Going,
        Done,
        Failed,
        TooLarge,
    }
    enum Category {
        Paying,
        Sending,
        Publishing,
        Deleting,
        SigningIn,
        Settings,
        Terminal,
        Files,
        Writing,
        Trashing,
        Unread,
        Showing,
        Takeover,
        Pairing,
        Tools,
    }
    enum ApprovalAnswer {
        Pending,
        Allowed,
        Denied,
        Expired,
        Done,
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Modifier {
    Alt,
    Control,
    Meta,
    Shift,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Until {
    Moment(Moment),
    Text {
        text: String,
    },
    Element {
        #[serde(rename = "ref")]
        element: Ref,
    },
    Url {
        url: String,
    },
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum FieldValue {
    Ticked(bool),
    Words(String),
    Options(Vec<String>),
}
asked! {
    struct Nothing {}
    struct OnTab {
        tab: TabId,
    }
    struct Open {
        url: String,
        #[serde(default)]
        store: Store,
        space: Option<String>,
        width: Option<u32>,
        height: Option<u32>,
    }
    struct Navigate {
        tab: TabId,
        url: Option<String>,
        #[serde(default)]
        back: bool,
        #[serde(default)]
        forward: bool,
        #[serde(default)]
        reload: bool,
    }
    struct Wait {
        tab: TabId,
        #[serde(rename = "for")]
        until: Until,
        timeout_ms: Option<u64>,
    }
    struct Snapshot {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Option<Ref>,
        max_chars: Option<usize>,
    }
    struct Find {
        tab: TabId,
        text: Option<String>,
        role: Option<String>,
        name: Option<String>,
    }
    struct Read {
        tab: TabId,
        #[serde(default, rename = "as")]
        shape: ReadAs,
        max_chars: Option<usize>,
    }
    struct Click {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Option<Ref>,
        x: Option<f64>,
        y: Option<f64>,
        #[serde(default)]
        button: Button,
        count: Option<u8>,
        #[serde(default)]
        modifiers: Vec<Modifier>,
    }
    struct Type {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Ref,
        text: String,
        #[serde(default)]
        submit: bool,
        #[serde(default)]
        replace: bool,
    }
    struct Press {
        tab: TabId,
        keys: String,
    }
    struct Scroll {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Option<Ref>,
        #[serde(default)]
        dx: f64,
        #[serde(default)]
        dy: f64,
    }
    struct Select {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Ref,
        values: Vec<String>,
    }
    struct Field {
        #[serde(rename = "ref")]
        element: Ref,
        value: FieldValue,
    }
    struct FillForm {
        tab: TabId,
        fields: Vec<Field>,
    }
    struct Hover {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Ref,
    }
    struct Drag {
        tab: TabId,
        from: Ref,
        to: Ref,
    }
    struct Upload {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Ref,
        files: Vec<String>,
    }
    struct Screenshot {
        tab: TabId,
        #[serde(rename = "ref")]
        element: Option<Ref>,
        #[serde(default)]
        full_page: bool,
        scale: Option<f64>,
    }
    struct Console {
        tab: TabId,
        since: Option<u64>,
        level: Option<String>,
    }
    struct Network {
        tab: TabId,
        since: Option<u64>,
        #[serde(rename = "match")]
        matching: Option<String>,
        #[serde(default)]
        bodies: bool,
    }
    struct Evaluate {
        tab: TabId,
        expression: String,
        #[serde(default)]
        world: World,
    }
    struct AnswerDialog {
        tab: TabId,
        accept: bool,
        text: Option<String>,
        username: Option<String>,
        password: Option<String>,
    }
    #[derive(Default)]
    struct Downloads {
        tab: Option<TabId>,
    }
    #[serde_with::skip_serializing_none]
    struct Cookie {
        name: String,
        value: String,
        domain: Option<String>,
        path: Option<String>,
        expires: Option<f64>,
        #[serde(default)]
        http_only: bool,
        #[serde(default)]
        secure: bool,
    }
    struct Storage {
        tab: TabId,
        op: StorageOp,
        cookie: Option<Cookie>,
    }
    struct Takeover {
        tab: TabId,
        reason: String,
    }
    #[derive(Default)]
    struct Files {
        op: FilesOp,
        path: String,
        to: Option<String>,
        content: Option<String>,
        #[serde(default)]
        base64: bool,
        glob: Option<String>,
        text: Option<String>,
        since: Option<u64>,
        if_rev: Option<String>,
    }
    struct Process {
        op: ProcessOp,
        program: Option<String>,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        env: BTreeMap<String, String>,
        cwd: Option<String>,
        stdin: Option<String>,
        timeout_ms: Option<u64>,
        id: Option<String>,
        since: Option<u64>,
        wait_ms: Option<u64>,
        #[serde(default)]
        close: bool,
    }
    #[derive(Default)]
    struct Http {
        url: String,
        method: Option<String>,
        #[serde(default)]
        headers: BTreeMap<String, String>,
        body: Option<String>,
        #[serde(default)]
        base64: bool,
        save_to: Option<String>,
        timeout_ms: Option<u64>,
    }
    struct System {
        op: SystemOp,
        url: Option<String>,
        path: Option<String>,
    }
    struct ApprovalAsk {
        id: String,
    }
    struct Pair {
        client: String,
        wait_ms: Option<u64>,
    }
    struct AskReader {
        id: Option<String>,
        kind: Option<AskKind>,
        message: Option<String>,
        choices: Option<Vec<String>>,
        placeholder: Option<String>,
        wait_ms: Option<u64>,
    }
}
macro_rules! verbs {
    ($( $(#[$doc:meta])* $name:literal => $variant:ident($args:ty) -> $answer:ty, )*) => {
        #[derive(Clone, Debug, PartialEq)]
        pub enum Verb {
            $( $(#[$doc])* $variant($args), )*
        }
        pub const NAMES: &[&str] = &[$($name),*];
        impl Verb {
            pub fn read(name: &str, args: Value) -> Option<Result<Self, String>> {
                let args = if args.is_null() { Value::Object(Default::default()) } else { args };
                match name {
                    $( $name => Some(
                        serde_json::from_value::<$args>(args)
                            .map(Verb::$variant)
                            .map_err(|error| format!("{}: {error}", $name)),
                    ), )*
                    _ => None,
                }
            }
            pub fn name(&self) -> &'static str {
                match self {
                    $( Verb::$variant(_) => $name, )*
                }
            }
        }
    };
}
verbs! {
    "browser_tabs" => Tabs(Nothing) -> TabList,
    "browser_open" => Open(Open) -> Opened,
    "browser_navigate" => Navigate(Navigate) -> Acted,
    "browser_wait" => Wait(Wait) -> Waited,
    "browser_snapshot" => Snapshot(Snapshot) -> Snapped,
    "browser_find" => Find(Find) -> Found,
    "browser_read" => Read(Read) -> PageText,
    "browser_click" => Click(Click) -> Acted,
    "browser_type" => Type(Type) -> Acted,
    "browser_press" => Press(Press) -> Acted,
    "browser_scroll" => Scroll(Scroll) -> Acted,
    "browser_select" => Select(Select) -> Acted,
    "browser_fill_form" => FillForm(FillForm) -> Acted,
    "browser_hover" => Hover(Hover) -> Acted,
    "browser_drag" => Drag(Drag) -> Acted,
    "browser_upload" => Upload(Upload) -> Acted,
    "browser_screenshot" => Screenshot(Screenshot) -> Picture,
    "browser_console" => Console(Console) -> ConsoleLines,
    "browser_network" => Network(Network) -> Requests,
    "browser_evaluate" => Evaluate(Evaluate) -> Evaluated,
    "browser_dialog" => Dialog(AnswerDialog) -> Acted,
    "browser_downloads" => Downloads(Downloads) -> DownloadList,
    "browser_storage" => Storage(Storage) -> Stored,
    "browser_close" => Close(OnTab) -> Closed,
    "browser_show" => Show(OnTab) -> Acted,
    "browser_takeover" => Takeover(Takeover) -> Acted,
    "files" => Files(Files) -> FilesDone,
    "process" => Process(Process) -> ProcessDone,
    "http" => Http(Http) -> HttpDone,
    "system" => System(System) -> SystemDone,
    "agent_status" => Status(Nothing) -> Status,
    "approval_status" => ApprovalStatus(ApprovalAsk) -> ApprovalState,
    "ask_reader" => AskReader(AskReader) -> Value,
    "agent_pair" => Pair(Pair) -> Paired,
    "agent_bye" => Bye(Nothing) -> Nothing,
}
told! {
    #[derive(Default)]
    struct FilesDone {
        path: String,
        content: Option<String>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        base64: bool,
        picture: Option<Drawn>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        truncated: bool,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        entries: Vec<FileEntry>,
        now: Option<u64>,
        rev: Option<String>,
    }
    #[derive(Deserialize)]
    struct Drawn {
        mime: String,
        data: String,
    }
    struct FileEntry {
        path: String,
        kind: FileKind,
        size: u64,
        modified: u64,
    }
    #[derive(Default)]
    struct ProcessDone {
        id: Option<String>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        running: bool,
        exit: Option<i32>,
        ended: Option<Ended>,
        stdout: Option<String>,
        stderr: Option<String>,
        output: Option<String>,
        next: Option<u64>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        truncated: bool,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        processes: Vec<ProcessEntry>,
    }
    struct ProcessEntry {
        id: String,
        program: String,
        args: Vec<String>,
        started: u64,
        running: bool,
        exit: Option<i32>,
    }
    #[derive(Default)]
    struct HttpDone {
        status: u16,
        url: String,
        headers: BTreeMap<String, String>,
        body: Option<String>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        base64: bool,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        truncated: bool,
        saved: Option<String>,
        size: u64,
    }
    #[derive(Default)]
    struct SystemDone {
        opened: Option<String>,
        #[serde(skip_serializing_if = "BTreeMap::is_empty")]
        env: BTreeMap<String, String>,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        withheld: Vec<String>,
        info: Option<SystemInfo>,
    }
    struct SystemInfo {
        os: String,
        os_version: String,
        arch: String,
        locale: Option<String>,
        app_version: String,
        webview: Option<String>,
        displays: Vec<Display>,
    }
    struct Display {
        name: Option<String>,
        width: u32,
        height: u32,
        scale: f64,
    }
    #[derive(Deserialize)]
    struct Dialog {
        kind: DialogKind,
        message: String,
        default_text: Option<String>,
        url: String,
        open_ms: u64,
    }
    #[derive(Deserialize)]
    struct ReaderTab {
        id: TabId,
        title: String,
        url: String,
        space: Option<String>,
        front: bool,
        on_screen: bool,
    }
    struct AgentTab {
        id: TabId,
        url: String,
        title: String,
        loading: bool,
        store: Store,
        parked: bool,
    }
    struct TabList {
        reader: Vec<ReaderTab>,
        agent: Vec<AgentTab>,
    }
    struct Opened {
        tab: TabId,
        store: Store,
    }
    #[derive(Default)]
    struct Acted {
        url: String,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        opened: Vec<TabId>,
    }
    struct Waited {
        ms: u64,
        url: String,
    }
    struct Snapped {
        url: String,
        title: String,
        text: String,
        truncated: bool,
    }
    #[derive(Deserialize)]
    struct Match {
        #[serde(rename = "ref")]
        element: Ref,
        role: String,
        name: String,
    }
    #[derive(Default, Deserialize)]
    struct Found {
        matches: Vec<Match>,
    }
    struct PageText {
        url: String,
        title: String,
        text: String,
        truncated: bool,
    }
    struct Picture {
        png: String,
        width: u32,
        height: u32,
    }
    #[derive(Default)]
    struct Captured {
        url: String,
        title: String,
        html: Option<String>,
        png: Option<String>,
        pdf: Option<String>,
    }
    struct ConsoleLine {
        seq: u64,
        level: String,
        text: String,
        source: Option<String>,
    }
    struct ConsoleLines {
        lines: Vec<ConsoleLine>,
        next: u64,
    }
    struct Request {
        seq: u64,
        method: String,
        url: String,
        status: Option<u16>,
        kind: String,
        ms: Option<u64>,
        failed: Option<String>,
        body: Option<String>,
    }
    struct Requests {
        requests: Vec<Request>,
        next: u64,
    }
    struct Evaluated {
        value: Value,
    }
    struct Download {
        tab: TabId,
        url: String,
        path: String,
        state: DownloadState,
    }
    struct DownloadList {
        downloads: Vec<Download>,
    }
    #[derive(Default)]
    struct Stored {
        cookies: Option<Vec<Cookie>>,
        local: Option<serde_json::Map<String, Value>>,
    }
    struct Closed {
        tab: TabId,
    }
    struct Approval {
        id: String,
        agent: String,
        name: String,
        category: Category,
        summary: String,
        site: Option<String>,
        tab: Option<TabId>,
        verb: String,
        thread: Option<String>,
        step: Option<String>,
        asked: u64,
        answer: ApprovalAnswer,
    }
    struct ApprovalState {
        approval: Approval,
    }
    struct Question {
        id: String,
        agent: String,
        thread: Option<String>,
        step: Option<String>,
        kind: AskKind,
        message: String,
        choices: Vec<String>,
        placeholder: Option<String>,
    }
    struct Status {
        grant: crate::grants::Grant,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        stopped: bool,
        tabs: Vec<AgentTab>,
        approvals: Vec<Approval>,
    }
    struct Paired {
        agent: String,
        token: String,
    }
}
impl DialogKind {
    pub fn signs_in(self) -> bool {
        matches!(self, DialogKind::SignIn | DialogKind::Certificate)
    }
}
#[serde_with::skip_serializing_none]
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Answer {
    Ok { result: Value, untrusted: Option<String>, dialog: Option<Box<Dialog>> },
    NeedsApproval { approval: String, summary: String },
    Error { code: Code, message: String, dialog: Option<Box<Dialog>> },
}
impl Answer {
    pub fn ok(result: impl Serialize) -> Self {
        Self::said_by(None, result)
    }
    pub fn untrusted(by: String, result: impl Serialize) -> Self {
        Self::said_by(Some(by), result)
    }
    fn said_by(untrusted: Option<String>, result: impl Serialize) -> Self {
        let result = serde_json::to_value(result).unwrap_or(Value::Null);
        Answer::Ok { result, untrusted, dialog: None }
    }
    pub fn error(code: Code, message: impl Into<String>) -> Self {
        Answer::Error { code, message: message.into(), dialog: None }
    }
    pub fn of(done: Result<Self, Self>) -> Self {
        done.unwrap_or_else(|refused| refused)
    }
    #[must_use]
    pub fn with_dialog(mut self, held: Option<Dialog>) -> Self {
        match &mut self {
            Answer::Ok { dialog, .. } | Answer::Error { dialog, .. } => {
                *dialog = held.map(Box::new);
            }
            Answer::NeedsApproval { .. } => {}
        }
        self
    }
    pub fn status(&self) -> &'static str {
        match self {
            Answer::Ok { .. } => "ok",
            Answer::NeedsApproval { .. } => "needs_approval",
            Answer::Error { .. } => "error",
        }
    }
    pub fn from_window(text: &str) -> Self {
        if let Ok(answer) = serde_json::from_str::<Answer>(text) {
            return answer;
        }
        let said: Value = serde_json::from_str(text).unwrap_or_default();
        let message = ["message", "error"]
            .iter()
            .find_map(|key| said.get(key).and_then(Value::as_str))
            .unwrap_or_default();
        let done = match said.get("status").and_then(Value::as_str) {
            Some(status) => status == "ok",
            None => said.get("ok").and_then(Value::as_bool) == Some(true),
        };
        if done {
            Answer::ok(said.get("result").or_else(|| said.get("value")))
        } else {
            Answer::error(Code::Failed, message)
        }
    }
}
pub fn failed(why: impl Into<String>) -> Answer {
    Answer::error(Code::Failed, why)
}
pub fn bad(why: impl Into<String>) -> Answer {
    Answer::error(Code::BadArguments, why)
}
pub fn word(said: impl Serialize) -> String {
    let said = serde_json::to_value(said).ok();
    said.as_ref().and_then(Value::as_str).unwrap_or_default().to_owned()
}
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Event {
    Acting { agent: String, tab: TabId, verb: String },
    Paused { agent: String },
    Resumed { agent: String },
    Asked { approval: Approval },
    Answered { approval: Approval },
    Questioned { question: Question },
    Settled { id: String },
    Show { window: String, tab: TabId, front: bool },
    Tab { agent: String, id: TabId, url: String, title: String },
    Closed { agent: String, id: TabId },
    Stopped { closed: bool },
    Connected { agents: Vec<String> },
    Ended { thread: String },
}
pub mod window {
    pub const READER_TABS: &str = "agent.reader_tabs";
    pub const LEND: &str = "agent.lend";
    pub const STORE_FOR: &str = "agent.store_for";
    pub const MARKDOWN: &str = "agent.markdown";
    pub const MAY_HAND: &str = "agent.may_hand";
    pub const PROGRAM_FREE: &str = "agent.program_free";
    pub const FILE: &str = "agent.file";
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn click(more: Value) -> Click {
        let mut args = json!({ "tab": "a1" });
        args.as_object_mut().expect("arguments").extend(more.as_object().expect("more").clone());
        match Verb::read("browser_click", args) {
            Some(Ok(Verb::Click(click))) => click,
            other => panic!("{other:?}"),
        }
    }
    #[test]
    fn a_window_answer_is_read_by_its_status() {
        let read = Answer::from_window;
        assert_eq!(read(r#"{"ok":true,"status":"ok","result":{"path":"a.md"}}"#).status(), "ok");
        assert_eq!(
            read(
                r#"{"ok":true,"status":"needs_approval","approval":"a17","summary":"Publish Notes"}"#
            ),
            Answer::NeedsApproval { approval: "a17".into(), summary: "Publish Notes".into() }
        );
        assert!(matches!(
            read(r#"{"ok":false,"status":"error","code":"not_granted","message":"no","error":"no"}"#),
            Answer::Error { code: Code::NotGranted, ref message, .. } if message == "no"
        ));
        assert!(matches!(
            read(r#"{"ok":false,"status":"error","code":"nope","message":"why"}"#),
            Answer::Error { code: Code::Failed, ref message, .. } if message == "why"
        ));
        assert_eq!(read(r#"{"ok":true,"value":3}"#).status(), "ok");
        assert!(matches!(
            read(r#"{"ok":false,"error":"gone"}"#),
            Answer::Error { code: Code::Failed, ref message, .. } if message == "gone"
        ));
        assert_eq!(
            read(r#"{"ok":false,"status":"error","code":"failed","message":"\"ok\":true"}"#)
                .status(),
            "error"
        );
        assert_eq!(read("not json").status(), "error");
    }
    #[test]
    fn every_name_is_its_own_verb_and_refuses_what_it_does_not_take() {
        let mut seen = std::collections::HashSet::new();
        for name in NAMES {
            assert!(seen.insert(*name), "{name} is in the table twice");
            let read = Verb::read(name, json!({ "tabb": "a1" }));
            assert!(matches!(read, Some(Err(_))), "{name} took an argument it has not");
        }
        for other in ["files.read", "eval"] {
            assert!(Verb::read(other, json!({})).is_none());
        }
        assert_eq!(Verb::read("browser_tabs", Value::Null), Some(Ok(Verb::Tabs(Nothing {}))));
    }
    #[test]
    fn a_click_is_on_a_ref_or_a_point_with_its_defaults() {
        let on = click(json!({ "ref": "f2e17" }));
        assert_eq!((on.element.as_deref(), on.button), (Some("f2e17"), Button::Left));
        assert!(on.modifiers.is_empty());
        let at = click(json!({ "x": 120.5, "y": 48 }));
        assert_eq!((at.element, at.x, at.y), (None, Some(120.5), Some(48.0)));
    }
    #[test]
    fn a_wait_is_a_word_or_one_of_three_shapes() {
        let read =
            |until: Value| match Verb::read("browser_wait", json!({ "tab": "a1", "for": until })) {
                Some(Ok(Verb::Wait(wait))) => wait.until,
                other => panic!("{other:?}"),
            };
        assert_eq!(read(json!("load")), Until::Moment(Moment::Load));
        assert_eq!(read(json!("network_idle")), Until::Moment(Moment::NetworkIdle));
        assert_eq!(read(json!({ "text": "Saved" })), Until::Text { text: "Saved".into() });
        assert_eq!(read(json!({ "ref": "e4" })), Until::Element { element: "e4".into() });
        assert_eq!(read(json!({ "url": "/done" })), Until::Url { url: "/done".into() });
    }
    #[test]
    fn a_field_is_ticked_or_words_or_options() {
        let fields: Vec<Field> = serde_json::from_value(json!([
            { "ref": "e1", "value": true },
            { "ref": "e2", "value": "Ada" },
            { "ref": "e3", "value": ["a", "b"] },
        ]))
        .expect("fields");
        assert_eq!(fields[0].value, FieldValue::Ticked(true));
        assert_eq!(fields[1].value, FieldValue::Words("Ada".into()));
        assert_eq!(fields[2].value, FieldValue::Options(vec!["a".into(), "b".into()]));
    }
    #[test]
    fn what_is_told_leaves_out_what_it_has_not() {
        let told = |said: Value, shape: Value| assert_eq!(said, shape);
        let asked = Answer::NeedsApproval { approval: "a17".into(), summary: "Place order".into() };
        told(
            json!(asked),
            json!({ "status": "needs_approval", "approval": "a17", "summary": "Place order" }),
        );
        let dialog = Dialog {
            kind: DialogKind::Confirm,
            message: "Delete this?".into(),
            default_text: None,
            url: "https://shop.example/".into(),
            open_ms: 12,
        };
        told(
            json!(Answer::error(Code::Stopped, "stopped").with_dialog(Some(dialog))),
            json!({
                "status": "error",
                "code": "stopped",
                "message": "stopped",
                "dialog": { "kind": "confirm", "message": "Delete this?", "url": "https://shop.example/", "open_ms": 12 },
            }),
        );
        told(json!(Answer::ok(3)), json!({ "status": "ok", "result": 3 }));
        told(json!(ProcessDone::default()), json!({}));
        told(json!(FilesDone::default()), json!({ "path": "" }));
        told(
            json!(Event::Paused { agent: "claude-code".into() }),
            json!({ "kind": "paused", "agent": "claude-code" }),
        );
    }
}
