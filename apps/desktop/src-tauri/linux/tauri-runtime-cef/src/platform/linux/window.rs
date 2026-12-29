// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::{
  cell::{Cell, RefCell},
  os::raw::c_ulong,
  rc::Rc,
};
use tauri_runtime::ProgressBarState;
use tauri_runtime::dpi::PhysicalSize;
use tauri_utils::config::Color;
use winit::platform::gtk4::WindowExtGtk4;

use crate::window::AppWindow;

use super::{taskbar, utils::set_wm_state};

/// 24-bit X11 parent for CEF browser children.
///
/// GTK owns the toplevel layout and menu widgets, while CEF creates native X11
/// child windows. This host is kept sized to GTK's content box so CEF renders
/// below GTK UI instead of covering it. The host uses a 24-bit TrueColor visual
/// because CEF does not render correctly with the inherited GTK window visual on
/// all X11 setups.
///
/// Hierarchy:
/// - GtkApplicationWindow
///   - GtkBox
///     - menu
///     - content GtkBox
///   - CefX11Host, positioned over the content GtkBox
///     - CEF webview
///     - CEF webview
///     - CEF webview
pub(crate) struct CefX11Host {
  asked: Option<gtk::glib::SignalHandlerId>,
  default_vbox: gtk::Box,
  xid: c_ulong,
  unseen: c_ulong,
  colormap: c_ulong,
  geometry: Rc<HostGeometry>,
  /// CSS provider currently backing this window's background color, kept so it can be removed
  /// from the display instead of accumulating one provider per `set_background_color` call.
  background_color_provider: RefCell<Option<gtk::CssProvider>>,
  /// Whether the host is mapped; created mapped, unmapped while it only hosts offscreen webviews.
  mapped: Cell<bool>,
}

/// Geometry of the X11 host, shared with the GTK `layout` handler that keeps it up to date.
#[derive(Default)]
struct HostGeometry {
  size: Cell<PhysicalSize<u32>>,
  /// Set when [`Self::size`] changed and the CEF children have not been laid out against it yet.
  needs_relayout: Cell<bool>,
}

impl CefX11Host {
  pub(crate) fn new(window: &dyn winit::window::Window, label: &str) -> Option<Self> {
    use gtk::prelude::*;

    let gtk_window = window.gtk_window()?;
    let default_vbox = gtk::Box::new(gtk::Orientation::Vertical, 0);
    default_vbox.set_hexpand(true);
    default_vbox.set_vexpand(true);

    let webview_area = gtk::Box::new(gtk::Orientation::Vertical, 0);
    webview_area.set_hexpand(true);
    webview_area.set_vexpand(true);

    default_vbox.append(&webview_area);
    gtk_window.set_child(Some(&default_vbox));

    let parent_xid = window_xid(window)?;
    // The X server keeps no order between two connections, and a window made under one
    // it does not have yet is never made. GTK, this host and Chromium each have their
    // own, so each window is with the server before the next one is made under it.
    let display = gtk::prelude::WidgetExt::display(&gtk_window);
    display.sync();
    let initial_size = window.surface_size();
    let (xid, unseen, colormap) = create_cef_container(parent_xid, initial_size)?;

    let geometry = Rc::new(HostGeometry {
      size: Cell::new(initial_size),
      needs_relayout: Cell::new(false),
    });

    if let Some(surface) = gtk_window.surface() {
      let gtk_window = gtk_window.clone();
      let layout_webview_area = webview_area.clone();
      let layout_geometry = geometry.clone();
      surface.connect_layout(move |surface, _, _| {
        let size = set_cef_container_bounds(
          xid,
          &gtk_window,
          &layout_webview_area,
          surface.scale_factor().max(1) as f64,
        );
        if layout_geometry.size.replace(size) != size {
          // The content area changed without the toplevel being resized - a menu bar was
          // attached, hidden or shown - so winit emits no `SurfaceResized` and the CEF children
          // would keep the bounds computed against the previous host size.
          layout_geometry.needs_relayout.set(true);
        }
      });
    }

    Some(Self {
      asked: Some(hand_keyboard_on(&display, parent_xid, label.to_owned())),
      default_vbox,
      xid,
      unseen,
      colormap,
      geometry,
      background_color_provider: RefCell::new(None),
      mapped: Cell::new(true),
    })
  }

  pub(crate) fn default_vbox(&self) -> gtk::Box {
    self.default_vbox.clone()
  }

  /// CSS class carrying this window's background color. The X11 host id makes it unique per
  /// window, since the providers below are registered display-wide.
  fn background_color_class(&self) -> String {
    format!("tauri-cef-window-background-{}", self.xid)
  }

  pub(crate) fn set_visible(&self, visible: bool) {
    if self.mapped.replace(visible) == visible {
      return;
    }
    super::utils::with_cef_display((), |xlib, display| unsafe {
      if visible {
        (xlib.XMapWindow)(display, self.xid);
      } else {
        (xlib.XUnmapWindow)(display, self.xid);
      }
    });
  }

  pub(crate) fn size(&self) -> PhysicalSize<u32> {
    self.geometry.size.get()
  }

  /// Whether the host was resized by GTK since the last time the CEF children were laid out.
  pub(crate) fn take_needs_relayout(&self) -> bool {
    self.geometry.needs_relayout.replace(false)
  }

  fn take_background_color_provider(&self) -> Option<gtk::CssProvider> {
    self.background_color_provider.borrow_mut().take()
  }

  fn set_background_color_provider(&self, provider: gtk::CssProvider) {
    self.background_color_provider.replace(Some(provider));
  }
}

impl Drop for CefX11Host {
  fn drop(&mut self) {
    if let Some(asked) = self.asked.take() {
      use gtk::prelude::ObjectExt;
      gtk::prelude::WidgetExt::display(&self.default_vbox).disconnect(asked);
    }
    if let Some(provider) = self.background_color_provider.borrow_mut().take() {
      gtk::style_context_remove_provider_for_display(
        &gtk::prelude::WidgetExt::display(&self.default_vbox),
        &provider,
      );
    }

    super::utils::with_x11((), |xlib, display| unsafe {
      (xlib.XDestroyWindow)(display, self.xid);
      (xlib.XFreeColormap)(display, self.colormap);
    });
  }
}

impl AppWindow {
  pub(crate) fn cef_host_handle(&self) -> cef::sys::cef_window_handle_t {
    self.cef_host.xid as cef::sys::cef_window_handle_t
  }

  pub(crate) fn unseen_host_handle(&self) -> cef::sys::cef_window_handle_t {
    self.cef_host.unseen as cef::sys::cef_window_handle_t
  }

  /// The window's own X window, or `None` where winit has none to give: see `window_xid`.
  pub(crate) fn xid(&self) -> Option<c_ulong> {
    window_xid(self.window.as_ref())
  }

  pub(crate) fn raise_native(&self) {
    if let Some(xid) = self.xid() {
      super::utils::activate_window(xid);
    }
  }

  /// Applies the transient parent recorded by the window builder, if any.
  pub(crate) fn apply_transient_for(&self) {
    use gtk::prelude::GtkWindowExt;

    let Some(parent) = &self.attrs.transient_for else {
      return;
    };
    if let Some(window) = self.window.gtk_window() {
      window.set_transient_for(Some(parent));
    }
  }

  /// Note that this only covers the GTK widget tree: the CEF browsers are foreign X11 children
  /// that GTK does not dispatch events for, so the web contents stay interactive.
  pub(crate) fn set_enabled(&self, enabled: bool) {
    use gtk::prelude::*;

    if let Some(window) = self.window.gtk_window() {
      window.set_sensitive(enabled);
    }
  }

  pub(crate) fn is_enabled(&self) -> bool {
    use gtk::prelude::*;

    self
      .window
      .gtk_window()
      .map(|window| window.is_sensitive())
      .unwrap_or(true)
  }

  pub(crate) fn set_background_color(&self, color: Option<Color>) {
    use gtk::prelude::*;

    let Some(window) = self.window.gtk_window() else {
      return;
    };

    let display = gtk::prelude::WidgetExt::display(&window);
    let class = self.cef_host.background_color_class();

    // GTK has no way to replace a provider, so drop the one installed by the previous call -
    // otherwise every call leaves another provider registered on the display for good.
    if let Some(previous) = self.cef_host.take_background_color_provider() {
      gtk::style_context_remove_provider_for_display(&display, &previous);
    }

    let Some(color) = color else {
      window.remove_css_class(&class);
      return;
    };

    let provider = gtk::CssProvider::new();
    let css = format!(
      ".{class} {{ background-color: rgba({}, {}, {}, {:.3}); }}",
      color.0,
      color.1,
      color.2,
      f64::from(color.3) / 255.
    );
    provider.load_from_bytes(&gtk::glib::Bytes::from_owned(css));
    gtk::style_context_add_provider_for_display(
      &display,
      &provider,
      gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
    );
    window.add_css_class(&class);
    self.cef_host.set_background_color_provider(provider);
  }

  pub(crate) fn set_skip_taskbar(&self, skip: bool) {
    if let Some(xid) = self.xid() {
      set_wm_state(xid, skip, "_NET_WM_STATE_SKIP_TASKBAR", None);
    }
  }

  pub(crate) fn set_visible_on_all_workspaces(&self, visible: bool) {
    if let Some(xid) = self.xid() {
      set_wm_state(xid, visible, "_NET_WM_STATE_STICKY", None);
    }
  }

  pub(crate) fn set_progress_bar(&self, state: ProgressBarState) {
    taskbar::set_progress_bar(state);
  }
}

/// A window's X window, or `None` where winit gives none: a window on its way out, or
/// one that is not on X11. Orden's patch (lxorb/orden#1085): both used to stop the app,
/// the first by `expect` and the second by `panic!`; a window with no X window has nothing
/// to raise or mark, and a host that cannot be made under one is no host.
fn window_xid(window: &dyn winit::window::Window) -> Option<c_ulong> {
  let handle = window.window_handle().ok()?;
  let xid = match handle.as_raw() {
    RawWindowHandle::Xlib(handle) => handle.window as c_ulong,
    RawWindowHandle::Xcb(handle) => handle.window.get() as c_ulong,
    _ => return None,
  };
  super::webview::known(xid)
}

/// A window manager gives the keyboard to a window that says it takes `input`. The page pressed
/// has it from there a moment later, and Chromium takes that as a loss of it and closes the list
/// the press just opened. A window that says it takes none is asked with `WM_TAKE_FOCUS`, and
/// gives the keyboard to its page in one step. GTK says `input` each time it writes its hints,
/// and would answer with a hidden window of its own, where no page hears a key.
fn hand_keyboard_on(
  display: &gtk::gdk::Display,
  window: c_ulong,
  label: String,
) -> gtk::glib::SignalHandlerId {
  use gtk::{glib, prelude::*};
  use x11_dl::xlib::*;

  let (protocols, take_focus, state) = super::utils::with_x11((0, 0, 0), |xlib, display| {
    let atom = |name| super::utils::atom(xlib, display, name);
    (atom("WM_PROTOCOLS"), atom("WM_TAKE_FOCUS"), atom("_NET_WM_STATE"))
  });
  take_no_input(window);
  let in_front = Cell::new(false);
  display.connect_local("xevent", false, move |said| {
    let event = said[1].get::<glib::Pointer>().ok()? as *const XEvent;
    let (asked, hinted) = unsafe { ((*event).client_message, (*event).property) };
    let ours = asked.window == window;
    if ours && hinted.type_ == PropertyNotify && hinted.atom == XA_WM_HINTS {
      take_no_input(window);
    }
    if ours && hinted.type_ == PropertyNotify && hinted.atom == state {
      let now = is_in_front(window);
      if !in_front.replace(now) && now {
        crate::keys::asked(&label, hinted.time as u32);
      }
    }
    let taken = ours
      && asked.type_ == ClientMessage
      && asked.message_type == protocols
      && asked.data.get_long(0) as c_ulong == take_focus;
    if taken {
      let time = asked.data.get_long(1) as c_ulong;
      if !crate::keys::asked(&label, time as u32) {
        super::utils::with_x11((), |xlib, display| unsafe {
          (xlib.XSetInputFocus)(display, window, RevertToParent, time);
        });
      }
    }
    Some(taken.to_value())
  })
}

/// Whether the window manager says that this window has the keyboard. It says so too when the
/// server refused the keyboard it gave with the time of an older press, and when it read GTK's
/// own hint as the window was mapped and gave the frame the keyboard without a word.
fn is_in_front(window: c_ulong) -> bool {
  super::utils::with_x11(false, |xlib, display| {
    let focused =
      super::utils::atom(xlib, display, "_NET_WM_STATE_FOCUSED") as std::os::raw::c_long;
    super::monitor::get_property(xlib, display, window, "_NET_WM_STATE", x11_dl::xlib::XA_ATOM)
      .is_some_and(|states| states.contains(&focused))
  })
}

fn take_no_input(window: c_ulong) {
  use x11_dl::xlib::InputHint;

  super::utils::with_x11((), |xlib, display| unsafe {
    let Some(hints) = (xlib.XGetWMHints)(display, window).as_mut() else {
      return;
    };
    if hints.flags & InputHint == 0 || hints.input != 0 {
      hints.flags |= InputHint;
      hints.input = 0;
      (xlib.XSetWMHints)(display, window, hints);
    }
    (xlib.XFree)((hints as *mut x11_dl::xlib::XWMHints).cast());
  });
}

fn create_cef_container(
  parent_xid: c_ulong,
  initial_size: PhysicalSize<u32>,
) -> Option<(c_ulong, c_ulong, c_ulong)> {
  use x11_dl::xlib::*;

  super::utils::with_x11(None, |xlib, display| unsafe {
    let screen = (xlib.XDefaultScreen)(display);
    let root = (xlib.XRootWindow)(display, screen);
    let mut visual_info: x11_dl::xlib::XVisualInfo = std::mem::zeroed();

    if (xlib.XMatchVisualInfo)(
      display,
      screen,
      24,
      x11_dl::xlib::TrueColor,
      &mut visual_info,
    ) == 0
    {
      return None;
    }

    let colormap = (xlib.XCreateColormap)(display, root, visual_info.visual, AllocNone);
    if colormap == 0 {
      return None;
    }

    let mut attrs: XSetWindowAttributes = std::mem::zeroed();
    attrs.event_mask = ExposureMask | StructureNotifyMask;
    attrs.colormap = colormap;
    attrs.border_pixel = 0;

    let xid = (xlib.XCreateWindow)(
      display,
      parent_xid as Window,
      0,
      0,
      initial_size.width,
      initial_size.height,
      0,
      visual_info.depth,
      InputOutput as _,
      visual_info.visual,
      CWEventMask | CWColormap | CWBorderPixel,
      &mut attrs,
    );
    if xid == 0 {
      (xlib.XFreeColormap)(display, colormap);
      return None;
    }

    let unseen = (xlib.XCreateSimpleWindow)(display, xid, 0, 0, 1, 1, 0, 0, 0);
    (xlib.XMapWindow)(display, xid);
    (xlib.XSync)(display, 0);
    Some((xid, unseen, colormap))
  })
}

/// Moves and resizes the X11 host over the GTK content area, returning its new size.
///
/// GTK4 widget geometry is in logical units while the X11 toplevel GDK creates is sized in device
/// pixels (logical * scale), so every value handed to `XMoveResizeWindow` must be scaled - without
/// it the host covers only 1/scale of the window on HiDPI screens.
fn set_cef_container_bounds(
  xid: c_ulong,
  gtk_window: &gtk::ApplicationWindow,
  webview_area: &gtk::Box,
  scale_factor: f64,
) -> PhysicalSize<u32> {
  use gtk::prelude::*;

  let width = (webview_area.width() as f64 * scale_factor).round() as u32;
  let height = (webview_area.height() as f64 * scale_factor).round() as u32;
  let point = gtk::graphene::Point::new(0.0, 0.0);
  let point = webview_area
    .compute_point(gtk_window, &point)
    .unwrap_or_else(|| gtk::graphene::Point::new(0.0, 0.0));
  let x = (point.x() as f64 * scale_factor).round() as i32;
  let y = (point.y() as f64 * scale_factor).round() as i32;

  super::utils::with_x11((), |xlib, display| unsafe {
    (xlib.XMoveResizeWindow)(display, xid as _, x, y, width, height);
  });

  PhysicalSize::new(width, height)
}
