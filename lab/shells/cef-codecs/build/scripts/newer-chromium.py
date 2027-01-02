"""newer-chromium.py <chromium/src>: CEF's own patches, where Chromium is newer than the one that
CEF was made for. Runs before CEF applies them. Delete what is here with the next CEF.

Chromium 156.0.8078.159 took a change of milestone 160 over, which one patch of CEF does not fit.
This is that part of it as CEF has it for 160 (its branch 8195)."""
import pathlib
import sys

PATCH = "cef/patch/patches/chrome_browser_dialogs_widget.patch"
OLD = """\
@@ -190,9 +190,20 @@ void NativeWebContentsModalDialogManagerViews::HostChanged(
   if (host_) {
     host_->AddObserver(this);
 
-    for (views::Widget* widget : observed_widgets_) {
-      views::Widget::ReparentNativeView(widget->GetNativeView(),
-                                        host_->GetHostView());
+    // |host_view| will be nullptr with CEF windowless rendering.
+    if (auto host_view = host_->GetHostView()) {
+      for (views::Widget* widget : observed_widgets_) {
+#if defined(USE_AURA)
+        auto widget_view = widget->GetNativeView();
+        // Don't reparent between different root windows. Doing so causes
+        // issues with layout of dialogs containing Chrome browsers.
+        if (host_view->GetRootWindow() == widget_view->GetRootWindow()) {
+          views::Widget::ReparentNativeView(widget_view, host_view);
+        }
+#else
+        views::Widget::ReparentNativeView(widget->GetNativeView(), host_view);
+#endif
+      }
     }
 
     OnPositionRequiresUpdate();
"""
NEW = """\
@@ -193,9 +193,19 @@ void NativeWebContentsModalDialogManagerViews::HostChanged(
 
   base::WeakPtr<NativeWebContentsModalDialogManagerViews> weak_this =
       weak_factory_.GetWeakPtr();
-  views::Widget::ReparentNativeView(
-      widget_observation_.GetSource()->GetNativeView(),
-      new_host->GetHostView());
+  // |host_view| will be nullptr with CEF windowless rendering.
+  if (auto host_view = new_host->GetHostView()) {
+    auto widget_view = widget_observation_.GetSource()->GetNativeView();
+#if defined(USE_AURA)
+    // Don't reparent between different root windows. Doing so causes
+    // issues with layout of dialogs containing Chrome browsers.
+    if (host_view->GetRootWindow() == widget_view->GetRootWindow()) {
+      views::Widget::ReparentNativeView(widget_view, host_view);
+    }
+#else
+    views::Widget::ReparentNativeView(widget_view, host_view);
+#endif
+  }
   if (!weak_this || !host_observation_.IsObserving()) {
     return;
   }
"""

file = pathlib.Path(sys.argv[1]) / PATCH
text = file.read_bytes().decode().replace("\r\n", "\n")
if text.count(OLD) != 1:
    sys.exit(f"{PATCH} is not as expected.")
file.write_text(text.replace(OLD, NEW), newline="\n")
