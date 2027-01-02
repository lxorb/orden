// Copyright 2019-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use cef::ImplBrowserHost;
use objc2::rc::Retained;
use objc2_app_kit::{NSColor, NSView};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use tauri_runtime::dpi::PhysicalSize;
use tauri_utils::config::Color;

use crate::webview::AppWebview;

use super::utils;

impl AppWebview {
  fn try_nsview(&self) -> Option<Retained<NSView>> {
    let view = self.host.window_handle().cast::<NSView>();
    // CEF does not clear this address when the view goes, so it may be read only
    // while the page is in its window's list, see [`Self::destroy_host_window`].
    unsafe { Retained::<NSView>::retain(view) }
  }

  pub(crate) fn nsview(&self) -> Retained<NSView> {
    self.try_nsview().expect("failed to retain NSView")
  }

  pub(crate) fn native_visible(&self) -> Option<bool> {
    Some(!self.try_nsview()?.isHiddenOrHasHiddenAncestor())
  }

  pub(crate) fn set_background_color(&self, color: Option<Color>) {
    let nsview = self.nsview();

    nsview.setWantsLayer(true);

    let Some(layer) = nsview.layer() else {
      return;
    };

    let nscolor = color
      .map(utils::ns_color_from_tauri_color)
      .unwrap_or_else(NSColor::windowBackgroundColor);

    let cg_color = nscolor.CGColor();
    layer.setBackgroundColor(Some(&*cg_color));
  }

  pub(crate) fn apply_visible(&self, visible: bool) {
    let nsview = self.nsview();

    at_once(|| nsview.setHidden(!visible));
  }

  /// Destroys CEF's own view for this browser, completing a close that
  /// `do_close` took over.
  ///
  /// The superview holds the only strong reference to that view, so dropping it
  /// deallocates the view — and its `dealloc` is what reports `WindowDestroyed`
  /// back to CEF.
  pub(crate) fn destroy_host_window(self) {
    self.nsview().removeFromSuperview();
  }

  pub(crate) fn fill(&self, scale: f64, size: PhysicalSize<u32>) {
    let size = size.to_logical::<f64>(scale);
    let frame = NSRect::new(NSPoint::new(0., 0.), NSSize::new(size.width, size.height));
    at_once(|| self.nsview().setFrame(frame));
  }
}

fn at_once(change: impl FnOnce()) {
  let transaction = objc2::runtime::AnyClass::get(c"CATransaction");
  if let Some(one) = transaction {
    unsafe {
      let () = objc2::msg_send![one, begin];
      let () = objc2::msg_send![one, setDisableActions: objc2::runtime::Bool::YES];
    }
  }
  change();
  if let Some(one) = transaction {
    unsafe {
      let () = objc2::msg_send![one, commit];
      let () = objc2::msg_send![one, flush];
    }
  }
}
