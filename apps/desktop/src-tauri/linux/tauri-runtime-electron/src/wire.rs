use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PROTOCOL: u32 = 6;
pub const SCHEMES: [&str; 3] = ["tauri", "ipc", "asset"];
pub const INVOKE_SCHEME: &str = "ipc";
pub const PIPE_ENV: &str = "ORDEN_ELECTRON_PIPE";
pub const TO_CORE: &str = "-to-core";
pub const TO_SHELL: &str = "-to-shell";

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "kebab-case")]
pub enum Transport {
    #[default]
    PostMessage,
    Scheme,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct WindowOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub center: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resizable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub maximizable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minimizable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub closable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fullscreen: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focused: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focusable: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub maximized: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transparent: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub always_on_top: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skip_taskbar: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_shadow: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_bar_style: Option<TitleBar>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub traffic_light_position: Option<Spot>,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TitleBar {
    Default,
    Hidden,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub struct Spot {
    pub x: f64,
    pub y: f64,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Script {
    pub script: String,
    pub main_frame_only: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub struct Extent {
    pub width: f64,
    pub height: f64,
    pub physical: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub physical: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "method", content = "value", rename_all = "camelCase")]
pub enum WindowCall {
    ScaleFactor,
    InnerBounds,
    OuterBounds,
    IsFullScreen,
    IsMinimized,
    IsMaximized,
    IsFocused,
    IsDecorated,
    IsResizable,
    IsMaximizable,
    IsMinimizable,
    IsClosable,
    IsVisible,
    IsEnabled,
    IsAlwaysOnTop,
    GetTitle,
    Center,
    FlashFrame(bool),
    SetResizable(bool),
    SetMaximizable(bool),
    SetMinimizable(bool),
    SetClosable(bool),
    SetTitle(String),
    Maximize,
    Unmaximize,
    Minimize,
    Restore,
    Show,
    Hide,
    Close,
    Destroy,
    SetHasShadow(bool),
    SetAlwaysOnTop(bool),
    SetVisibleOnAllWorkspaces(bool),
    SetContentProtection(bool),
    SetSize(Extent),
    SetMinSize(Option<Extent>),
    SetMaxSize(Option<Extent>),
    SetPosition(Place),
    SetFullScreen(bool),
    SetSimpleFullScreen(bool),
    Focus,
    SetFocusable(bool),
    SetSkipTaskbar(bool),
    SetIgnoreMouseEvents(bool),
    SetEnabled(bool),
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "method", content = "value", rename_all = "camelCase")]
pub enum WebviewCall {
    OpenDevTools,
    CloseDevTools,
    IsDevToolsOpened,
    SetZoomFactor(f64),
    GetUrl,
    Bounds,
    LoadUrl(String),
    Reload,
    GoBack,
    CanGoBack,
    GoForward,
    CanGoForward,
    Print,
    Focus,
    ClearData,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "which", rename_all = "kebab-case")]
pub enum Screens {
    All,
    Primary,
    Point { x: f64, y: f64 },
    Window { window: u32 },
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct Filter {
    pub name: String,
    pub extensions: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Picking {
    Save,
    File,
    Files,
    Folder,
    Folders,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub picking: Picking,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_path: Option<String>,
    #[serde(default)]
    pub filters: Vec<Filter>,
    pub create_directories: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct TrayRow {
    pub id: String,
    pub text: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
pub struct Tray {
    pub tooltip: String,
    pub rows: Vec<TrayRow>,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum MenuRole {
    Window,
    Help,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum MenuRow {
    Item {
        id: String,
        text: String,
        enabled: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        checked: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        accelerator: Option<String>,
    },
    Submenu {
        id: String,
        text: String,
        enabled: bool,
        rows: Vec<MenuRow>,
        #[serde(skip_serializing_if = "Option::is_none")]
        role: Option<MenuRole>,
    },
    System {
        id: String,
        item: SystemItem,
        #[serde(skip_serializing_if = "Option::is_none")]
        text: Option<String>,
    },
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SystemItem {
    Separator,
    Copy,
    Cut,
    Paste,
    SelectAll,
    Undo,
    Redo,
    Minimize,
    Maximize,
    Fullscreen,
    Hide,
    HideOthers,
    ShowAll,
    CloseWindow,
    Quit,
    About,
    Services,
    BringAllToFront,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum StandIn {
    Undo,
    Redo,
    SelectAll,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "op", rename_all = "kebab-case")]
pub enum ToShell {
    Hello {
        protocol: u32,
        identifier: String,
        schemes: Vec<String>,
        transport: Transport,
    },
    WindowCreate {
        window: u32,
        label: String,
        options: WindowOptions,
    },
    WebviewCreate {
        window: u32,
        webview: u32,
        label: String,
        url: String,
        scripts: Vec<Script>,
        devtools: Option<bool>,
        user_agent: Option<String>,
    },
    WindowCall {
        window: u32,
        id: Option<u64>,
        call: WindowCall,
    },
    WebviewCall {
        webview: u32,
        id: Option<u64>,
        call: WebviewCall,
    },
    Eval {
        webview: u32,
        id: Option<u64>,
        script: String,
    },
    Respond {
        request: u64,
        status: u16,
        headers: Vec<(String, String)>,
    },
    Refuse {
        request: u64,
    },
    Screen {
        id: u64,
        screens: Screens,
    },
    Cursor {
        id: u64,
    },
    Dark {
        id: u64,
    },
    Version {
        id: u64,
    },
    Theme {
        theme: Option<String>,
    },
    Exit {
        code: i32,
    },
    Relaunch {
        args: Vec<String>,
    },
    Pick {
        id: u64,
        window: Option<u32>,
        pick: Pick,
    },
    Hotkey {
        id: u64,
        accelerator: String,
        on: bool,
    },
    Tray {
        tray: Option<Tray>,
    },
    Menu {
        rows: Vec<MenuRow>,
    },
    Spelling {
        languages: Vec<String>,
    },
    StandIn {
        action: StandIn,
    },
    Devtools {
        id: u64,
        webview: u32,
        method: String,
        params: Value,
    },
    Extensions {
        id: u64,
        method: String,
        params: Value,
    },
    AgentPage {
        id: u64,
        page: AgentPage,
    },
    AgentCall {
        id: Option<u64>,
        label: String,
        session: Option<String>,
        method: String,
        params: Value,
    },
    AgentAnswer {
        label: String,
        number: u64,
        answer: AgentAnswer,
    },
    AgentClose {
        label: String,
    },
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct AgentPage {
    pub label: String,
    pub store: Option<String>,
    pub width: u32,
    pub height: u32,
    pub events: Vec<String>,
    pub downloads: String,
    pub most: i64,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Default)]
pub struct AgentAnswer {
    pub accept: bool,
    pub text: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub chosen: Option<usize>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum AgentSaid {
    Heard {
        method: String,
        session: Option<String>,
        params: Value,
    },
    Dialog {
        number: u64,
        dialog: String,
        message: String,
        default: Option<String>,
        url: String,
        #[serde(default)]
        offered: Vec<String>,
    },
    Popup {
        url: String,
    },
    Address {
        url: String,
    },
    Title {
        title: String,
    },
    Loading {
        loading: bool,
    },
    Download {
        url: String,
        path: String,
        state: String,
    },
    Refused {
        text: String,
    },
    Closed,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PageEvent {
    Started,
    Finished,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Ended {
    CleanExit,
    AbnormalExit,
    Killed,
    Crashed,
    Oom,
    LaunchFailed,
    IntegrityFailure,
    MemoryEviction,
    #[serde(other)]
    Unknown,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum WindowChange {
    Close,
    Closed,
    Focus,
    Blur,
    Resize { width: u32, height: u32 },
    Move { x: i32, y: i32 },
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "op", rename_all = "kebab-case")]
pub enum FromShell {
    Welcome {
        protocol: u32,
        #[serde(default)]
        pid: Option<u32>,
    },
    Reply {
        id: u64,
        value: Value,
    },
    Request {
        request: u64,
        webview: Option<u32>,
        url: String,
        method: String,
        headers: Vec<(String, String)>,
    },
    Post {
        webview: Option<u32>,
        url: String,
    },
    Page {
        webview: u32,
        url: String,
        event: PageEvent,
    },
    Window {
        window: u32,
        event: WindowChange,
    },
    Opened {
        urls: Vec<String>,
    },
    Launched {
        argv: Vec<String>,
        cwd: String,
    },
    Gone {
        webview: u32,
        reason: Ended,
        code: Option<i32>,
    },
    Pressed {
        accelerator: String,
    },
    TrayPicked {
        row: Option<String>,
    },
    MenuPicked {
        id: String,
    },
    Quit {
        by_key: bool,
    },
    Reopen {
        visible: bool,
    },
    Layout,
    Agent {
        label: String,
        said: AgentSaid,
    },
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Display {
    pub name: Option<String>,
    pub bounds: Bounds,
    pub work_area: Bounds,
    pub scale: f64,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
