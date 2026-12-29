// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::{
  borrow::Cow,
  io::{Cursor, Read},
  sync::{Arc, Mutex},
};

use cef::{rc::*, *};
use dioxus_debug_cell::RefCell;
use html5ever::{LocalName, interface::QualName, namespace_url, ns};
use http::{
  HeaderMap, HeaderName, HeaderValue,
  header::{CONTENT_SECURITY_POLICY, CONTENT_TYPE, ORIGIN},
};
use kuchiki::{Attribute, ExpandedName, NodeRef};
use tauri_runtime::{
  UserEvent,
  webview::{NavigationHandler, UriSchemeProtocolHandler},
  window::WindowId,
};
use tauri_utils::{
  config::{Csp, CspDirectiveSources},
  html::{parse as parse_html, serialize_node},
};
use url::Url;

use crate::{
  cef_impl::{
    client::{
      DragDropEventTarget, DragDropState, WebDragDropResourceRequestHandler,
      WebDragDropResourceRequestHandlerArgs,
    },
    given,
  },
  macros::wrap_with_args,
  runtime::RuntimeContext,
  webview::{CefInitScript, INITIAL_LOAD_URL},
};

type HttpResponse = Arc<RefCell<Option<http::Response<Cursor<Vec<u8>>>>>>;
/// Runs a closure on the runtime's main thread, see [`WebResourceHandler`]. Type-erased so
/// the CEF-side handlers, which are not generic over the user event type, can carry it.
pub(crate) type MainThreadDispatcher = Arc<dyn Fn(Box<dyn FnOnce() + Send>) + Send + Sync>;
pub(crate) type SchemeRegistry = Arc<
  Mutex<
    std::collections::HashMap<
      (i32, String),
      (
        String,
        Arc<Box<UriSchemeProtocolHandler>>,
        Arc<Vec<CefInitScript>>,
      ),
    >,
  >,
>;

fn csp_inject_initialization_scripts_hashes(
  existing_csp: String,
  initialization_scripts: &[CefInitScript],
  is_main_frame: bool,
) -> String {
  if initialization_scripts.is_empty() {
    return existing_csp;
  }

  let script_hashes: Vec<String> = initialization_scripts
    .iter()
    .filter(|script| script.runs_in_frame(is_main_frame))
    .map(|s| s.hash.clone())
    .collect();

  if script_hashes.is_empty() {
    return existing_csp;
  }

  let mut csp_map: std::collections::HashMap<String, CspDirectiveSources> =
    Csp::Policy(existing_csp.to_string()).into();

  let script_src = csp_map
    .entry("script-src".to_string())
    .or_insert_with(|| CspDirectiveSources::List(vec!["'self'".to_string()]));

  script_src.extend(script_hashes);

  Csp::DirectiveMap(csp_map).to_string()
}

fn inject_scripts_into_html_body(
  body: &[u8],
  initialization_scripts: &[CefInitScript],
  is_main_frame: bool,
) -> Option<Vec<u8>> {
  let Ok(body_str) = std::str::from_utf8(body) else {
    return None;
  };

  let document = parse_html(body_str.to_string());

  let head = if let Ok(ref head_node) = document.select_first("head") {
    head_node.as_node().clone()
  } else {
    let head_node = NodeRef::new_element(
      QualName::new(None, ns!(html), LocalName::from("head")),
      None,
    );
    document.prepend(head_node.clone());
    head_node
  };

  for init_script in initialization_scripts
    .iter()
    .rev()
    .filter(|script| script.runs_in_frame(is_main_frame))
  {
    let script_el = NodeRef::new_element(QualName::new(None, ns!(html), "script".into()), None);
    script_el.append(NodeRef::new_text(init_script.script.as_str()));
    head.prepend(script_el);
  }

  keep_encoding_declaration_first(&document, &head);

  Some(serialize_node(&document))
}

/// Keeps the document's character encoding declaration ahead of the injected scripts.
///
/// Chromium only pre-scans the first 1024 bytes of a document for a `<meta charset>`
/// declaration. The initialization scripts we prepend to `<head>` are much larger than
/// that, so an encoding declaration that used to be in the pre-scan window ends up out
/// of reach and the document is decoded with the fallback encoding (windows-1252)
/// instead. That mojibakes every non-ASCII byte in the page and in the injected scripts,
/// which additionally breaks the CSP hashes we compute over the UTF-8 source, so the
/// browser refuses to execute the affected script.
fn keep_encoding_declaration_first(document: &NodeRef, head: &NodeRef) {
  let existing_declaration = document.select("meta").ok().and_then(|metas| {
    metas.into_iter().find(|meta| {
      let attributes = meta.attributes.borrow();
      attributes.get("charset").is_some()
        || attributes
          .get("http-equiv")
          .map(|value| value.trim().eq_ignore_ascii_case("content-type"))
          .unwrap_or(false)
    })
  });

  match existing_declaration {
    // the document declares its encoding, move that declaration back into the pre-scan window
    Some(declaration) => {
      let node = declaration.as_node().clone();
      node.detach();
      head.prepend(node);
    }
    // no declaration at all: the assets are served as UTF-8 (this handler parses them as
    // such), so make that explicit instead of leaving it to the fallback encoding
    None => head.prepend(NodeRef::new_element(
      QualName::new(None, ns!(html), LocalName::from("meta")),
      [(
        ExpandedName::new(ns!(), LocalName::from("charset")),
        Attribute {
          prefix: None,
          value: "utf-8".into(),
        },
      )],
    )),
  }
}

pub struct OwnPage {
  origin: Option<String>,
  hosts: Vec<String>,
}

impl OwnPage {
  pub(crate) fn new<'a>(address: &str, schemes: impl Iterator<Item = &'a String>) -> Self {
    Self {
      origin: origin_of(address),
      hosts: schemes.map(|scheme| format!("{scheme}.localhost")).collect(),
    }
  }

  fn refuses(&self, address: &str, main_navigation: bool, initiator: &str) -> bool {
    let served = Url::parse(address).is_ok_and(|url| {
      url
        .host_str()
        .is_some_and(|host| self.hosts.iter().any(|own| own == host))
    });
    let own = self.origin.is_some()
      && (origin_of(initiator) == self.origin
        || (main_navigation && origin_of(address) == self.origin));
    served && !own
  }

  pub(crate) fn holds(&self, address: &str) -> bool {
    match &self.origin {
      Some(own) => origin_of(address).as_ref() == Some(own),
      None => address.starts_with("file:"),
    }
  }
}

pub(crate) fn origin_of(address: &str) -> Option<String> {
  let origin = Url::parse(address).ok()?.origin();
  origin.is_tuple().then(|| origin.ascii_serialization())
}

wrap_resource_request_handler! {
  struct RefusedRequestHandler;

  impl ResourceRequestHandler {
    fn on_before_resource_load(
      &self,
      _browser: Option<&mut Browser>,
      _frame: Option<&mut Frame>,
      _request: Option<&mut Request>,
      _callback: Option<&mut Callback>,
    ) -> ReturnValue {
      sys::cef_return_value_t::RV_CANCEL.into()
    }
  }
}

wrap_with_args! {
  wrap_request_handler => WebRequestHandlerArgs;

  pub struct WebRequestHandler<T: UserEvent> {
    navigation_handler: Option<Arc<NavigationHandler>>,
    frame_event_handler: Option<Arc<crate::FrameEventHandler>>,
    context: RuntimeContext<T>,
    window_id: WindowId,
    webview_id: u32,
    drag_drop_event_target: DragDropEventTarget,
    drag_drop_handler_enabled: bool,
    drag_drop_state: Arc<Mutex<DragDropState>>,
    page_end: PageEnd,
    certificate_errors: crate::CertificateErrorPolicy,
    own_page: Option<Arc<OwnPage>>,
    js_dialog_handler: Option<Arc<crate::JsDialogHandler>>,
  }

  impl RequestHandler {
    fn auth_credentials(
      &self,
      browser: Option<&mut Browser>,
      origin_url: Option<&CefString>,
      is_proxy: ::std::os::raw::c_int,
      host: Option<&CefString>,
      port: ::std::os::raw::c_int,
      realm: Option<&CefString>,
      _scheme: Option<&CefString>,
      callback: Option<&mut AuthCallback>,
    ) -> ::std::os::raw::c_int {
      let (Some(handler), Some(browser), Some(callback)) =
        (&self.js_dialog_handler, browser, callback)
      else {
        return 0;
      };
      let said = |one: Option<&CefString>| one.map(ToString::to_string).unwrap_or_default();
      let origin = if is_proxy != 0 {
        Some(format!("http://{}:{port}", said(host)))
      } else {
        origin_of(&said(origin_url))
      };
      let mut asked = crate::js_dialog::SignInAsked::new(
        handler.clone(),
        self.window_id,
        browser.clone(),
        crate::js_dialog::SignIn { origin, realm: said(realm) },
        callback.clone(),
      );
      cef::post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut asked))
    }

    /// Answers a TLS certificate that does not validate, per
    /// [`CertificateErrorPolicy`](crate::CertificateErrorPolicy).
    ///
    /// Returning 0 hands the error back to Chromium, which shows the SSL interstitial
    /// with its "proceed anyway" link. Cancelling instead means dropping the callback
    /// without continuing it: CEF reads a `false` return as "cancel this request", and
    /// the page gets a network error it cannot click past.
    fn on_certificate_error(
      &self,
      _browser: Option<&mut Browser>,
      cert_error: Errorcode,
      request_url: Option<&CefString>,
      _ssl_info: Option<&mut Sslinfo>,
      _callback: Option<&mut Callback>,
    ) -> ::std::os::raw::c_int {
      match self.certificate_errors {
        crate::CertificateErrorPolicy::ChromeInterstitial => 0,
        crate::CertificateErrorPolicy::Cancel => {
          // The URL can carry credentials and tokens, so only its origin is logged.
          let origin = request_url
            .map(ToString::to_string)
            .and_then(|url| url::Url::parse(&url).ok())
            .map(|url| url.origin().ascii_serialization())
            .unwrap_or_else(|| "an unknown origin".to_string());
          log::warn!(
            "cancelling a request to {origin}: its TLS certificate did not validate \
             (Chromium error {cert_error:?}), and the runtime is set to \
             CertificateErrorPolicy::Cancel"
          );
          1
        }
      }
    }
    fn on_render_process_terminated(
      &self,
      browser: Option<&mut Browser>,
      status: TerminationStatus,
      error_code: ::std::os::raw::c_int,
      error_string: Option<&CefString>,
    ) {
      self.page_end.tell(browser, tauri_runtime::webview::WebContentProcessTermination {
        reason: termination_reason(status),
        error_code: Some(error_code),
        error_string: error_string.map(ToString::to_string),
      });
    }

    fn on_before_browse(
      &self,
      browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      request: Option<&mut Request>,
      _user_gesture: ::std::os::raw::c_int,
      _is_redirect: ::std::os::raw::c_int,
    ) -> ::std::os::raw::c_int {
      let _ = (&self.context, self.window_id, self.webview_id);

      let Some(frame) = frame else {
        return 0;
      };
      let Some(request) = request else {
        return 0;
      };

      let url_str = CefString::from(&request.url()).to_string();

      if url_str == INITIAL_LOAD_URL {
        return 0;
      }

      let Ok(url) = url::Url::parse(&url_str) else {
        return 0;
      };

      // Preserve the portable main-frame policy. Native observers receive only
      // admitted navigations, so a denied navigation cannot strand their barrier.
      if frame.is_main() != 0
        && (self.own_page.as_ref().is_some_and(|own_page| !own_page.holds(&url_str))
          || self.navigation_handler.as_ref().is_some_and(|handler| !handler(&url)))
      {
        return 1;
      }
      if let Some(page) = browser.as_ref().filter(|_| frame.is_main() != 0) {
        crate::js_dialog::page_goes_on(page.identifier());
      }
      crate::frame::emit_frame_event(
        &self.frame_event_handler,
        browser,
        Some(frame),
        crate::FrameEventKind::NavigationStarted { url },
      );
      0
    }

    fn resource_request_handler(
      &self,
      _browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      request: Option<&mut Request>,
      is_navigation: ::std::os::raw::c_int,
      _is_download: ::std::os::raw::c_int,
      request_initiator: Option<&CefString>,
      _disable_default_handling: Option<&mut ::std::os::raw::c_int>,
    ) -> Option<ResourceRequestHandler> {
      if let (Some(own_page), Some(request)) = (&self.own_page, request)
        && own_page.refuses(
          &CefString::from(&request.url()).to_string(),
          is_navigation != 0 && frame.is_some_and(|frame| frame.is_main() == 1),
          &request_initiator.map(ToString::to_string).unwrap_or_default(),
        )
      {
        return Some(RefusedRequestHandler::new());
      }

      // The handler only intercepts the drag-drop bridge requests; when the
      // bridge is disabled it would pass every request straight through, so skip
      // building (and cloning the context + state into) a handler that CEF calls
      // for every subresource/fetch/XHR the page makes.
      if !self.drag_drop_handler_enabled {
        return None;
      }

      Some(WebDragDropResourceRequestHandler::build(
        WebDragDropResourceRequestHandlerArgs {
          context: self.context.clone(),
          window_id: self.window_id,
          webview_id: self.webview_id,
          drag_drop_event_target: self.drag_drop_event_target,
          drag_drop_handler_enabled: self.drag_drop_handler_enabled,
          drag_drop_state: self.drag_drop_state.clone(),
        },
      ))
    }
  }
}

wrap_with_args! {
  wrap_resource_handler => WebResourceHandlerArgs;

  pub struct WebResourceHandler {
    webview_label: String,
    handler: Arc<Box<UriSchemeProtocolHandler>>,
    initialization_scripts: Arc<Vec<CefInitScript>>,
    // Whether the document this response is loaded into is the main frame. Scripts flagged
    // `for_main_frame_only` are skipped for subframes - the isolation iframe most notably -
    // matching both the wry runtime and the guard in the document-start script we register
    // over CDP for documents that are not served by a custom protocol.
    is_main_frame: bool,
    // Serialized origin of the main frame that initiated this request, captured
    // browser-side in the scheme handler factory. The renderer can issue an IPC
    // request before its execution context is fully wired to the loader; in
    // that window Chromium tags the request with `Origin: null` even though the
    // document already has a proper origin. We use this to repair the `Origin`
    // header in that case. `None` when the initiator is not the (non-opaque)
    // main frame, so sandboxed/subframe `Origin: null` requests are left as-is.
    initiator_origin: Option<String>,
    // Runs the protocol handler on the main thread, see `process_request`.
    main_thread: MainThreadDispatcher,
    // Filled in by the responder on the main thread, read back on the IO thread.
    response: HttpResponse,
  }

  impl ResourceHandler {
    /// Answers a request for a custom scheme with the app's protocol handler.
    ///
    /// CEF calls this on its IO thread; the handler is run on the main thread instead,
    /// which is where the wry runtime's handlers run (the platform webviews call their
    /// scheme handlers there) and what Tauri relies on. The `ipc` handler runs the invoked
    /// command while holding the plugin store lock, and the event loop takes that lock to
    /// deliver `RunEvent`s, so a command that waits on the main thread — a menu or tray
    /// command, say — deadlocks with it from any other thread. And the objects those
    /// commands create or drop, an `NSStatusItem` for one, are main-thread only.
    ///
    /// `responder` is safe to call from any thread, so a handler that responds
    /// asynchronously from a thread of its own keeps working.
    fn process_request(
      &self,
      request: Option<&mut Request>,
      callback: Option<&mut Callback>,
    ) -> ::std::os::raw::c_int {
      let Some(request) = request else { return 0 };
      let Some(callback) = callback else { return 0 };

      let url = CefString::from(&request.url()).to_string();
      let url = Url::parse(&url).ok();

      if let Some(url) = url {
        let callback = ThreadSafe(callback.clone());
        let response_store = ThreadSafe(self.response.clone());
        let initialization_scripts = self.initialization_scripts.clone();
        let is_main_frame = self.is_main_frame;
        let responder = Box::new(move |response: http::Response<Cow<'static, [u8]>>| {
          let is_html = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|ct| ct.to_str().ok())
            .map(|ct| ct.to_lowercase().starts_with("text/html"))
            .unwrap_or(false);

          let (parts, body) = response.into_parts();
          let body_bytes = body.into_owned();
          let body_bytes = if is_html {
            inject_scripts_into_html_body(&body_bytes, &initialization_scripts, is_main_frame)
              .unwrap_or(body_bytes)
          } else {
            body_bytes
          };

          let mut response = http::Response::from_parts(parts, Cursor::new(body_bytes));

          if let Some(csp) = response.headers_mut().get_mut(CONTENT_SECURITY_POLICY) {
            let csp_string = csp.to_str().unwrap_or_default().to_string();
            let new_csp = csp_inject_initialization_scripts_hashes(
              csp_string,
              &initialization_scripts,
              is_main_frame,
            );
            if let Ok(new_csp) = HeaderValue::from_str(&new_csp) {
              *csp = new_csp;
            }
          }

          response_store.into_owned().borrow_mut().replace(response);

          let callback = callback.into_owned();
          callback.cont();
        });

        let label = self.webview_label.clone();
        let handler = self.handler.clone();

        let data = read_request_body(request);
        let mut headers = get_request_headers(request);

        // The renderer can issue an IPC request before its execution context is
        // fully wired to the loader; in that window Chromium sends the request
        // with `Origin: null` even though the document already has a real
        // origin. Repair it from the initiating main frame's URL, which the
        // browser process tracks reliably. Only done when the renderer sent no
        // origin or a literal `null`, so a correct renderer-sent origin always
        // wins.
        if let Some(initiator_origin) = &self.initiator_origin {
          let origin_missing_or_null = headers
            .get(ORIGIN)
            .map(|value| value.as_bytes() == b"null")
            .unwrap_or(true);
          if origin_missing_or_null && let Ok(value) = HeaderValue::from_str(initiator_origin) {
            headers.insert(ORIGIN, value);
          }
        }

        let method_str = CefString::from(&request.method()).to_string();
        let method = http::Method::from_bytes(method_str.as_bytes()).unwrap_or(http::Method::GET);

        (self.main_thread)(Box::new(move || {
          let mut http_request = http::Request::builder()
            .method(method)
            .uri(request_uri(url.as_str()))
            .body(data)
            .unwrap_or_default();
          *http_request.headers_mut() = headers;
          // handler is Arc<Box<UriSchemeProtocol>>, so we need to dereference to call it
          (**handler)(&label, http_request, responder);
        }));
        1
      } else {
        0
      }
    }

    fn read(
      &self,
      data_out: *mut u8,
      bytes_to_read: ::std::os::raw::c_int,
      bytes_read: Option<&mut ::std::os::raw::c_int>,
      _callback: Option<&mut ResourceReadCallback>,
    ) -> ::std::os::raw::c_int {
      let Ok(bytes_to_read) = usize::try_from(bytes_to_read) else {
        return 0;
      };
      let data_out = unsafe { std::slice::from_raw_parts_mut(data_out, bytes_to_read) };
      let count = self
        .response
        .borrow_mut()
        .as_mut()
        .and_then(|response| response.body_mut().read(data_out).ok())
        .unwrap_or(0);
      if let Some(bytes_read) = bytes_read {
        let Ok(count) = count.try_into() else {
          return 0;
        };
        *bytes_read = count;
        if count > 0 {
          return 1;
        }
      }
      0
    }

    fn response_headers(
      &self,
      response: Option<&mut Response>,
      response_length: Option<&mut i64>,
      redirect_url: Option<&mut CefString>,
    ) {
      let (Some(response), Some(response_data)) = (response, &*self.response.borrow()) else {
        return;
      };

      response.set_status(response_data.status().as_u16() as i32);
      let mut content_type = None;

      // Set response headers and remember the MIME type for CEF.
      for (name, value) in response_data.headers() {
        let Ok(value) = value.to_str() else {
          continue;
        };

        response.set_header_by_name(Some(&name.as_str().into()), Some(&value.into()), 0);

        if name == CONTENT_TYPE {
          content_type.replace(value.to_string());
        }
      }

      response.set_header_by_name(Some(&"Cache-Control".into()), Some(&"no-store".into()), 1);

      let mime_type = content_type
        .as_ref()
        .and_then(|t| t.split(';').next())
        .map(str::trim)
        .unwrap_or("text/plain");
      response.set_mime_type(Some(&mime_type.into()));

      if let Some(length) = response_length {
        *length = -1;
      }

      if let Some(redirect_url) = redirect_url {
        let _ = std::mem::take(redirect_url);
      }
    }
  }
}

wrap_scheme_handler_factory! {
  pub struct UriSchemeHandlerFactory {
    registry: SchemeRegistry,
    scheme: String,
    main_thread: MainThreadDispatcher,
  }

  impl SchemeHandlerFactory {
    fn create(
      &self,
      browser: Option<&mut Browser>,
      frame: Option<&mut Frame>,
      _scheme_name: Option<&CefString>,
      _request: Option<&mut Request>,
    ) -> Option<ResourceHandler> {
      let id = browser?.identifier();
      let (webview_label, handler, initialization_scripts) = self
        .registry
        .lock()
        .unwrap()
        .get(&(id, self.scheme.clone()))
        .cloned()?;

      // A subframe navigation is the only case we can positively identify here, so anything
      // else (a null frame included) keeps the main frame behavior of injecting everything.
      let is_main_frame = frame.as_ref().map(|frame| frame.is_main() == 1).unwrap_or(true);

      // Capture the initiating main frame's origin so `process_request` can
      // repair a racy `Origin: null` header. Restricted to the main frame: it
      // is never an opaque-origin (sandboxed) document in a Tauri webview, so
      // upgrading its origin is safe; subframes are intentionally left alone.
      let initiator_origin = frame
        .filter(|frame| frame.is_main() == 1)
        .map(|frame| CefString::from(&frame.url()).to_string())
        .and_then(|url| Url::parse(&url).ok())
        .map(|url| url.origin().ascii_serialization())
        .filter(|origin| origin != "null");

      Some(WebResourceHandler::build(WebResourceHandlerArgs {
        webview_label,
        handler,
        initialization_scripts,
        is_main_frame,
        initiator_origin,
        main_thread: self.main_thread.clone(),
        response: Arc::new(RefCell::new(None)),
      }))
    }
  }
}

struct ThreadSafe<T>(T);

impl<T> ThreadSafe<T> {
  fn into_owned(self) -> T {
    self.0
  }
}

unsafe impl<T> Send for ThreadSafe<T> {}
unsafe impl<T> Sync for ThreadSafe<T> {}

fn read_request_body(request: &mut Request) -> Vec<u8> {
  let mut body = Vec::new();

  if let Some(post_data) = request.post_data() {
    let mut elements = vec![None; post_data.element_count()];
    post_data.elements(Some(&mut elements));
    for element in elements.into_iter().flatten() {
      match element.get_type().as_ref() {
        sys::cef_postdataelement_type_t::PDE_TYPE_BYTES => {
          let size = element.bytes_count();
          if size > 0 {
            let mut buf = vec![0u8; size];
            // Copy bytes into our buffer
            let copied = element.bytes(size, buf.as_mut_ptr());
            // Safety: CEF promises it wrote `copied` bytes into buf
            unsafe {
              buf.set_len(copied);
            }
            body.extend(buf);
          }
        }
        sys::cef_postdataelement_type_t::PDE_TYPE_FILE => {
          // Read file from disk
          let file_path = CefString::from(&element.file()).to_string();
          if let Ok(mut file) = std::fs::File::open(&file_path) {
            use std::io::Read;
            let mut buf = Vec::new();
            if file.read_to_end(&mut buf).is_ok() {
              body.extend(buf);
            }
          }
        }
        _ => {}
      }
    }
  }

  body
}

fn get_request_headers(request: &mut Request) -> HeaderMap {
  headers_of(given::pairs(|map| request.header_map(Some(map))))
}

fn headers_of<T: AsRef<str>>(pairs: impl IntoIterator<Item = (T, T)>) -> HeaderMap {
  let mut headers = HeaderMap::new();
  for (name, value) in pairs {
    if let Ok(name) = HeaderName::from_bytes(name.as_ref().as_bytes())
      && let Ok(value) = HeaderValue::from_bytes(value.as_ref().as_bytes())
    {
      headers.append(name, value);
    }
  }
  headers
}

fn request_uri(url: &str) -> http::Uri {
  if let Ok(uri) = url.parse() {
    return uri;
  }
  let mut escaped = String::with_capacity(url.len());
  for byte in url.bytes() {
    if byte.is_ascii_alphanumeric() || b"-._~:/?#[]@!$&'()*+,;=%".contains(&byte) {
      escaped.push(char::from(byte));
    } else {
      escaped.push_str(&format!("%{byte:02X}"));
    }
  }
  escaped.parse().unwrap_or_default()
}

#[cfg(test)]
mod header_tests {
  use super::*;

  #[test]
  fn a_header_the_http_crate_refuses_is_left_out_instead_of_panicking() {
    let headers = headers_of([
      ("x-kept", "1"),
      ("bad name", "2"),
      ("", "3"),
      ("x-bad(", "4"),
      ("x-values", "caf\u{e9}"),
      ("x-values", "line\nbreak"),
      ("x-values", "ok"),
    ]);
    assert_eq!(headers.len(), 3);
    assert_eq!(headers["x-kept"], "1");
    let values: Vec<_> = headers.get_all("x-values").iter().collect();
    assert_eq!(values.len(), 2);
    assert_eq!(values[0].as_bytes(), "caf\u{e9}".as_bytes());
    assert_eq!(values[1], "ok");
  }

  #[test]
  fn an_address_the_http_crate_refuses_is_escaped_instead_of_panicking() {
    let uri = request_uri("orden://localhost/a b\"c<d>|e");
    assert_eq!(uri.host(), Some("localhost"));
    assert!(uri.path().starts_with("/a%20b%22c%3Cd%3E"), "{uri}");
    assert_eq!(request_uri("http://ipc.localhost/plugin%3Ax?y=1").path(), "/plugin%3Ax");
  }
}

#[cfg(test)]
mod own_page_tests {
  use super::*;

  #[test]
  fn an_own_protocol_answers_the_page_of_its_window_and_no_frame_of_another_origin() {
    let schemes = ["tauri", "ipc", "asset"].map(String::from);
    let page = OwnPage::new("http://tauri.localhost/index.html", schemes.iter());
    assert!(!page.refuses("http://tauri.localhost/", true, ""));
    assert!(page.refuses("http://asset.localhost/x", true, "https://example.com"));
    assert!(page.refuses("http://asset.localhost/x", true, ""));
    for scheme in &schemes {
      let address = format!("http://{scheme}.localhost/x?y=1");
      assert!(!page.refuses(&address, false, "http://tauri.localhost"));
      for other in [
        "",
        "null",
        "file://",
        "https://example.com",
        "https://tauri.localhost",
        "http://asset.localhost",
        "http://tauri.localhost.example.com",
        "chrome-extension://dbjlfjaacppnhejbdmdjclmlnfbnammi",
      ] {
        assert!(page.refuses(&address, false, other), "{other} reaches {address}");
      }
    }
    assert!(!page.refuses("https://example.com/", false, "null"));
    let printed = OwnPage::new("file:///tmp/a.html", schemes.iter());
    assert!(printed.refuses("http://asset.localhost/x", true, "null"));
    assert!(printed.holds("file:///tmp/a.html"));
    assert!(!printed.holds("https://example.com/"));
  }

  #[test]
  fn the_main_frame_of_an_own_window_stays_on_its_own_origin() {
    let own = |address| OwnPage::new(address, [].iter());
    let page = own("http://tauri.localhost/");
    assert!(page.holds("http://tauri.localhost/?channel=beta"));
    for away in ["https://example.com/", "http://asset.localhost/x.html", "data:text/html,x"] {
      assert!(!page.holds(away), "{away}");
    }
    assert!(own("http://localhost:1420/").holds("http://localhost:1420/quick-add.html"));
  }
}

// ==== Renderer termination boundary ====

#[derive(Clone, Default)]
pub(crate) struct PageEnd {
  pub(crate) frame_event_handler: Option<Arc<crate::FrameEventHandler>>,
  pub(crate) handler: Option<Arc<tauri_runtime::webview::OnWebContentProcessTerminateHandler>>,
}

impl PageEnd {
  fn tell(
    &self,
    browser: Option<&mut Browser>,
    ended: tauri_runtime::webview::WebContentProcessTermination,
  ) {
    let mut frame = browser.as_ref().and_then(|browser| browser.main_frame());
    crate::frame::emit_frame_event(
      &self.frame_event_handler,
      browser,
      frame.as_mut(),
      crate::FrameEventKind::RendererTerminated,
    );
    if let Some(handler) = &self.handler {
      handler(ended);
    }
  }

  pub(crate) fn heard(&self, browser: &Browser, method: &str, params: &[u8]) {
    if let_go(method, params) {
      let mut told = PageLetGo::new(self.clone(), browser.clone());
      cef::post_task(sys::cef_thread_id_t::TID_UI.into(), Some(&mut told));
    }
  }
}

wrap_task! {
  struct PageLetGo {
    page_end: PageEnd,
    browser: Browser,
  }

  impl Task {
    fn execute(&self) {
      if self.browser.is_valid() == 0 {
        return;
      }
      self.page_end.tell(
        Some(&mut self.browser.clone()),
        tauri_runtime::webview::WebContentProcessTermination {
          reason: tauri_runtime::webview::WebContentProcessTerminationReason::Normal,
          error_code: None,
          error_string: None,
        },
      );
    }
  }
}

fn let_go(method: &str, params: &[u8]) -> bool {
  method == "Inspector.detached"
    && serde_json::from_slice::<serde_json::Value>(params)
      .is_ok_and(|said| said["reason"] == "Render process gone.")
}

fn termination_reason(
  status: TerminationStatus,
) -> tauri_runtime::webview::WebContentProcessTerminationReason {
  use tauri_runtime::webview::WebContentProcessTerminationReason as Reason;
  match status {
    TerminationStatus::ABNORMAL_TERMINATION => Reason::Abnormal,
    TerminationStatus::PROCESS_WAS_KILLED => Reason::Killed,
    TerminationStatus::PROCESS_CRASHED => Reason::Crashed,
    TerminationStatus::PROCESS_OOM => Reason::OutOfMemory,
    TerminationStatus::LAUNCH_FAILED => Reason::LaunchFailed,
    TerminationStatus::INTEGRITY_FAILURE => Reason::IntegrityFailure,
    _ => Reason::Unknown,
  }
}

#[cfg(test)]
mod termination_tests {
  use super::*;
  use tauri_runtime::webview::WebContentProcessTerminationReason as Reason;

  #[test]
  fn a_page_process_the_engine_lets_go_is_told_from_a_page_that_closes() {
    let gone = br#"{"reason":"Render process gone."}"#;
    assert!(let_go("Inspector.detached", gone));
    assert!(!let_go("Inspector.detached", br#"{"reason":"target_closed"}"#));
    assert!(!let_go("Inspector.targetCrashed", b"{}"));
    assert!(!let_go("Inspector.detached", b""));
  }

  #[test]
  fn preserves_every_cef_termination_reason() {
    for (status, expected) in [
      (TerminationStatus::ABNORMAL_TERMINATION, Reason::Abnormal),
      (TerminationStatus::PROCESS_WAS_KILLED, Reason::Killed),
      (TerminationStatus::PROCESS_CRASHED, Reason::Crashed),
      (TerminationStatus::PROCESS_OOM, Reason::OutOfMemory),
      (TerminationStatus::LAUNCH_FAILED, Reason::LaunchFailed),
      (
        TerminationStatus::INTEGRITY_FAILURE,
        Reason::IntegrityFailure,
      ),
      (TerminationStatus::NUM_VALUES, Reason::Unknown),
    ] {
      assert_eq!(termination_reason(status), expected);
    }
  }
}
