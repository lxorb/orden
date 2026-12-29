#!/usr/bin/env python3
"""patch.py <chromium/src>: what the lab changes in CEF. Run it after CEF's
tools/gclient_hook.py has applied CEF's own patches, before gn and ninja.

embed   A browser may show other browsers in <embed> elements (cef_surface_embed.h).
scale   A transform on the element or a parent scales the page and does not resize it.
webium  CEF can open Chromium's own HTML browser window (feature Webium).
"""
import pathlib
import shutil
import sys

HERE = pathlib.Path(__file__).resolve().parent
SRC = pathlib.Path(sys.argv[1])

FEATURES = "chrome/browser/ui/browser_window/internal/browser_window_features.cc"
BROWSER = "cef/libcef/browser/chrome/chrome_content_browser_client_cef"
PLUGIN = "components/surface_embed/renderer/surface_embed_web_plugin.cc"
CONTAINER = "third_party/blink/public/web/web_plugin_container.h"
CONTAINER_IMPL = "third_party/blink/renderer/core/exported/web_plugin_container_impl.h"
RENDERER = "cef/libcef/renderer/chrome/chrome_content_renderer_client_cef"
NEEDS = "  auto* browser_view = BrowserView::GetBrowserViewForBrowser(interface);\n  CHECK(browser_view);\n\n"

FILES = {
    "cef_surface_embed.h": "cef/include/cef_surface_embed.h",
    "surface_embed.h": "cef/libcef/browser/surface_embed.h",
    "surface_embed.cc": "cef/libcef/browser/surface_embed.cc",
}

EDITS = [
    (
        CONTAINER,
        "  virtual gfx::Point LocalToRootFramePoint(const gfx::Point&) = 0;\n",
        "  virtual gfx::Point LocalToRootFramePoint(const gfx::Point&) = 0;\n"
        "\n"
        "  // The plugin's size before any transform.\n"
        "  virtual gfx::Size LocalSize() = 0;\n",
    ),
    (
        CONTAINER_IMPL,
        "  gfx::Point LocalToRootFramePoint(const gfx::Point&) override;\n",
        "  gfx::Point LocalToRootFramePoint(const gfx::Point&) override;\n"
        "  gfx::Size LocalSize() override { return Size(); }\n",
    ),
    (
        PLUGIN,
        "  pending_visual_properties.local_frame_size =\n"
        "      gfx::Size(last_window_rect_.width(), last_window_rect_.height());\n",
        "  pending_visual_properties.local_frame_size = container_->LocalSize();\n",
    ),
    (
        FEATURES,
        NEEDS + "  auto* browser = browser_view->browser();\n",
        NEEDS.replace("CHECK(browser_view);", "if (!browser_view) {\n    return;\n  }")
        + "  auto* browser = browser_view->browser();\n",
    ),
    (
        FEATURES,
        NEEDS + "  if (auto cef_delegate = browser_view->browser()->cef_delegate()) {\n",
        "  if (auto* cef_delegate = interface->cef_delegate()) {\n",
    ),
    (
        "cef/cef_paths2.gypi",
        "      'include/cef_id_mappers.h',\n",
        "      'include/cef_id_mappers.h',\n      'include/cef_surface_embed.h',\n",
    ),
    (
        "cef/BUILD.gn",
        '    "libcef/browser/certificate_query.cc",\n',
        '    "libcef/browser/surface_embed.cc",\n'
        '    "libcef/browser/surface_embed.h",\n'
        '    "libcef/browser/certificate_query.cc",\n',
    ),
    (
        "cef/BUILD.gn",
        '    "//components/update_client",\n',
        '    "//components/surface_embed/browser",\n'
        '    "//components/surface_embed/renderer",\n'
        '    "//components/update_client",\n',
    ),
    (
        BROWSER + ".h",
        "  std::unique_ptr<content::WebContentsViewDelegate> GetWebContentsViewDelegate(\n"
        "      content::WebContents* web_contents) override;\n",
        "  void RegisterAssociatedInterfaceBindersForRenderFrameHost(\n"
        "      content::RenderFrameHost& render_frame_host,\n"
        "      blink::AssociatedInterfaceRegistry& associated_registry) override;\n"
        "  std::unique_ptr<content::WebContentsViewDelegate> GetWebContentsViewDelegate(\n"
        "      content::WebContents* web_contents) override;\n",
    ),
    (
        BROWSER + ".cc",
        "std::unique_ptr<content::WebContentsViewDelegate>\n"
        "ChromeContentBrowserClientCef::GetWebContentsViewDelegate(\n",
        "void ChromeContentBrowserClientCef::\n"
        "    RegisterAssociatedInterfaceBindersForRenderFrameHost(\n"
        "        content::RenderFrameHost& render_frame_host,\n"
        "        blink::AssociatedInterfaceRegistry& associated_registry) {\n"
        "  ChromeContentBrowserClient::\n"
        "      RegisterAssociatedInterfaceBindersForRenderFrameHost(\n"
        "          render_frame_host, associated_registry);\n"
        "  surface_embed::RegisterForCef(render_frame_host, associated_registry);\n"
        "}\n"
        "\n"
        "std::unique_ptr<content::WebContentsViewDelegate>\n"
        "ChromeContentBrowserClientCef::GetWebContentsViewDelegate(\n",
    ),
    (
        BROWSER + ".cc",
        '#include "cef/libcef/browser/prefs/',
        '#include "cef/libcef/browser/surface_embed.h"\n#include "cef/libcef/browser/prefs/',
    ),
    (
        RENDERER + ".h",
        "  void DevToolsAgentAttached() override;\n",
        "  bool OverrideCreatePlugin(content::RenderFrame* render_frame,\n"
        "                            const blink::WebPluginParams& params,\n"
        "                            blink::WebPlugin** plugin) override;\n"
        "  void DevToolsAgentAttached() override;\n",
    ),
    (
        RENDERER + ".cc",
        "void ChromeContentRendererClientCef::DevToolsAgentAttached() {\n",
        "bool ChromeContentRendererClientCef::OverrideCreatePlugin(\n"
        "    content::RenderFrame* render_frame,\n"
        "    const blink::WebPluginParams& params,\n"
        "    blink::WebPlugin** plugin) {\n"
        "  return surface_embed::MaybeCreatePlugin(render_frame, params, plugin) ||\n"
        "         ChromeContentRendererClient::OverrideCreatePlugin(render_frame,\n"
        "                                                           params, plugin);\n"
        "}\n"
        "\n"
        "void ChromeContentRendererClientCef::DevToolsAgentAttached() {\n",
    ),
    (
        RENDERER + ".cc",
        '#include "content/public/renderer/render_frame.h"\n',
        '#include "components/surface_embed/renderer/create_plugin.h"\n'
        '#include "content/public/renderer/render_frame.h"\n',
    ),
]

for name, to in FILES.items():
    shutil.copyfile(HERE / name, SRC / to)
for name, old, new in EDITS:
    file = SRC / name
    text = file.read_text()
    if new in text:
        continue
    if text.count(old) < 1 or (text.count(old) > 1 and not old.startswith("#include")):
        sys.exit(f"{name}: found {text.count(old)} times:\n{old}")
    file.write_text(text.replace(old, new, 1))
print("patched", len(EDITS), "places in", len({e[0] for e in EDITS}), "files,", len(FILES), "new files")
