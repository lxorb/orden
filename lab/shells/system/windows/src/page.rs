use serde_json::{json, Value};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{w, Interface, BOOL, HSTRING, PWSTR},
    Win32::{Foundation::*, UI::Input::KeyboardAndMouse::*},
};
use windows_core::Result;

use crate::{push, take_pwstr, Ev, View, CLAIMS};

fn read(get: impl FnOnce(*mut PWSTR) -> Result<()>) -> Result<String> {
    let mut text = PWSTR::null();
    get(&mut text)?;
    Ok(take_pwstr(text))
}

fn flag(get: impl FnOnce(*mut BOOL) -> Result<()>) -> Result<bool> {
    let mut value = BOOL::default();
    get(&mut value)?;
    Ok(value.as_bool())
}

pub enum Asked {
    Dialog(ICoreWebView2ScriptDialogOpeningEventArgs, ICoreWebView2Deferral),
    Permission(ICoreWebView2PermissionRequestedEventArgs, ICoreWebView2Deferral),
}

impl Asked {
    pub fn dialog(args: ICoreWebView2ScriptDialogOpeningEventArgs) -> Result<Self> {
        DEFERRED.with(|d| d.borrow_mut().pop_front()).map(|d| Self::Dialog(args, d)).ok_or_else(|| E_FAIL.into())
    }

    pub fn permission(args: ICoreWebView2PermissionRequestedEventArgs) -> Result<Self> {
        DEFERRED.with(|d| d.borrow_mut().pop_front()).map(|d| Self::Permission(args, d)).ok_or_else(|| E_FAIL.into())
    }

    pub fn what(&self) -> Value {
        unsafe {
            match self {
                Self::Dialog(args, _) => {
                    let mut kind = COREWEBVIEW2_SCRIPT_DIALOG_KIND::default();
                    let _ = args.Kind(&mut kind);
                    let text = read(|p| args.Message(p)).unwrap_or_default();
                    match kind {
                        COREWEBVIEW2_SCRIPT_DIALOG_KIND_ALERT => json!({ "kind": "alert", "text": text }),
                        COREWEBVIEW2_SCRIPT_DIALOG_KIND_PROMPT => json!({ "kind": "prompt", "text": text, "value": read(|p| args.DefaultText(p)).unwrap_or_default() }),
                        COREWEBVIEW2_SCRIPT_DIALOG_KIND_BEFOREUNLOAD => json!({ "kind": "leave", "text": text }),
                        _ => json!({ "kind": "confirm", "text": text }),
                    }
                }
                Self::Permission(args, _) => {
                    let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                    let _ = args.PermissionKind(&mut kind);
                    let wants = match kind {
                        COREWEBVIEW2_PERMISSION_KIND_CAMERA | COREWEBVIEW2_PERMISSION_KIND_MICROPHONE => "media",
                        COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION => "geolocation",
                        COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS => "notifications",
                        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ => "clipboard",
                        _ => "something",
                    };
                    json!({ "kind": "permission", "origin": read(|p| args.Uri(p)).unwrap_or_default(), "wants": wants })
                }
            }
        }
    }

    pub fn answer(self, yes: bool, value: Option<&str>) -> Result<()> {
        unsafe {
            match self {
                Self::Dialog(args, deferral) => {
                    if yes {
                        if let Some(value) = value {
                            args.SetResultText(&HSTRING::from(value))?;
                        }
                        args.Accept()?;
                    }
                    deferral.Complete()
                }
                Self::Permission(args, deferral) => {
                    args.SetState(if yes { COREWEBVIEW2_PERMISSION_STATE_ALLOW } else { COREWEBVIEW2_PERMISSION_STATE_DENY })?;
                    deferral.Complete()
                }
            }
        }
    }
}

thread_local! {
    static DEFERRED: std::cell::RefCell<std::collections::VecDeque<ICoreWebView2Deferral>> = const { std::cell::RefCell::new(std::collections::VecDeque::new()) };
}

fn say(id: &str, on: &str, more: Value) {
    let mut event = json!({ "on": on, "id": id });
    if let (Some(event), Some(more)) = (event.as_object_mut(), more.as_object()) {
        event.extend(more.clone());
    }
    push(Ev::Page(id.into(), event));
}

fn key_name(code: u32) -> Option<String> {
    let name = match VIRTUAL_KEY(code as u16) {
        VK_ESCAPE => "Escape",
        VK_TAB => "Tab",
        VK_RETURN => "Enter",
        VK_LEFT => "ArrowLeft",
        VK_RIGHT => "ArrowRight",
        VK_UP => "ArrowUp",
        VK_DOWN => "ArrowDown",
        VK_OEM_COMMA => ",",
        VK_OEM_PERIOD => ".",
        VK_OEM_PLUS | VK_ADD => "+",
        VK_OEM_MINUS | VK_SUBTRACT => "-",
        VK_OEM_5 => "\\",
        _ => match code {
            0x30..=0x39 | 0x41..=0x5a => return Some((code as u8 as char).to_ascii_lowercase().to_string()),
            0x70..=0x7b => return Some(format!("F{}", code - 0x6f)),
            _ => return None,
        },
    };
    Some(name.into())
}

fn claimed(code: u32) -> Option<Value> {
    let held = |key: VIRTUAL_KEY| unsafe { GetKeyState(key.0 as i32) < 0 };
    let name = key_name(code)?;
    CLAIMS.with(|claims| {
        claims.borrow().iter().find(|c| {
            let wants = |k: &str| c[k] == true;
            c["key"].as_str().is_some_and(|k| k.eq_ignore_ascii_case(&name)) && wants("mod") == held(VK_CONTROL) && wants("shift") == held(VK_SHIFT) && wants("alt") == held(VK_MENU)
        }).cloned()
    })
}

pub fn listen(id: &str, view: &View) -> Result<()> {
    let web = &view.web;
    let mut token = 0;
    unsafe {
        let settings = web.Settings()?;
        settings.SetAreDefaultScriptDialogsEnabled(false)?;
        settings.SetIsStatusBarEnabled(false)?;
        settings.SetIsWebMessageEnabled(false)?;
        settings.cast::<ICoreWebView2Settings4>()?.SetIsPasswordAutosaveEnabled(false)?;

        let me = id.to_string();
        web.add_DocumentTitleChanged(&DocumentTitleChangedEventHandler::create(Box::new(move |web, _| {
            if let Some(web) = web {
                say(&me, "title", json!({ "title": read(|p| web.DocumentTitle(p))? }));
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.cast::<ICoreWebView2_15>()?.add_FaviconChanged(&FaviconChangedEventHandler::create(Box::new(move |web, _| {
            if let Some(web) = web {
                let web: ICoreWebView2_15 = web.cast()?;
                say(&me, "icon", json!({ "icon": read(|p| web.FaviconUri(p))? }));
            }
            Ok(())
        })), &mut token)?;

        let place = |me: &str, web: &ICoreWebView2| -> Result<()> {
            say(me, "url", json!({ "url": read(|p| web.Source(p))?, "back": flag(|p| web.CanGoBack(p))?, "forward": flag(|p| web.CanGoForward(p))? }));
            Ok(())
        };
        let me = id.to_string();
        web.add_SourceChanged(&SourceChangedEventHandler::create(Box::new(move |web, _| web.map_or(Ok(()), |web| place(&me, &web)))), &mut token)?;
        let me = id.to_string();
        web.add_HistoryChanged(&HistoryChangedEventHandler::create(Box::new(move |web, _| web.map_or(Ok(()), |web| place(&me, &web)))), &mut token)?;

        let me = id.to_string();
        web.add_NavigationStarting(&NavigationStartingEventHandler::create(Box::new(move |_, _| {
            say(&me, "loading", json!({ "loading": true }));
            Ok(())
        })), &mut token)?;
        let me = id.to_string();
        web.add_NavigationCompleted(&NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            say(&me, "loading", json!({ "loading": false }));
            if let Some(args) = args {
                let mut status = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                args.WebErrorStatus(&mut status)?;
                if !flag(|p| args.IsSuccess(p))? && status != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                    say(&me, "failed", json!({ "reason": format!("{}", status.0) }));
                }
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.add_ContentLoading(&ContentLoadingEventHandler::create(Box::new(move |_, _| {
            say(&me, "content", json!({}));
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.add_ProcessFailed(&ProcessFailedEventHandler::create(Box::new(move |_, _| {
            say(&me, "failed", json!({ "reason": "The page has stopped." }));
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        view.ctl.add_GotFocus(&FocusChangedEventHandler::create(Box::new(move |_, _| {
            say(&me, "focus", json!({}));
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        view.ctl.add_MoveFocusRequested(&MoveFocusRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut reason = COREWEBVIEW2_MOVE_FOCUS_REASON::default();
                args.Reason(&mut reason)?;
                args.SetHandled(true)?;
                say(&me, "leave", json!({ "back": reason == COREWEBVIEW2_MOVE_FOCUS_REASON_PREVIOUS }));
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        view.ctl.add_AcceleratorKeyPressed(&AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let (mut kind, mut code) = (COREWEBVIEW2_KEY_EVENT_KIND::default(), 0);
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut code)?;
                if kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN {
                    if let Some(key) = claimed(code) {
                        args.SetHandled(true)?;
                        say(&me, "key", json!({ "key": key }));
                    }
                }
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.add_NewWindowRequested(&NewWindowRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                args.SetHandled(true)?;
                say(&me, "open", json!({ "url": read(|p| args.Uri(p))? }));
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.cast::<ICoreWebView2_11>()?.add_ContextMenuRequested(&ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                args.SetHandled(true)?;
                let mut at = POINT::default();
                args.Location(&mut at)?;
                let target = args.ContextMenuTarget()?;
                let mut menu = json!({ "x": at.x, "y": at.y, "editable": flag(|p| target.IsEditable(p))? });
                if flag(|p| target.HasLinkUri(p))? {
                    menu["link"] = json!(read(|p| target.LinkUri(p))?);
                }
                if flag(|p| target.HasSourceUri(p))? {
                    menu["image"] = json!(read(|p| target.SourceUri(p))?);
                }
                if flag(|p| target.HasSelection(p))? {
                    menu["selection"] = json!(read(|p| target.SelectionText(p))?);
                }
                say(&me, "menu", json!({ "menu": menu }));
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.add_ScriptDialogOpening(&ScriptDialogOpeningEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let deferral = args.GetDeferral()?;
                DEFERRED.with(|d| d.borrow_mut().push_back(deferral));
                push(Ev::Dialog(me.clone(), args));
            }
            Ok(())
        })), &mut token)?;
        let me = id.to_string();
        web.add_PermissionRequested(&PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let deferral = args.GetDeferral()?;
                DEFERRED.with(|d| d.borrow_mut().push_back(deferral));
                push(Ev::Permission(me.clone(), args));
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.add_ContainsFullScreenElementChanged(&ContainsFullScreenElementChangedEventHandler::create(Box::new(move |web, _| {
            if let Some(web) = web {
                say(&me, "full", json!({ "full": flag(|p| web.ContainsFullScreenElement(p))? }));
            }
            Ok(())
        })), &mut token)?;

        let me = id.to_string();
        web.cast::<ICoreWebView2_4>()?.add_DownloadStarting(&DownloadStartingEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                args.SetHandled(true)?;
                download(&me, args.DownloadOperation()?)?;
            }
            Ok(())
        })), &mut token)?;
    }
    Ok(())
}

fn download(id: &str, operation: ICoreWebView2DownloadOperation) -> Result<()> {
    let key = format!("{:?}", operation.as_raw());
    let me = id.to_string();
    let tell = move |operation: &ICoreWebView2DownloadOperation| -> Result<()> {
        let (mut received, mut total, mut state) = (0, 0, COREWEBVIEW2_DOWNLOAD_STATE::default());
        unsafe {
            operation.BytesReceived(&mut received)?;
            operation.TotalBytesToReceive(&mut total)?;
            operation.State(&mut state)?;
            let path = read(|p| operation.ResultFilePath(p))?;
            let name = path.rsplit(['\\', '/']).next().unwrap_or("").to_string();
            let state = match state {
                COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => "done",
                COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => "failed",
                _ => "going",
            };
            say(&me, "download", json!({ "download": { "key": key, "name": name, "received": received, "total": total, "state": state } }));
        }
        Ok(())
    };
    tell(&operation)?;
    let mut token = 0;
    let again = tell.clone();
    unsafe {
        operation.add_BytesReceivedChanged(&BytesReceivedChangedEventHandler::create(Box::new(move |op, _| op.map_or(Ok(()), |op| tell(&op)))), &mut token)?;
        operation.add_StateChanged(&StateChangedEventHandler::create(Box::new(move |op, _| op.map_or(Ok(()), |op| again(&op)))), &mut token)?;
    }
    Ok(())
}

fn call(view: &View, method: &str, params: Value) -> Result<()> {
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
    unsafe { view.web.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params.to_string()), &done) }
}

fn script(view: &View, code: &str) -> Result<()> {
    let done = ExecuteScriptCompletedHandler::create(Box::new(|_, _| Ok(())));
    unsafe { view.web.ExecuteScript(&HSTRING::from(code), &done) }
}

pub fn act(env: &ICoreWebView2Environment, id: &str, view: &View, act: &Value) -> Result<()> {
    let web = &view.web;
    unsafe {
        match act["do"].as_str().unwrap_or("") {
            "back" => web.GoBack(),
            "forward" => web.GoForward(),
            "reload" => web.Reload(),
            "stop" => web.Stop(),
            "go" => web.Navigate(&HSTRING::from(act["url"].as_str().unwrap_or(""))),
            "zoom" => view.ctl.SetZoomFactor(act["factor"].as_f64().unwrap_or(1.0)),
            "inspect" => web.OpenDevToolsWindow(),
            what @ ("cut" | "copy" | "paste" | "selectAll") => call(view, "Input.dispatchKeyEvent", json!({ "type": "keyDown", "commands": [what] })),
            "save" => script(view, &format!("{{const a=document.createElement('a');a.href={};a.download='';a.click()}}", act["url"])),
            "find" => {
                let find = web.cast::<ICoreWebView2_28>()?.Find()?;
                let term = act["text"].as_str().unwrap_or("").to_string();
                let same = FINDING.with(|f| f.replace(term.clone()) == term);
                if same {
                    return if act["back"] == true { find.FindPrevious() } else { find.FindNext() };
                }
                let options = env.cast::<ICoreWebView2Environment15>()?.CreateFindOptions()?;
                options.SetFindTerm(&HSTRING::from(term))?;
                options.SetSuppressDefaultFindDialog(true)?;
                options.SetShouldHighlightAllMatches(true)?;
                let tell = {
                    let (id, find) = (id.to_string(), find.clone());
                    move || -> Result<()> {
                        let (mut at, mut of) = (0, 0);
                        find.ActiveMatchIndex(&mut at)?;
                        find.MatchCount(&mut of)?;
                        say(&id, "found", json!({ "at": at, "of": of }));
                        Ok(())
                    }
                };
                let mut token = 0;
                let (one, two) = (tell.clone(), tell);
                find.add_ActiveMatchIndexChanged(&FindActiveMatchIndexChangedEventHandler::create(Box::new(move |_, _| one())), &mut token)?;
                find.add_MatchCountChanged(&FindMatchCountChangedEventHandler::create(Box::new(move |_, _| two())), &mut token)?;
                find.Start(&options, &FindStartCompletedHandler::create(Box::new(|_| Ok(()))))
            }
            "findEnd" => {
                FINDING.with(|f| f.take());
                web.cast::<ICoreWebView2_28>()?.Find()?.Stop()
            }
            _ => Ok(()),
        }
    }
}

thread_local! {
    static FINDING: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}

pub fn cdp(win: &str, seq: u64, view: &View, m: &Value) -> Result<()> {
    let win = win.to_string();
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, text| {
        let value = match result {
            Ok(()) => serde_json::from_str(&text).unwrap_or(Value::Null),
            Err(error) => json!({ "error": error.to_string() }),
        };
        push(Ev::Answer(win.clone(), seq, value));
        Ok(())
    }));
    unsafe { view.web.CallDevToolsProtocolMethod(&HSTRING::from(m["method"].as_str().unwrap_or("")), &HSTRING::from(m["params"].to_string()), &done) }
}

pub fn extension(win: &str, seq: u64, view: &View, path: &str) -> Result<()> {
    let win = win.to_string();
    let _ = w!("");
    let done = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |result, extension| {
        let value = match (result, extension) {
            (Ok(()), Some(extension)) => unsafe { json!({ "id": read(|p| extension.Id(p)).unwrap_or_default(), "name": read(|p| extension.Name(p)).unwrap_or_default() }) },
            (Err(error), _) => json!({ "error": error.to_string() }),
            _ => Value::Null,
        };
        push(Ev::Answer(win.clone(), seq, value));
        Ok(())
    }));
    unsafe { view.web.cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile7>()?.AddBrowserExtension(&HSTRING::from(path), &done) }
}
