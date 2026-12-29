#!/usr/bin/env python3
"""patch.py <chromium/src>: lets CEF open Chromium's own HTML browser window (feature Webium).

CEF's patch of Chromium asks two times for a BrowserView, which such a window does not have.
Run it after CEF's tools/gclient_hook.py has applied CEF's patches, before the build.
"""
import pathlib
import sys

FILE = "chrome/browser/ui/browser_window/internal/browser_window_features.cc"
EDITS = [
    (
        "  auto* browser_view = BrowserView::GetBrowserViewForBrowser(interface);\n"
        "  CHECK(browser_view);\n"
        "\n"
        "  auto* browser = browser_view->browser();\n",
        "  auto* browser_view = BrowserView::GetBrowserViewForBrowser(interface);\n"
        "  if (!browser_view) {\n"
        "    return;\n"
        "  }\n"
        "\n"
        "  auto* browser = browser_view->browser();\n",
    ),
    (
        "  auto* browser_view = BrowserView::GetBrowserViewForBrowser(interface);\n"
        "  CHECK(browser_view);\n"
        "\n"
        "  if (auto cef_delegate = browser_view->browser()->cef_delegate()) {\n",
        "  if (auto* cef_delegate = interface->cef_delegate()) {\n",
    ),
]

file = pathlib.Path(sys.argv[1]) / FILE
text = file.read_text()
for old, new in EDITS:
    if new in text and old not in text:
        continue
    if text.count(old) != 1:
        sys.exit(f"{FILE}: not the expected text, look at CEF's patch chrome_browser_browser.patch")
    text = text.replace(old, new)
file.write_text(text)
print("patched", FILE)
