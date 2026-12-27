// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::{
  fs::create_dir_all,
  path::{Component, Path, PathBuf},
  sync::{Arc, Mutex},
};

use base64::Engine;
use cef::*;
use sha2::{Digest, Sha256};
use tauri_runtime::webview::WebviewAttributes;
use tauri_utils::Theme;

use crate::cef_impl::{preferences, request_handler};

#[inline]
fn theme_to_color_variant(theme: Option<Theme>) -> ColorVariant {
  match theme {
    Some(Theme::Dark) => ColorVariant::DARK,
    Some(Theme::Light) => ColorVariant::LIGHT,
    _ => ColorVariant::SYSTEM,
  }
}

pub(crate) fn apply_theme_scheme(request_context: Option<&RequestContext>, theme: Option<Theme>) {
  if let Some(request_context) = request_context {
    request_context.set_chrome_color_scheme(
      theme_to_color_variant(theme),
      0,
    );
  }
}

/// Resolves a CEF-compatible cache path for a per-webview request context.
///
/// CEF requires `RequestContextSettings.cache_path` to be either empty (which
/// puts the context in incognito mode) or an absolute path that is equal to,
/// or a child directory of, `Settings.root_cache_path` (which defaults to
/// `Settings.cache_path` when not set explicitly). Any value outside of that
/// root makes `request_context_create_context` (and downstream browser
/// creation) fail.
///
/// To support an arbitrary [`WebviewAttributes::data_directory`] while
/// honoring this constraint we:
///
/// * use the requested path directly when it already lives under the global
///   cache root, so callers that opt in to a path under the app cache get the
///   exact location they asked for;
/// * join relative paths without parent (`..`) components onto the root cache
///   path (typical short labels); and
/// * otherwise derive a stable direct child folder under `<root>/<hash>` from
///   the requested path, preserving isolation between webviews. Distinct
///   `data_directory` values produce distinct profiles, and the same value
///   maps to the same on-disk profile across runs.
pub(crate) fn resolve_request_context_cache_path(global_cache_path: &Path, data_directory: &Path) -> PathBuf {
  if data_directory.is_absolute() {
    if data_directory.starts_with(global_cache_path) {
      return data_directory.to_path_buf();
    } else {
      log::warn!(
        "data directory is not a child of the global cache path, we will derive a profile hash from it"
      );
    }
  } else if !data_directory
    .components()
    .any(|component| matches!(component, Component::ParentDir))
  {
    return global_cache_path.join(data_directory);
  } else {
    log::warn!(
      "data directory is a relative path with parent components, we will derive a profile hash from it"
    );
  }

  let mut hasher = Sha256::new();
  hasher.update(data_directory.as_os_str().as_encoded_bytes());
  let hash = hasher.finalize();
  let suffix = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(&hash[..16]);
  let path = global_cache_path.join(format!("Profile-{suffix}"));
  log::info!(
    "derived profile hash from data directory: {suffix}, cache path: {}",
    path.display()
  );
  path
}

/// The profile directory a [`WebviewAttributes::data_store_identifier`] maps to, named by
/// the identifier spelled as the UUID WKWebView would show for it.
fn data_store_directory_name(identifier: &[u8; 16]) -> String {
  let hex: String = identifier
    .iter()
    .map(|byte| format!("{byte:02x}"))
    .collect();
  format!(
    "DataStore-{}-{}-{}-{}-{}",
    &hex[0..8],
    &hex[8..12],
    &hex[12..16],
    &hex[16..20],
    &hex[20..32]
  )
}

type ProfileAnswered = Arc<Mutex<Option<Box<dyn FnOnce(Option<&mut RequestContext>) + Send>>>>;

wrap_request_context_handler! {
  struct ProfileHandler {
    answered: ProfileAnswered,
  }

  impl RequestContextHandler {
    fn on_request_context_initialized(&self, request_context: Option<&mut RequestContext>) {
      if let Some(request_context) = request_context.as_deref() {
        keep_open(request_context);
      }
      answer(&self.answered, request_context);
    }
  }
}

fn answer(answered: &ProfileAnswered, request_context: Option<&mut RequestContext>) {
  let answered = answered.lock().unwrap().take();
  if let Some(answered) = answered {
    answered(request_context);
  }
}

/// Opens the profile at `cache_path`, an absolute path under the root cache path, and
/// returns at once. `answered` runs on the CEF UI thread with the open profile, or with
/// [`None`] when the engine refused it. A webview is only ever created in a profile that is
/// open.
pub fn open_profile(
  cache_path: &Path,
  answered: impl FnOnce(Option<&mut RequestContext>) + Send + 'static,
) {
  let settings = RequestContextSettings {
    cache_path: own_cache_path(cache_path),
    ..Default::default()
  };
  let answered: ProfileAnswered = Arc::new(Mutex::new(Some(Box::new(answered))));
  let mut handler = ProfileHandler::new(answered.clone());
  if request_context_create_context(Some(&settings), Some(&mut handler)).is_none() {
    log::error!("the engine refused the profile {}", cache_path.display());
    answer(&answered, None);
  }
}

fn own_cache_path(cache_path: &Path) -> CefStringUtf16 {
  if let Err(error) = create_dir_all(cache_path) {
    log::error!(
      "failed to create request context cache directory {}: {error}",
      cache_path.display()
    );
  }
  CefStringUtf16::from(cache_path.to_string_lossy().as_ref())
}

/// Applies a fixed-server proxy to a request context via the Chromium `proxy`
/// preference. Must be called after the request context has initialized.
///
/// This is the per-webview `WebviewAttributes::proxy_url`; an application-wide proxy is
/// the same preference written through `Cef::proxy`, and whichever is applied last wins
/// on a given context.
fn apply_proxy(request_context: &RequestContext, proxy_url: &url::Url) {
  let scheme = match proxy_url.scheme() {
    "socks5" | "socks5h" => "socks5",
    "socks4" | "socks4a" => "socks4",
    "https" => "https",
    _ => "http",
  };
  let Some(host) = proxy_url.host_str() else {
    log::warn!("ignoring proxy URL without a host: {proxy_url}");
    return;
  };
  let server = match proxy_url.port_or_known_default() {
    Some(port) => format!("{scheme}://{host}:{port}"),
    None => format!("{scheme}://{host}"),
  };

  // A webview that asked for a proxy and did not get one would silently send its traffic
  // straight out, so unlike most preferences this one is worth a warning.
  if !preferences::set_preference(
    request_context,
    "proxy",
    &serde_json::json!({ "mode": "fixed_servers", "server": server }),
  ) {
    log::warn!("failed to apply the proxy preference to the CEF request context");
  }
}

/// Creates a per-webview [`RequestContext`] and registers Tauri's custom URI
/// scheme handler factories on it.
///
/// CEF only synchronously initializes the request context when its `cache_path`
/// equals `Settings.root_cache_path` (it then reuses the global "Default"
/// profile via `GetPrimaryUserProfile()`), when the cache_path is empty
/// (off-the-record profile), or when the profile is open already. Any other
/// path takes `ChromeBrowserContext::InitializeAsync`'s `CreateProfileAsync`
/// branch, which finishes asynchronously, and
/// `browser_host_create_browser_sync` would then fail
/// `CefRequestContextImpl::VerifyBrowserContext()`. So a profile is opened with
/// [`open_profile`] first, and a webview in one that is not open is refused here.
pub(crate) fn request_context_from_webview_attributes<'a>(
  global_cache_path: &Path,
  webview_attributes: &WebviewAttributes,
  profile_preferences: &[(String, serde_json::Value)],
  content_settings: &[(ContentSettingTypes, ContentSettingValues)],
  custom_schemes: impl IntoIterator<Item = &'a String>,
  custom_protocol_scheme: &str,
  scheme_registry: request_handler::SchemeRegistry,
  main_thread: request_handler::MainThreadDispatcher,
) -> Option<RequestContext> {
  let cache_path = if webview_attributes.incognito {
    CefStringUtf16::from("")
  } else if let Some(data_directory) = &webview_attributes.data_directory {
    own_cache_path(&resolve_request_context_cache_path(
      global_cache_path,
      data_directory,
    ))
  } else if let Some(identifier) = &webview_attributes.data_store_identifier {
    // WKWebView's `WKWebsiteDataStore(forIdentifier:)` names a persistent store by UUID.
    // CEF's separate store is a separate request context cache path, so the identifier
    // names a profile directory under the root the way a relative `data_directory` does.
    // `data_directory` wins when both are set: an application sets both to cover the
    // platforms each one is for, and either gives it the same isolation here.
    own_cache_path(&global_cache_path.join(data_store_directory_name(identifier)))
  } else {
    let global_context =
      request_context_get_global_context().expect("Failed to get global request context");
    keep_open(&global_context);
    // global_cache_path does not work here - global_context.cache_path() returns the proper profile path.
    (&global_context.cache_path()).into()
  };

  let settings = RequestContextSettings {
    cache_path,
    ..Default::default()
  };

  let request_context = request_context_create_context(Some(&settings), None)?;
  let opened = CefString::from(&request_context.cache_path()).to_string();
  if !is_open(&KEPT_OPEN.lock().unwrap(), &opened) {
    log::error!("a webview was asked for in the profile {opened}, which is not open");
    return None;
  }
  preferences::apply_app_webview_preferences(&request_context, profile_preferences);
  preferences::apply_default_content_settings(&request_context, content_settings);
  if let Some(proxy_url) = &webview_attributes.proxy_url {
    apply_proxy(&request_context, proxy_url);
  }

  for scheme in custom_schemes {
    request_context.register_scheme_handler_factory(
      Some(&custom_protocol_scheme.into()),
      Some(&format!("{scheme}.localhost").as_str().into()),
      Some(&mut request_handler::UriSchemeHandlerFactory::new(
        scheme_registry.clone(),
        scheme.clone(),
        main_thread.clone(),
      )),
    );
  }

  Some(request_context)
}

const CARRIED: bool = cfg!(target_os = "macos");

static KEPT_OPEN: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn is_open(kept: &[String], cache_path: &str) -> bool {
  cache_path.is_empty() || kept.iter().any(|one| one == cache_path)
}

fn first_open(kept: &mut Vec<String>, cache_path: String) -> bool {
  if cache_path.is_empty() || kept.contains(&cache_path) {
    return false;
  }
  kept.push(cache_path);
  true
}

fn keep_open(request_context: &RequestContext) {
  let cache_path = CefString::from(&request_context.cache_path()).to_string();
  let first = KEPT_OPEN
    .lock()
    .map(|mut kept| first_open(&mut kept, cache_path))
    .unwrap_or(false);
  if first {
    std::mem::forget(request_context.clone());
    if CARRIED {
      super::client::carry(request_context);
    }
  }
}

#[cfg(test)]
mod kept_open_tests {
  use super::first_open;

  #[test]
  fn a_profile_is_kept_open_once_and_an_incognito_one_never() {
    let mut kept = Vec::new();
    assert!(first_open(&mut kept, "C:/chromium/store-a".into()));
    assert!(!first_open(&mut kept, "C:/chromium/store-a".into()));
    assert!(first_open(&mut kept, "C:/chromium/store-b".into()));
    assert!(!first_open(&mut kept, String::new()));
    assert_eq!(kept.len(), 2);
    assert!(super::is_open(&kept, "C:/chromium/store-b") && super::is_open(&kept, ""));
    assert!(!super::is_open(&kept, "C:/chromium/store-c"));
  }

  #[test]
  fn the_engine_s_loop_is_turned_by_its_pump_alone_and_never_inside_a_message() {
    fn sources(of: &std::path::Path, found: &mut Vec<(String, String)>) {
      for entry in std::fs::read_dir(of).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
          sources(&path, found);
        } else {
          let text = std::fs::read_to_string(&path).unwrap();
          let code = text.split("#[cfg(test)]").next().unwrap_or_default();
          found.push((path.to_string_lossy().replace('\\', "/"), code.to_string()));
        }
      }
    }
    let mut all = Vec::new();
    sources(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut all);
    let turns = ["cef::do_message_loop_work();", "run_message_loop(", "set_nestable_tasks_allowed("];
    let mut turning = all.iter().filter(|(_, code)| turns.iter().any(|one| code.contains(one)));
    let pump = turning.next().expect("the pump");
    assert!(pump.0.ends_with("/external_message_pump/mod.rs"), "{}", pump.0);
    assert!(turning.next().is_none());
    let runtime = all.iter().find(|(path, _)| path.ends_with("/src/runtime.rs")).unwrap();
    let ready = runtime.1.find("self.run_callback(RunEvent::Ready);").expect("the start");
    let answered = runtime.1.find("if !self.own_profile_answered.load(").expect("the profile");
    assert!(answered < ready && runtime.1.matches("RunEvent::Ready").count() == 1);
  }

  #[test]
  fn where_every_browser_is_alloy_each_profile_gets_a_chrome_window_for_extension_tabs_and_global_stays_default() {
    assert_eq!(super::CARRIED, cfg!(target_os = "macos"));
    let source = include_str!("request_context.rs").replace('\r', "");
    let code = source.split("#[cfg(test)]").next().unwrap_or(&source);
    let body = code.split("\nfn keep_open(").nth(1).unwrap_or_default();
    let body = body.split("\n}\n").next().unwrap_or_default();
    let first = body.find("if first {").expect("only a profile opened the first time");
    let carried = body.find("super::client::carry(request_context)").expect("its window");
    assert!(first < carried, "{body}");
    let unhosted = include_str!("client/unhosted.rs").replace('\r', "");
    let carry = unhosted.split("pub(crate) fn carry(").nth(1).unwrap_or_default();
    assert!(carry.contains("KEPT.call_once(keep_on_global)"), "{carry}");
    let made = unhosted.split("fn on_after_created(").nth(1).unwrap_or_default();
    let made = made.split("\n    }\n").next().unwrap_or_default();
    assert!(made.contains("Some(&mut OutOfSight::new(host))"), "{made}");
    assert!(carry.contains("windowed(&mut client, \"about:blank\", request_context)"), "{carry}");
    let windowed = unhosted.split("fn windowed(").nth(1).unwrap_or_default();
    assert!(windowed.contains("runtime_style: RuntimeStyle::CHROME"), "{windowed}");
    assert!(unhosted.contains("const LAST_USED: &str = \"profile.last_used\";"));
    assert!(unhosted.contains("const GLOBAL_PROFILE: &str = \"Default\";"));
    assert!(windowed.contains("browser_host_create_browser_sync(\n    Some(&info),\n    Some(client),"), "{windowed}");
  }
}

#[cfg(test)]
mod data_store_tests {
  use super::data_store_directory_name;

  #[test]
  fn a_data_store_identifier_names_a_uuid_shaped_directory() {
    let identifier = [
      0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd,
      0xef,
    ];
    assert_eq!(
      data_store_directory_name(&identifier),
      "DataStore-12345678-9abc-def0-0123-456789abcdef"
    );
  }

  #[test]
  fn distinct_identifiers_name_distinct_directories() {
    assert_ne!(
      data_store_directory_name(&[0; 16]),
      data_store_directory_name(&[1; 16])
    );
  }
}
