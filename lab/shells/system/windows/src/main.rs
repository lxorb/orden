#![windows_subsystem = "windows"]

mod drop;
mod grab;
mod page;
mod pointer;
mod serve;

use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    path::PathBuf,
};

use serde_json::{json, Value};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{w, Interface, HSTRING, PCWSTR},
    Win32::{
        Foundation::*,
        Graphics::{DirectComposition::*, Dwm::*, Gdi::*},
        System::{Com::*, LibraryLoader::GetModuleHandleW, Ole::*, ProcessStatus::*, Threading::*},
        UI::{
            Controls::WM_MOUSELEAVE,
            HiDpi::GetDpiForWindow,
            Input::KeyboardAndMouse::*,
            WindowsAndMessaging::*,
        },
    },
};
use windows_core::Result;
use windows_numerics::Matrix3x2;

pub const WAKE: u32 = WM_APP + 1;

pub enum Ev {
    Env(ICoreWebView2Environment),
    Made(String, Option<String>, ICoreWebView2CompositionController),
    Ui(String, Value),
    Page(String, Value),
    Dialog(String, ICoreWebView2ScriptDialogOpeningEventArgs),
    Permission(String, ICoreWebView2PermissionRequestedEventArgs),
    Mouse(String, Mouse),
    Over(String, POINT),
    Pointer(String, pointer::Touch),
    Size(String),
    Moved(String),
    Focus(String),
    Closed(String),
    Leave(String, bool),
    Answer(String, u64, Value),
}

#[derive(Clone, Copy)]
pub struct Mouse {
    pub message: u32,
    pub keys: u32,
    pub data: u32,
    pub at: POINT,
}

#[derive(Clone, PartialEq, Debug)]
pub enum Target {
    Ui,
    Page(String),
}

enum Input {
    Over(POINT),
    Mouse(Mouse),
    Pointer(pointer::Touch),
}

impl Input {
    fn at(&self) -> POINT {
        match self {
            Input::Over(at) => *at,
            Input::Mouse(m) => m.at,
            Input::Pointer(p) => p.at(),
        }
    }
    fn moves(&self) -> bool {
        matches!(self, Input::Mouse(m) if m.message == WM_MOUSEMOVE)
    }
}

pub struct View {
    pub win: String,
    pub comp: ICoreWebView2CompositionController,
    pub ctl: ICoreWebView2Controller,
    pub web: ICoreWebView2,
    pub outer: IDCompositionVisual2,
    inner: IDCompositionVisual2,
    clip: IDCompositionRectangleClip,
    effect: IDCompositionEffectGroup,
    pub profile: String,
    pub title: String,
    pub icon: String,
    pub url: String,
    origin: (f32, f32),
    scale: f32,
    size: (i32, i32),
    shown: bool,
    ready: bool,
}

impl View {
    fn bounds(&self) -> RECT {
        let (left, top) = (self.origin.0.round() as i32, self.origin.1.round() as i32);
        RECT { left, top, right: left + self.size.0, bottom: top + self.size.1 }
    }

    pub fn local(&self, at: POINT) -> POINT {
        POINT {
            x: ((at.x as f32 - self.origin.0) / self.scale).round() as i32,
            y: ((at.y as f32 - self.origin.1) / self.scale).round() as i32,
        }
    }
}

pub struct Win {
    pub hwnd: HWND,
    _target: IDCompositionTarget,
    _root: IDCompositionVisual2,
    pages: IDCompositionVisual2,
    top: IDCompositionVisual2,
    pub ui: Option<View>,
    pub over: Target,
    last: Target,
    capture: Option<Target>,
    pointer: Option<Target>,
    waiting: VecDeque<Input>,
    asked: Option<u64>,
    asked_at: std::time::Instant,
    started: bool,
    arrivals: Vec<Value>,
    title: String,
    placement: Option<WINDOWPLACEMENT>,
}

pub struct App {
    env: Option<ICoreWebView2Environment>,
    device: IDCompositionDesktopDevice,
    pub wins: HashMap<String, Win>,
    pub pages: HashMap<String, View>,
    dialogs: HashMap<String, page::Asked>,
    next: u64,
    port: u16,
    data: PathBuf,
    ui: PathBuf,
    grab: grab::Grab,
}

thread_local! {
    pub static APP: RefCell<Option<App>> = const { RefCell::new(None) };
    static QUEUE: RefCell<VecDeque<Ev>> = const { RefCell::new(VecDeque::new()) };
    static BELL: Cell<HWND> = const { Cell::new(HWND(std::ptr::null_mut())) };
    static CURSORS: RefCell<HashMap<isize, HCURSOR>> = RefCell::new(HashMap::new());
    static NAMES: RefCell<HashMap<isize, String>> = RefCell::new(HashMap::new());
    static BASE: Cell<u32> = const { Cell::new(0x00f7f7f7) };
    pub static CLAIMS: RefCell<Vec<Value>> = const { RefCell::new(Vec::new()) };
}

pub fn push(event: Ev) {
    QUEUE.with(|q| q.borrow_mut().push_back(event));
    unsafe {
        let _ = PostMessageW(Some(BELL.get()), WAKE, WPARAM(0), LPARAM(0));
    }
}

fn drain() {
    loop {
        let took = APP.with(|app| {
            let Ok(mut app) = app.try_borrow_mut() else { return false };
            let Some(app) = app.as_mut() else { return false };
            let Some(event) = QUEUE.with(|q| q.borrow_mut().pop_front()) else { return false };
            if let Err(error) = app.step(event) {
                app.log(&format!("{error}"));
            }
            true
        });
        if !took {
            return;
        }
    }
}

fn now() -> f64 {
    use std::sync::OnceLock;
    static START: OnceLock<std::time::Instant> = OnceLock::new();
    START.get_or_init(std::time::Instant::now).elapsed().as_secs_f64() * 1000.0
}

impl App {
    pub fn log(&self, text: &str) {
        use std::io::Write;
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(self.data.join("log.txt")) {
            let _ = writeln!(file, "{:.0} {text}", now());
        }
    }

    pub fn tell(&self, win: &str, message: Value) {
        if let Some(ui) = self.wins.get(win).and_then(|w| w.ui.as_ref()) {
            unsafe {
                let _ = ui.web.PostWebMessageAsJson(&HSTRING::from(message.to_string()));
            }
        }
    }

    fn reply(&self, win: &str, message: &Value, value: Value) {
        self.tell(win, json!({ "t": "reply", "seq": message["seq"], "value": value }));
    }

    pub fn event(&self, win: &str, event: Value) {
        self.tell(win, json!({ "t": "event", "event": event }));
    }

    fn step(&mut self, event: Ev) -> Result<()> {
        match event {
            Ev::Env(env) => {
                self.env = Some(env);
                self.open_window()?;
            }
            Ev::Made(win, None, comp) => self.adopt_ui(win, comp)?,
            Ev::Made(id, Some(profile), comp) => self.adopt_page(id, profile, comp)?,
            Ev::Ui(win, message) => self.ui(&win, message)?,
            Ev::Page(id, event) => {
                if let Some(view) = self.pages.get_mut(&id) {
                    if let Some(s) = event["title"].as_str() {
                        view.title = s.into();
                    }
                    if let Some(s) = event["icon"].as_str() {
                        view.icon = s.into();
                    }
                    if event["on"] == "url" {
                        view.url = event["url"].as_str().unwrap_or("").into();
                    }
                    if event["on"] == "content" {
                        view.ready = true;
                        let win = view.win.clone();
                        self.tell(&win, json!({ "t": "again" }));
                        return Ok(());
                    }
                    if event["on"] == "leave" {
                        let win = view.win.clone();
                        let reason = if event["back"] == true { COREWEBVIEW2_MOVE_FOCUS_REASON_PREVIOUS } else { COREWEBVIEW2_MOVE_FOCUS_REASON_NEXT };
                        if let Some(ui) = self.wins.get(&win).and_then(|w| w.ui.as_ref()) {
                            unsafe { ui.ctl.MoveFocus(reason)? };
                        }
                        return Ok(());
                    }
                    let win = view.win.clone();
                    if event["on"] == "focus" {
                        if let Some(w) = self.wins.get_mut(&win) {
                            w.last = Target::Page(id.clone());
                        }
                    }
                    self.event(&win, event);
                }
            }
            Ev::Dialog(id, args) => self.ask(id, page::Asked::dialog(args)?),
            Ev::Permission(id, args) => self.ask(id, page::Asked::permission(args)?),
            Ev::Mouse(win, mouse) => self.input(&win, Input::Mouse(mouse))?,
            Ev::Over(win, at) => {
                let Some(w) = self.wins.get_mut(&win) else { return Ok(()) };
                w.capture = None;
                if let Some(Input::Over(last)) = w.waiting.back_mut() {
                    *last = at;
                } else {
                    self.input(&win, Input::Over(at))?
                }
            }
            Ev::Pointer(win, touch) => self.input(&win, Input::Pointer(touch))?,
            Ev::Size(win) => self.size(&win)?,
            Ev::Moved(win) => unsafe {
                for view in self.pages.values().filter(|v| v.win == win).chain(self.wins.get(&win).and_then(|w| w.ui.as_ref())) {
                    view.ctl.NotifyParentWindowPositionChanged()?;
                }
            },
            Ev::Focus(win) => {
                if let Some(w) = self.wins.get(&win) {
                    let last = w.last.clone();
                    self.focus(&win, &last)?;
                }
            }
            Ev::Leave(win, _) => {
                if let Some(w) = self.wins.get_mut(&win) {
                    if w.capture.is_none() {
                        let over = std::mem::replace(&mut w.over, Target::Ui);
                        self.leave(&win, &over)?;
                        self.leave(&win, &Target::Ui)?;
                    }
                }
            }
            Ev::Closed(win) => {
                let ids: Vec<String> = self.pages.iter().filter(|(_, v)| v.win == win).map(|(id, _)| id.clone()).collect();
                for id in ids {
                    self.close(&id)?;
                }
                if let Some(w) = self.wins.remove(&win) {
                    if let Some(ui) = w.ui {
                        unsafe { ui.ctl.Close()? };
                    }
                }
                if self.wins.is_empty() {
                    unsafe { PostQuitMessage(0) };
                }
            }
            Ev::Answer(win, seq, value) => self.tell(&win, json!({ "t": "reply", "seq": seq, "value": value })),
        }
        Ok(())
    }

    fn ask(&mut self, id: String, asked: page::Asked) {
        self.next += 1;
        let key = format!("ask{}", self.next);
        let what = asked.what();
        self.dialogs.insert(key.clone(), asked);
        if let Some(view) = self.pages.get(&id) {
            self.event(&view.win, json!({ "on": "ask", "id": id, "ask": key, "what": what }));
        }
    }

    fn open_window(&mut self) -> Result<String> {
        self.next += 1;
        let id = format!("w{}", self.next);
        unsafe {
            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("weblab"),
                w!("Web Lab"),
                WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
                CW_USEDEFAULT,
                CW_USEDEFAULT,
                1280,
                800,
                None,
                None,
                Some(GetModuleHandleW(None)?.into()),
                None,
            )?;
            NAMES.with(|n| n.borrow_mut().insert(hwnd.0 as isize, id.clone()));
            let dpi = GetDpiForWindow(hwnd) as i32;
            let first = self.wins.is_empty();
            let (x, y) = if first { (40, 40) } else { (140, 100) };
            let (ww, wh) = if std::env::var("LAB_CHECK").is_ok() { (960, 640) } else { (1280, 820) };
            let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            let _ = GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut screen);
            let room = screen.rcWork;
            let width = (ww * dpi / 96).min(room.right - room.left - x);
            let height = (wh * dpi / 96).min(room.bottom - room.top - y);
            SetWindowPos(hwnd, None, room.left + x, room.top + y, width, height, SWP_NOZORDER | SWP_NOACTIVATE)?;
            let target = self.device.CreateTargetForHwnd(hwnd, true)?;
            let root = self.device.CreateVisual()?;
            let pages = self.device.CreateVisual()?;
            let top = self.device.CreateVisual()?;
            root.AddVisual(&pages, false, None)?;
            root.AddVisual(&top, true, &pages)?;
            target.SetRoot(&root)?;
            self.device.Commit()?;
            RegisterDragDrop(hwnd, &drop::target(&id))?;
            self.wins.insert(
                id.clone(),
                Win {
                    hwnd,
                    _target: target,
                    _root: root,
                    pages,
                    top,
                    ui: None,
                    over: Target::Ui,
                    last: Target::Ui,
                    capture: None,
                    pointer: None,
                    waiting: VecDeque::new(),
                    asked: None,
                    asked_at: std::time::Instant::now(),
                    started: false,
                    arrivals: Vec::new(),
                    title: "Web Lab".into(),
                    placement: None,
                },
            );
            let _ = ShowWindow(hwnd, SW_SHOW);
            let _ = SetForegroundWindow(hwnd);
        }
        self.make(id.clone(), None, &id, hwnd_of(&self.wins, &id))?;
        Ok(id)
    }

    fn make(&self, key: String, profile: Option<String>, _win: &str, hwnd: HWND) -> Result<()> {
        let env: ICoreWebView2Environment10 = self.env.as_ref().expect("an environment").cast()?;
        unsafe {
            let options = env.CreateCoreWebView2ControllerOptions()?;
            if let Some(name) = &profile {
                let clean: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
                options.SetProfileName(&HSTRING::from(if clean.is_empty() { "default".into() } else { clean }))?;
                options.SetIsInPrivateModeEnabled(name == "private")?;
            } else {
                options.SetProfileName(w!("ui"))?;
            }
            let handler = CreateCoreWebView2CompositionControllerCompletedHandler::create(Box::new(move |result, comp| {
                match (result, comp) {
                    (Ok(()), Some(comp)) => push(Ev::Made(key.clone(), profile.clone(), comp)),
                    (Err(error), _) => push(Ev::Page(key.clone(), json!({ "on": "failed", "id": key, "reason": error.to_string() }))),
                    _ => {}
                }
                Ok(())
            }));
            env.CreateCoreWebView2CompositionControllerWithOptions(hwnd, &options, &handler)
        }
    }

    fn view(&self, win: String, comp: ICoreWebView2CompositionController, profile: String) -> Result<View> {
        unsafe {
            let ctl: ICoreWebView2Controller = comp.cast()?;
            let web = ctl.CoreWebView2()?;
            let outer = self.device.CreateVisual()?;
            let inner = self.device.CreateVisual()?;
            let clip = self.device.CreateRectangleClip()?;
            let effect = self.device.CreateEffectGroup()?;
            outer.AddVisual(&inner, false, None)?;
            comp.SetRootVisualTarget(&inner)?;
            Ok(View { win, comp, ctl, web, outer, inner, clip, effect, profile, title: String::new(), icon: String::new(), url: String::new(), origin: (0.0, 0.0), scale: 1.0, size: (0, 0), shown: false, ready: false })
        }
    }

    fn adopt_ui(&mut self, win: String, comp: ICoreWebView2CompositionController) -> Result<()> {
        let view = self.view(win.clone(), comp, String::new())?;
        unsafe {
            view.ctl.cast::<ICoreWebView2Controller2>()?.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 0, R: 0, G: 0, B: 0 })?;
            let settings = view.web.Settings()?;
            settings.SetAreDefaultContextMenusEnabled(false)?;
            settings.SetIsStatusBarEnabled(false)?;
            settings.SetIsZoomControlEnabled(false)?;
            settings.cast::<ICoreWebView2Settings3>()?.SetAreBrowserAcceleratorKeysEnabled(false)?;
            let mut token = 0;
            let from = win.clone();
            view.web.add_WebMessageReceived(
                &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let mut text = windows::core::PWSTR::null();
                        args.WebMessageAsJson(&mut text)?;
                        if let Ok(value) = serde_json::from_str(&take_pwstr(text)) {
                            push(Ev::Ui(from.clone(), value));
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            let from = win.clone();
            view.web.add_DocumentTitleChanged(
                &DocumentTitleChangedEventHandler::create(Box::new(move |web, _| {
                    if let Some(web) = web {
                        let mut text = windows::core::PWSTR::null();
                        web.DocumentTitle(&mut text)?;
                        push(Ev::Ui(from.clone(), json!({ "t": "title", "title": take_pwstr(text) })));
                    }
                    Ok(())
                })),
                &mut token,
            )?;
            if let Some(w) = self.wins.get_mut(&win) {
                w.top.AddVisual(&view.outer, true, None)?;
                w.ui = Some(view);
            }
            self.size(&win)?;
            self.focus(&win, &Target::Ui)?;
            let ui = self.wins[&win].ui.as_ref().expect("the interface");
            ui.ctl.SetIsVisible(true)?;
            ui.web.Navigate(&HSTRING::from(format!("http://localhost:{}/{}", self.port, std::env::var("LAB_START").unwrap_or_default())))?;
        }
        Ok(())
    }

    fn adopt_page(&mut self, id: String, profile: String, comp: ICoreWebView2CompositionController) -> Result<()> {
        let Some((win, url)) = self.pages_waiting(&id) else {
            unsafe { comp.cast::<ICoreWebView2Controller>()?.Close()? };
            return Ok(());
        };
        let mut view = self.view(win.clone(), comp, profile)?;
        view.url = url.clone();
        page::listen(&id, &view)?;
        unsafe {
            view.ctl.SetIsVisible(false)?;
            view.web.Navigate(&HSTRING::from(url))?;
            if let Some(w) = self.wins.get(&win) {
                w.pages.AddVisual(&view.outer, true, None)?;
            }
        }
        self.pages.insert(id, view);
        self.tell(&win, json!({ "t": "again" }));
        Ok(())
    }

    fn pages_waiting(&mut self, id: &str) -> Option<(String, String)> {
        PENDING.with(|p| p.borrow_mut().remove(id))
    }

    fn close(&mut self, id: &str) -> Result<()> {
        PENDING.with(|p| p.borrow_mut().remove(id));
        if let Some(view) = self.pages.remove(id) {
            unsafe {
                if let Some(w) = self.wins.get(&view.win) {
                    w.pages.RemoveVisual(&view.outer)?;
                }
                view.ctl.Close()?;
                self.device.Commit()?;
            }
        }
        Ok(())
    }

    fn size(&mut self, win: &str) -> Result<()> {
        let Some(w) = self.wins.get_mut(win) else { return Ok(()) };
        let mut rect = RECT::default();
        unsafe {
            GetClientRect(w.hwnd, &mut rect)?;
            if let Some(ui) = w.ui.as_mut() {
                ui.size = (rect.right, rect.bottom);
                if rect.right > 0 && rect.bottom > 0 {
                    ui.ctl.SetBounds(rect)?;
                }
            }
            self.device.Commit()?;
        }
        Ok(())
    }

    fn ui(&mut self, win: &str, m: Value) -> Result<()> {
        let id = m["id"].as_str().unwrap_or("").to_string();
        match m["t"].as_str().unwrap_or("") {
            "start" => {
                let mut version = windows::core::PWSTR::null();
                unsafe { self.env.as_ref().expect("an environment").BrowserVersionString(&mut version)? };
                let first = self.wins.len() == 1 && !self.wins[win].started;
                let info = json!({
                    "name": "D. The system's own engine",
                    "engine": format!("WebView2 {}", take_pwstr(version)),
                    "patches": PATCHES,
                    "samples": format!("http://127.0.0.1:{}/samples/", self.port),
                    "check": std::env::var("LAB_CHECK").ok(),
                    "window": win,
                    "first": first,
                });
                self.reply(win, &m, info);
                let arrivals = self.wins.get_mut(win).map(|w| {
                    w.started = true;
                    std::mem::take(&mut w.arrivals)
                });
                for event in arrivals.into_iter().flatten() {
                    self.event(win, event);
                }
            }
            "title" => {
                if let Some(w) = self.wins.get_mut(win) {
                    w.title = m["title"].as_str().unwrap_or("").into();
                    unsafe { SetWindowTextW(w.hwnd, &HSTRING::from(w.title.as_str()))? };
                }
            }
            "create" => {
                let profile = m["profile"].as_str().unwrap_or("default").to_string();
                PENDING.with(|p| p.borrow_mut().insert(id.clone(), (win.into(), m["url"].as_str().unwrap_or("about:blank").into())));
                self.make(id, Some(profile), win, hwnd_of(&self.wins, win))?;
            }
            "layout" => {
                self.layout(win, &m)?;
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0);
                DELAYS.with(|d| d.borrow_mut().push(now - m["at"].as_f64().unwrap_or(now)));
            }
            "still" => {
                for view in self.pages.values().filter(|v| v.win == win && v.shown) {
                    unsafe { view.ctl.SetBounds(view.bounds())? };
                }
            }
            "over" => self.answered(win, &m)?,
            "close" => self.close(&id)?,
            "act" => {
                if m["act"]["do"] == "focus" {
                    self.focus(win, &Target::Page(id))?;
                } else if let Some(view) = self.pages.get(&id) {
                    page::act(self.env.as_ref().expect("an environment"), &id, view, &m["act"])?;
                }
            }
            "answer" => {
                if let Some(asked) = m["ask"].as_str().and_then(|k| self.dialogs.remove(k)) {
                    asked.answer(m["yes"] == true, m["value"].as_str())?;
                }
            }
            "claim" => CLAIMS.with(|c| *c.borrow_mut() = m["keys"].as_array().cloned().unwrap_or_default()),
            "uiFocus" => self.focus(win, &Target::Ui)?,
            "base" => {
                let parts: Vec<u32> = m["color"].as_str().unwrap_or("").split(|c: char| !c.is_ascii_digit() && c != '.').filter_map(|p| p.parse::<f32>().ok()).map(|p| p as u32).collect();
                if let [r, g, b, ..] = parts[..] {
                    BASE.set(b << 16 | g << 8 | r);
                    unsafe {
                        let _ = InvalidateRect(Some(self.wins[win].hwnd), None, true);
                    }
                }
            }
            "newWindow" => {
                self.open_window()?;
            }
            "toWindow" => {
                let to = match m["window"].as_str() {
                    Some(to) => to.to_string(),
                    None => self.open_window()?,
                };
                let went = self.move_page(&id, &to)?;
                self.reply(win, &m, json!(went));
            }
            "fullWindow" => self.full(win, m["full"] == true)?,
            "windows" => {
                let list: Vec<Value> = self.wins.iter().filter(|(id, _)| *id != win).map(|(id, w)| json!({ "id": id, "title": w.title })).collect();
                self.reply(win, &m, json!(list));
            }
            "stats" => {
                let value = self.stats()?;
                self.reply(win, &m, value);
            }
            "input" => {
                let rect = client_origin(self.wins[win].hwnd);
                grab::input(rect, &m);
                self.reply(win, &m, json!(true));
            }
            "grab" => {
                let origin = client_origin(self.wins[win].hwnd);
                let mut rect = RECT::default();
                unsafe { GetClientRect(self.wins[win].hwnd, &mut rect)? };
                self.grab.start(origin, rect.right, m["y"].as_i64().unwrap_or(0) as i32);
                self.reply(win, &m, json!(true));
            }
            "grabbed" => {
                let value = self.grab.stop();
                self.reply(win, &m, value);
            }
            "shot" => {
                let path = self.data.join(format!("{}.png", m["name"].as_str().unwrap_or("shot")));
                let ok = grab::shot(self.wins[win].hwnd, &path);
                self.reply(win, &m, json!(ok));
            }
            "idle" => {
                let (win, seq, ms, ids) = (win.to_string(), m["seq"].as_u64().unwrap_or(0), m["ms"].as_u64().unwrap_or(5000), self.processes()?);
                let bell = BELL.get().0 as isize;
                std::thread::spawn(move || {
                    let before = cpu(&ids);
                    std::thread::sleep(std::time::Duration::from_millis(ms));
                    let share = (cpu(&ids) - before) / ms as f64 * 100.0;
                    let text = Box::new((win, seq, json!({ "cpuPercentOfOneCore": share })));
                    unsafe {
                        let _ = PostMessageW(Some(HWND(bell as *mut _)), WAKE + 1, WPARAM(Box::into_raw(text) as usize), LPARAM(0));
                    }
                });
            }
            "resize" => unsafe {
                SetWindowPos(self.wins[win].hwnd, None, 0, 0, m["w"].as_i64().unwrap_or(900) as i32, m["h"].as_i64().unwrap_or(600) as i32, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE)?;
                self.reply(win, &m, json!(true));
            },
            "cdp" => {
                if let Some(view) = self.pages.get(&id) {
                    page::cdp(win, m["seq"].as_u64().unwrap_or(0), view, &m)?;
                }
            }
            "extension" => {
                if let Some(view) = self.pages.get(&id) {
                    page::extension(win, m["seq"].as_u64().unwrap_or(0), view, &self.ui.join(m["path"].as_str().unwrap_or("")).to_string_lossy().replace('/', "\\"))?;
                }
            }
            "done" => {
                std::fs::write(self.data.join("result.json"), serde_json::to_string_pretty(&m["result"]).unwrap_or_default()).ok();
                unsafe { PostQuitMessage(0) };
            }
            _ => {}
        }
        Ok(())
    }

    fn layout(&mut self, win: &str, m: &Value) -> Result<()> {
        let dpr = m["dpr"].as_f64().unwrap_or(1.0) as f32;
        let number = |v: &Value| v.as_f64().unwrap_or(0.0) as f32;
        let slots = m["slots"].as_array().cloned().unwrap_or_default();
        for (id, view) in self.pages.iter_mut().filter(|(_, v)| v.win == win) {
            let slot = slots.iter().find(|s| s["id"] == id.as_str());
            unsafe {
                let Some(slot) = slot else {
                    if view.shown {
                        view.ctl.SetIsVisible(false)?;
                        view.outer.SetClip2(&Default::default())?;
                        view.shown = false;
                    }
                    continue;
                };
                let (x, y) = (number(&slot["x"]) * dpr, number(&slot["y"]) * dpr);
                let scale = number(&slot["scale"]);
                let size = ((number(&slot["w"]) * dpr).round() as i32, (number(&slot["h"]) * dpr).round() as i32);
                let (left, top) = (x.round() as i32, y.round() as i32);
                if size != view.size || !view.shown {
                    view.ctl.SetBounds(RECT { left, top, right: left + size.0, bottom: top + size.1 })?;
                }
                let (x, y) = if scale == 1.0 { (left as f32, top as f32) } else { (x, y) };
                view.size = size;
                view.origin = (x, y);
                view.scale = scale;
                view.inner.SetTransform2(&Matrix3x2 { M11: scale, M12: 0.0, M21: 0.0, M22: scale, M31: x, M32: y })?;
                let c = |i: usize| if view.ready { number(&slot["clip"][i]) * dpr } else { 0.0 };
                let r = |i: usize| number(&slot["radii"][i]) * dpr;
                view.clip.SetLeft2(c(0))?;
                view.clip.SetTop2(c(1))?;
                view.clip.SetRight2(c(2))?;
                view.clip.SetBottom2(c(3))?;
                view.clip.SetTopLeftRadiusX2(r(0))?;
                view.clip.SetTopLeftRadiusY2(r(0))?;
                view.clip.SetTopRightRadiusX2(r(1))?;
                view.clip.SetTopRightRadiusY2(r(1))?;
                view.clip.SetBottomRightRadiusX2(r(2))?;
                view.clip.SetBottomRightRadiusY2(r(2))?;
                view.clip.SetBottomLeftRadiusX2(r(3))?;
                view.clip.SetBottomLeftRadiusY2(r(3))?;
                view.outer.SetClip(&view.clip)?;
                let opacity = number(&slot["opacity"]);
                if opacity < 1.0 {
                    view.effect.SetOpacity2(opacity)?;
                    view.outer.SetEffect(&view.effect)?;
                } else {
                    view.outer.SetEffect(None)?;
                }
                if !view.shown {
                    view.ctl.SetIsVisible(true)?;
                    view.shown = true;
                }
            }
        }
        unsafe { self.device.Commit() }
    }

    fn move_page(&mut self, id: &str, to: &str) -> Result<bool> {
        let (Some(view), true) = (self.pages.get_mut(id), self.wins.contains_key(to)) else { return Ok(false) };
        let from = std::mem::replace(&mut view.win, to.into());
        unsafe {
            if let Some(w) = self.wins.get(&from) {
                w.pages.RemoveVisual(&view.outer)?;
            }
            let w = self.wins.get_mut(to).expect("the window");
            view.ctl.SetParentWindow(w.hwnd)?;
            w.pages.AddVisual(&view.outer, true, None)?;
            view.shown = false;
            view.outer.SetClip2(&Default::default())?;
            self.device.Commit()?;
        }
        let page = json!({ "on": "arrive", "page": { "id": id, "url": view.url, "profile": view.profile, "title": view.title, "icon": view.icon } });
        let w = self.wins.get_mut(to).expect("the window");
        if w.started {
            self.event(to, page);
        } else {
            w.arrivals.push(page);
        }
        if let Some(w) = self.wins.get_mut(&from) {
            let gone = Target::Page(id.into());
            if w.over == gone {
                w.over = Target::Ui;
            }
            if w.last == gone {
                w.last = Target::Ui;
            }
        }
        self.event(&from, json!({ "on": "depart", "id": id }));
        Ok(true)
    }

    fn full(&mut self, win: &str, full: bool) -> Result<()> {
        let w = self.wins.get_mut(win).expect("the window");
        unsafe {
            let style = GetWindowLongPtrW(w.hwnd, GWL_STYLE);
            let frame = WS_OVERLAPPEDWINDOW.0 as isize;
            if full && w.placement.is_none() {
                let mut place = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
                GetWindowPlacement(w.hwnd, &mut place)?;
                let mut screen = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
                let _ = GetMonitorInfoW(MonitorFromWindow(w.hwnd, MONITOR_DEFAULTTONEAREST), &mut screen);
                w.placement = Some(place);
                let r = screen.rcMonitor;
                SetWindowLongPtrW(w.hwnd, GWL_STYLE, style & !frame);
                SetWindowPos(w.hwnd, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_FRAMECHANGED | SWP_NOZORDER)?;
            } else if let (false, Some(place)) = (full, w.placement.take()) {
                SetWindowLongPtrW(w.hwnd, GWL_STYLE, style | frame);
                SetWindowPlacement(w.hwnd, &place)?;
                SetWindowPos(w.hwnd, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER)?;
            }
        }
        Ok(())
    }

    fn processes(&self) -> Result<Vec<u32>> {
        let env: ICoreWebView2Environment8 = self.env.as_ref().expect("an environment").cast()?;
        let mut ids = vec![std::process::id()];
        unsafe {
            let list = env.GetProcessInfos()?;
            let mut count = 0;
            list.Count(&mut count)?;
            for i in 0..count {
                let mut id = 0;
                list.GetValueAtIndex(i)?.ProcessId(&mut id)?;
                ids.push(id as u32);
            }
        }
        Ok(ids)
    }

    fn stats(&self) -> Result<Value> {
        let ids = self.processes()?;
        unsafe {
            let mut memory = 0usize;
            for id in &ids {
                if let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, *id) {
                    let mut info = PROCESS_MEMORY_COUNTERS_EX::default();
                    if GetProcessMemoryInfo(process, (&raw mut info).cast(), size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32).is_ok() {
                        memory += info.PrivateUsage;
                    }
                    let _ = CloseHandle(process);
                }
            }
            let spread = |mut list: Vec<f64>| {
                list.sort_by(f64::total_cmp);
                let part = |q: f64| list.get((list.len() as f64 * q) as usize).copied();
                json!([list.len(), part(0.5), part(0.95), list.last()])
            };
            let (probes, delays) = (spread(PROBES.with(|p| p.borrow().clone())), spread(DELAYS.with(|d| d.borrow().clone())));
            Ok(json!({ "processes": ids.len(), "memory": memory, "probes": probes, "delays": delays }))
        }
    }

    pub fn target(&self, win: &str, target: &Target) -> Option<&View> {
        match target {
            Target::Ui => self.wins.get(win)?.ui.as_ref(),
            Target::Page(id) => self.pages.get(id).filter(|v| v.win == win),
        }
    }

    fn focus(&mut self, win: &str, target: &Target) -> Result<()> {
        if let Some(view) = self.target(win, target) {
            unsafe { view.ctl.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC)? };
            if let Some(w) = self.wins.get_mut(win) {
                w.last = target.clone();
            }
        }
        Ok(())
    }

    fn input(&mut self, win: &str, input: Input) -> Result<()> {
        let Some(w) = self.wins.get_mut(win) else { return Ok(()) };
        if let (true, Some(Input::Mouse(last))) = (input.moves(), w.waiting.back_mut()) {
            if last.message == WM_MOUSEMOVE {
                if let Input::Mouse(new) = input {
                    *last = new;
                }
                return Ok(());
            }
        }
        w.waiting.push_back(input);
        self.serve(win)
    }

    fn serve(&mut self, win: &str) -> Result<()> {
        loop {
            let Some(w) = self.wins.get_mut(win) else { return Ok(()) };
            if w.asked.is_some() {
                return Ok(());
            }
            let Some(front) = w.waiting.front() else { return Ok(()) };
            let held = match front {
                Input::Over(_) => None,
                Input::Mouse(_) => w.capture.clone(),
                Input::Pointer(_) => w.pointer.clone(),
            };
            let known = held.or_else(|| self.pages.values().all(|v| v.win != win || !v.shown).then_some(Target::Ui));
            if let Some(target) = known {
                let input = w.waiting.pop_front().expect("an input");
                self.deliver(win, target, input)?;
                continue;
            }
            let at = front.at();
            self.next += 1;
            let seq = self.next;
            let w = self.wins.get_mut(win).expect("the window");
            w.asked = Some(seq);
            w.asked_at = std::time::Instant::now();
            let dpr = unsafe { GetDpiForWindow(w.hwnd) } as f64 / 96.0;
            self.tell(win, json!({ "t": "probe", "seq": seq, "x": at.x as f64 / dpr, "y": at.y as f64 / dpr }));
            return Ok(());
        }
    }

    fn answered(&mut self, win: &str, m: &Value) -> Result<()> {
        let Some(w) = self.wins.get_mut(win) else { return Ok(()) };
        if w.asked != m["seq"].as_u64() {
            return Ok(());
        }
        w.asked = None;
        PROBES.with(|p| p.borrow_mut().push(w.asked_at.elapsed().as_secs_f64() * 1000.0));
        let target = m["id"].as_str().map(|id| Target::Page(id.into())).unwrap_or(Target::Ui);
        if let Some(input) = w.waiting.pop_front() {
            self.deliver(win, target, input)?;
        }
        self.serve(win)
    }

    fn leave(&self, win: &str, target: &Target) -> Result<()> {
        if let Some(view) = self.target(win, target) {
            unsafe { view.comp.SendMouseInput(COREWEBVIEW2_MOUSE_EVENT_KIND_LEAVE, Default::default(), 0, POINT::default())? };
        }
        Ok(())
    }

    fn deliver(&mut self, win: &str, target: Target, input: Input) -> Result<()> {
        match input {
            Input::Over(_) => {
                if let Some(w) = self.wins.get_mut(win) {
                    w.over = target;
                }
            }
            Input::Mouse(mouse) => {
                let old = self.wins.get_mut(win).map(|w| std::mem::replace(&mut w.over, target.clone()));
                if let Some(old @ Target::Page(_)) = old.filter(|o| *o != target) {
                    self.leave(win, &old)?;
                }
                let down = matches!(mouse.message, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN | WM_LBUTTONDBLCLK | WM_RBUTTONDBLCLK | WM_MBUTTONDBLCLK);
                let up = matches!(mouse.message, WM_LBUTTONUP | WM_RBUTTONUP | WM_MBUTTONUP | WM_XBUTTONUP);
                if down {
                    self.focus(win, &target)?;
                }
                let send = |view: &View| unsafe {
                    view.comp.SendMouseInput(
                        COREWEBVIEW2_MOUSE_EVENT_KIND(mouse.message as i32),
                        COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS(mouse.keys as i32),
                        mouse.data,
                        view.local(mouse.at),
                    )
                };
                if let Some(view) = self.target(win, &target) {
                    send(view)?;
                }
                if let (WM_MOUSEMOVE, true, Some(ui)) = (mouse.message, target != Target::Ui, self.target(win, &Target::Ui)) {
                    send(ui)?;
                }
                if let Some(w) = self.wins.get_mut(win) {
                    if down {
                        w.capture = Some(target.clone());
                    } else if up && mouse.keys & 0x73 == 0 {
                        w.capture = None;
                    }
                    let hwnd = w.hwnd;
                    if let Some(view) = self.target(win, &target) {
                        let mut cursor = HCURSOR::default();
                        unsafe {
                            view.comp.Cursor(&mut cursor)?;
                            SetCursor(Some(cursor));
                        }
                        CURSORS.with(|c| c.borrow_mut().insert(hwnd.0 as isize, cursor));
                    }
                }
            }
            Input::Pointer(touch) => {
                let env: ICoreWebView2Environment3 = self.env.as_ref().expect("an environment").cast()?;
                if touch.down() {
                    self.focus(win, &target)?;
                }
                if let Some(view) = self.target(win, &target) {
                    touch.send(&env, view)?;
                }
                if let Some(w) = self.wins.get_mut(win) {
                    w.pointer = if touch.down() || touch.held() { Some(target) } else { None };
                }
            }
        }
        Ok(())
    }

}

thread_local! {
    static PENDING: RefCell<HashMap<String, (String, String)>> = RefCell::new(HashMap::new());
    static DELAYS: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    pub static PROBES: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}

const PATCHES: [&str; 7] = [
    "A new page stays clear until its first content, because the engine paints white before it.",
    "The place, scale, clip, corners and opacity of every page element are measured after each layout and copied to a native visual, which reaches the screen in another commit than the interface.",
    "The background of every element behind a page is taken away, and the window paints it instead.",
    "Every pointer event is held until the interface has said what lies under it, then sent to the page or to the interface by hand.",
    "Touch and pen events are rebuilt field by field for the page.",
    "Files and text dragged from outside go through a drop target of the shell to the page under the pointer.",
    "Focus calls in the interface are watched, because the interface and each page hold the keyboard separately.",
];

pub fn take_pwstr(text: windows::core::PWSTR) -> String {
    unsafe {
        let out = if text.is_null() { String::new() } else { text.to_string().unwrap_or_default() };
        CoTaskMemFree(Some(text.0 as *const _));
        out
    }
}

fn cpu(ids: &[u32]) -> f64 {
    let ticks = |t: FILETIME| ((t.dwHighDateTime as u64) << 32 | t.dwLowDateTime as u64) as f64 / 10_000.0;
    ids.iter()
        .map(|id| unsafe {
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, *id) else { return 0.0 };
            let (mut a, mut b, mut kernel, mut user) = Default::default();
            let ok = GetProcessTimes(process, &mut a, &mut b, &mut kernel, &mut user).is_ok();
            let _ = CloseHandle(process);
            if ok { ticks(kernel) + ticks(user) } else { 0.0 }
        })
        .sum()
}

fn hwnd_of(wins: &HashMap<String, Win>, id: &str) -> HWND {
    wins.get(id).map(|w| w.hwnd).unwrap_or_default()
}

fn client_origin(hwnd: HWND) -> POINT {
    let mut at = POINT::default();
    unsafe {
        let _ = ClientToScreen(hwnd, &mut at);
    }
    at
}

fn name_of(hwnd: HWND) -> String {
    NAMES.with(|n| n.borrow().get(&(hwnd.0 as isize)).cloned().unwrap_or_default())
}

unsafe extern "system" fn proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let win = || name_of(hwnd);
    let spot = POINT { x: lparam.0 as i16 as i32, y: (lparam.0 >> 16) as i16 as i32 };
    match message {
        WM_MOUSEMOVE | WM_LBUTTONDOWN | WM_LBUTTONUP | WM_LBUTTONDBLCLK | WM_RBUTTONDOWN | WM_RBUTTONUP | WM_RBUTTONDBLCLK | WM_MBUTTONDOWN | WM_MBUTTONUP | WM_MBUTTONDBLCLK | WM_XBUTTONDOWN | WM_XBUTTONUP | WM_MOUSEWHEEL
        | WM_MOUSEHWHEEL => {
            let mut at = spot;
            let high = (wparam.0 >> 16) as u16;
            let data = match message {
                WM_MOUSEWHEEL | WM_MOUSEHWHEEL => {
                    let _ = ScreenToClient(hwnd, &mut at);
                    high as i16 as i32 as u32
                }
                WM_XBUTTONDOWN | WM_XBUTTONUP => high as u32,
                _ => 0,
            };
            let keys = (wparam.0 & 0xffff) as u32;
            match message {
                WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN => {
                    SetCapture(hwnd);
                }
                WM_LBUTTONUP | WM_RBUTTONUP | WM_MBUTTONUP | WM_XBUTTONUP if keys & 0x73 == 0 => {
                    let _ = ReleaseCapture();
                }
                WM_MOUSEMOVE => {
                    let mut track = TRACKMOUSEEVENT { cbSize: size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: hwnd, dwHoverTime: 0 };
                    let _ = TrackMouseEvent(&mut track);
                }
                _ => {}
            }
            push(Ev::Mouse(win(), Mouse { message, keys, data, at }));
            LRESULT(0)
        }
        WM_MOUSELEAVE => {
            push(Ev::Leave(win(), true));
            LRESULT(0)
        }
        WM_POINTERDOWN | WM_POINTERUPDATE | WM_POINTERUP | WM_POINTERENTER | WM_POINTERLEAVE => match pointer::read(hwnd, message, (wparam.0 & 0xffff) as u32) {
            Some(touch) => {
                push(Ev::Pointer(win(), touch));
                LRESULT(0)
            }
            None => DefWindowProcW(hwnd, message, wparam, lparam),
        },
        WM_SETCURSOR if (lparam.0 & 0xffff) as u32 == HTCLIENT => {
            CURSORS.with(|c| {
                if let Some(cursor) = c.borrow().get(&(hwnd.0 as isize)) {
                    SetCursor(Some(*cursor));
                }
            });
            LRESULT(1)
        }
        WM_ERASEBKGND => {
            let mut rect = RECT::default();
            let _ = GetClientRect(hwnd, &mut rect);
            let brush = CreateSolidBrush(COLORREF(BASE.get()));
            FillRect(HDC(wparam.0 as *mut _), &rect, brush);
            let _ = DeleteObject(brush.into());
            LRESULT(1)
        }
        WM_SIZE => {
            push(Ev::Size(win()));
            drain();
            LRESULT(0)
        }
        WM_MOVE => {
            push(Ev::Moved(win()));
            LRESULT(0)
        }
        WM_SETFOCUS => {
            push(Ev::Focus(win()));
            LRESULT(0)
        }
        WM_DPICHANGED => {
            let r = *(lparam.0 as *const RECT);
            let _ = SetWindowPos(hwnd, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
            LRESULT(0)
        }
        WM_DESTROY => {
            let _ = RevokeDragDrop(hwnd);
            push(Ev::Closed(win()));
            LRESULT(0)
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}

unsafe extern "system" fn bell(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if message == WAKE {
        drain();
        return LRESULT(0);
    }
    if message == WAKE + 1 {
        let (win, seq, value) = *Box::from_raw(wparam.0 as *mut (String, u64, Value));
        push(Ev::Answer(win, seq, value));
        return LRESULT(0);
    }
    DefWindowProcW(hwnd, message, wparam, lparam)
}

fn main() -> Result<()> {
    now();
    unsafe {
        OleInitialize(None)?;
        let instance: HINSTANCE = GetModuleHandleW(None)?.into();
        let arrow = LoadCursorW(None, IDC_ARROW)?;
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(proc), hInstance: instance, lpszClassName: w!("weblab"), hCursor: arrow, style: CS_DBLCLKS, ..Default::default() });
        RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(bell), hInstance: instance, lpszClassName: w!("weblabbell"), ..Default::default() });
        BELL.set(CreateWindowExW(WINDOW_EX_STYLE(0), w!("weblabbell"), PCWSTR::null(), WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, Some(instance), None)?);

        let here = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default();
        let data = std::env::var("LAB_DATA").map(PathBuf::from).unwrap_or_else(|_| here.join("data"));
        std::fs::create_dir_all(&data).ok();
        let ui = std::env::var("LAB_UI").map(PathBuf::from).unwrap_or_else(|_| here.join("ui"));
        let device: IDCompositionDesktopDevice = DCompositionCreateDevice2(None)?;
        APP.with(|app| {
            *app.borrow_mut() = Some(App {
                env: None,
                device,
                wins: HashMap::new(),
                pages: HashMap::new(),
                dialogs: HashMap::new(),
                next: 0,
                port: serve::start(ui.clone()),
                ui,
                data: data.clone(),
                grab: grab::Grab::default(),
            })
        });
        let options = CoreWebView2EnvironmentOptions::default();
        options.set_are_browser_extensions_enabled(true);
        if let Ok(extra) = std::env::var("LAB_ARGS") {
            options.set_additional_browser_arguments(extra);
        }
        let options: ICoreWebView2EnvironmentOptions = options.into();
        let made = CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(|result, env| {
            match (result, env) {
                (Ok(()), Some(env)) => push(Ev::Env(env)),
                (Err(error), _) => {
                    MessageBoxW(None, &HSTRING::from(error.to_string()), w!("Web Lab"), MB_OK);
                    PostQuitMessage(1);
                }
                _ => {}
            }
            Ok(())
        }));
        CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &HSTRING::from(data.join("webview").as_os_str()), &options, &made)?;

        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        let _ = DwmFlush();
        std::process::exit(message.wParam.0 as i32);
    }
}
