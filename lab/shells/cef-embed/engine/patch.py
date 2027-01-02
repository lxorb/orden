#!/usr/bin/env python3
"""patch.py <chromium/src>: what the lab changes in CEF. Run it after CEF's
tools/gclient_hook.py has applied CEF's own patches, before gn and ninja.

embed   A browser may show other browsers in <embed> elements (cef_surface_embed.h).
pinch   A pinch enlarges the page and not the interface (pinch.patch: Chromium's own
        aa70c8bd8e2d, 4c966c02a239 and 5a1a000c5cbf of October 2026 without their tests).
scale   A transform on the element or a parent scales the page and does not resize it.
view    The hidden window of an embedded page does not hold the page as well.
focus   An element that loses the focus to nothing takes the keys back from its page (Chromium's TODO 508638062).
dialog  A dialog of an embedded page (print, screen, passkey) stands in the window where the
        page is seen and not in its hidden one. Not on macOS as long as the page around it
        is in Alloy style, which has no place for such dialogs.
token   An element takes a page's own count only for the surface it gave the page itself
        (Chromium's own bbe81bab27 of November 2026: drop this edit once the source
        has it). A page that comes from another element still speaks of its old
        surface; the count taken from there made the interface wait for a picture that never
        comes, at every change, and then no press reached the page.
fills   A page that asks for the whole screen fills its element, and the page around it says
        how large that is. Its hidden window stays as it is: on macOS it became a full
        screen of its own, and the window the page is seen in was gone. No page in an
        element brings its hidden window to the front either, which Chromium does before
        each full screen.
agent   A press sent through DevTools leaves the keyboard where the person has it. An agent
        works in a page nobody sees while the person types in another one, and Chromium gave
        the keyboard to whichever page was pressed last.
gone    The process of the page around an embedded page may end: the browser goes on
        (Chromium's own cure, in 160: drop both edits there).
"""
import pathlib
import shutil
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
SRC = pathlib.Path(sys.argv[1])

BROWSER = "cef/libcef/browser/chrome/chrome_content_browser_client_cef"
PLUGIN = "components/surface_embed/renderer/surface_embed_web_plugin.cc"
CONTAINER = "third_party/blink/public/web/web_plugin_container.h"
CONTAINER_IMPL = "third_party/blink/renderer/core/exported/web_plugin_container_impl.h"
CONNECTOR = "content/public/browser/surface_embed_connector.h"
CONNECTOR_IMPL = "content/browser/surface_embed/surface_embed_connector_impl"
HOST = "components/surface_embed/browser/surface_embed_host.cc"
RENDERER = "cef/libcef/renderer/chrome/chrome_content_renderer_client_cef"
VIEW = "chrome/browser/ui/views/frame/contents_web_view.cc"
FILLS = "chrome/browser/ui/exclusive_access/fullscreen_controller.cc"
CONTENTS = "content/browser/web_contents/web_contents_impl.cc"
WIDGET = "content/browser/renderer_host/render_widget_host_impl.cc"
GRAPH = "components/performance_manager/performance_manager_tab_helper.cc"
DIALOGS = "components/constrained_window/constrained_window_views.cc"

FILES = {
    "cef_surface_embed.h": "cef/include/cef_surface_embed.h",
    "surface_embed.h": "cef/libcef/browser/surface_embed.h",
    "surface_embed.cc": "cef/libcef/browser/surface_embed.cc",
}

EDITS = [
    (
        FILLS,
        "    if (web_contents->IsBeingVisiblyCaptured()) {\n",
        "    if (web_contents->IsBeingVisiblyCaptured() ||\n"
        "        web_contents->GetSurfaceEmbedConnector()) {\n",
    ),
    (
        CONTENTS,
        "  if (delegate_) {\n    delegate_->ActivateContents(this);\n",
        "  if (delegate_ && !GetSurfaceEmbedConnector()) {\n    delegate_->ActivateContents(this);\n",
    ),
    (
        WIDGET,
        "  if (!delegate_) {\n    return;\n  }\n\n"
        "  if (event.GetType() == WebInputEvent::Type::kMouseDown ||\n",
        "  if (!delegate_ || (event.GetModifiers() & WebInputEvent::kFromDebugger)) {\n    return;\n  }\n\n"
        "  if (event.GetType() == WebInputEvent::Type::kMouseDown ||\n",
    ),
    (
        PLUGIN,
        "  if (!parent_local_surface_id_allocator_->UpdateFromChild(local_surface_id)) {\n",
        "  if (parent_local_surface_id_allocator_->GetEmbedToken() !=\n"
        "          local_surface_id.embed_token() ||\n"
        "      !parent_local_surface_id_allocator_->UpdateFromChild(local_surface_id)) {\n",
    ),
    (
        DIALOGS,
        "  return guest_view::GuestViewBase::GetTopLevelWebContents(\n"
        "      initiator_web_contents->GetResponsibleWebContents());\n",
        "  content::WebContents* top =\n"
        "      guest_view::GuestViewBase::GetTopLevelWebContents(\n"
        "          initiator_web_contents->GetResponsibleWebContents());\n"
        "  // An embedded page is seen in the window of the page around it.\n"
        "  while (auto* connector = top->GetSurfaceEmbedConnector()) {\n"
        "    content::WebContents* parent = connector->GetParent();\n"
        "    auto* manager =\n"
        "        parent ? web_modal::WebContentsModalDialogManager::FromWebContents(\n"
        "                     parent)\n"
        "               : nullptr;\n"
        "    if (!manager || !manager->delegate() ||\n"
        "        !manager->delegate()->GetWebContentsModalDialogHost(parent)) {\n"
        "      break;\n"
        "    }\n"
        "    top = parent;\n"
        "  }\n"
        "  return top;\n",
    ),
    (
        DIALOGS,
        '#include "content/public/browser/web_contents.h"\n',
        '#include "content/public/browser/surface_embed_connector.h"\n'
        '#include "content/public/browser/web_contents.h"\n',
    ),
    (
        CONNECTOR,
        "  virtual ~SurfaceEmbedConnector() = default;\n",
        "  virtual ~SurfaceEmbedConnector() = default;\n"
        "\n"
        "  // Gets the page that shows the child.\n"
        "  virtual WebContents* GetParent() = 0;\n",
    ),
    (
        CONNECTOR_IMPL + ".h",
        "  ui::AXTreeID GetParentAXTreeID() const override;\n",
        "  ui::AXTreeID GetParentAXTreeID() const override;\n"
        "  WebContents* GetParent() override;\n",
    ),
    (
        CONNECTOR_IMPL + ".cc",
        "bool SurfaceEmbedConnectorImpl::IsVisible() {\n",
        "WebContents* SurfaceEmbedConnectorImpl::GetParent() {\n"
        "  return parent_web_contents();\n"
        "}\n"
        "\n"
        "bool SurfaceEmbedConnectorImpl::IsVisible() {\n",
    ),
    (
        GRAPH,
        "  CHECK(render_frame_host->IsRenderFrameLive());\n"
        "\n"
        "  frame_node->SetIsRendered(visibility !=\n",
        "  CHECK(render_frame_host->IsRenderFrameLive());\n"
        "\n"
        "  // An attached Surface Embed child can outlive its embedder's FrameNode.\n"
        "  // Its main frame then has no graph parent, so viewport intersection is not\n"
        "  // tracked even though visibility notifications can still arrive.\n"
        "  if (web_contents()->GetSurfaceEmbedConnector() &&\n"
        "      !frame_node->parent_or_outer_document_or_embedder()) {\n"
        "    return;\n"
        "  }\n"
        "\n"
        "  frame_node->SetIsRendered(visibility !=\n",
    ),
    (
        GRAPH,
        "  CHECK(page->embedder_frame_node());\n  page->ClearEmbedderFrameNode();\n",
        "  // The embedder frame node may already have left the graph (e.g. the\n"
        "  // embedder's renderer process died), in which case the embedding\n"
        "  // relationship was already severed.\n"
        "  if (page->embedder_frame_node()) {\n"
        "    page->ClearEmbedderFrameNode();\n"
        "  }\n",
    ),
    (
        VIEW,
        "void ContentsWebView::SetWebContents(content::WebContents* web_contents) {\n",
        "void ContentsWebView::SetWebContents(content::WebContents* web_contents) {\n"
        "  // A page that others may embed is shown by them and never by this view.\n"
        "  if (web_contents &&\n"
        "      surface_embed::SurfaceEmbedHandle::FromWebContents(web_contents)) {\n"
        "    web_contents = nullptr;\n"
        "  }\n",
    ),
    (
        VIEW,
        '#include "chrome/browser/ui/views/frame/contents_web_view.h"\n',
        '#include "chrome/browser/ui/views/frame/contents_web_view.h"\n'
        "\n"
        '#include "components/surface_embed/browser/surface_embed_handle.h"\n',
    ),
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
        CONNECTOR,
        "  // Gets the FrameSinkId of the child's view.\n",
        "  // Gives the keyboard focus back to the parent if the child has it.\n"
        "  virtual void FocusParent() = 0;\n"
        "\n"
        "  // Gets the FrameSinkId of the child's view.\n",
    ),
    (
        CONNECTOR_IMPL + ".h",
        "  SurfaceEmbedConnector::Delegate* GetDelegate() override;\n",
        "  SurfaceEmbedConnector::Delegate* GetDelegate() override;\n"
        "  void FocusParent() override;\n",
    ),
    (
        CONNECTOR_IMPL + ".cc",
        "void SurfaceEmbedConnectorImpl::SetFocusedFrameTree(\n",
        "void SurfaceEmbedConnectorImpl::FocusParent() {\n"
        "  if (parent_web_contents_ &&\n"
        "      ContainsOrIsFocusedWebContents(child_web_contents())) {\n"
        "    parent_web_contents()->SetAsFocusedWebContentsIfNecessary();\n"
        "  }\n"
        "}\n"
        "\n"
        "void SurfaceEmbedConnectorImpl::SetFocusedFrameTree(\n",
    ),
    (
        HOST,
        "    // TODO(crbug.com/508638062): the <embed> element in the parent frame lost\n"
        "    // focus. Should we remove the page focus from the embedded page?\n"
        "    return;\n",
        "    if (focus_type != blink::mojom::FocusType::kPage && GetConnector()) {\n"
        "      GetConnector()->FocusParent();\n"
        "    }\n"
        "    return;\n",
    ),
    (
        HOST,
        "  if (focus_type == blink::mojom::FocusType::kForward) {\n",
        "  // The element has the focus already, so the child must not ask for it.\n"
        "  base::AutoReset<bool> asked(&pending_request_focus_on_embed_element_, true);\n"
        "  if (focus_type == blink::mojom::FocusType::kForward) {\n",
    ),
    (
        HOST,
        '#include "components/surface_embed/browser/surface_embed_host.h"\n',
        '#include "components/surface_embed/browser/surface_embed_host.h"\n'
        "\n"
        '#include "base/auto_reset.h"\n',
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
        BROWSER + ".h",
        "  void CleanupOnUIThread() override;\n",
        "  void CleanupOnUIThread() override;\n"
        "  bool IsFullscreenAllowedForUnfocusedWebContents(\n"
        "      content::WebContents* unfocused_web_contents) override;\n",
    ),
    (
        BROWSER + ".cc",
        "void ChromeContentBrowserClientCef::CleanupOnUIThread() {\n",
        "// Another page of the same window may have the focus. Without this a page that\n"
        "// asks a moment after a click ends the program.\n"
        "bool ChromeContentBrowserClientCef::IsFullscreenAllowedForUnfocusedWebContents(\n"
        "    content::WebContents* unfocused_web_contents) {\n"
        "  return surface_embed::SurfaceEmbedHandle::FromWebContents(\n"
        "             unfocused_web_contents) ||\n"
        "         ChromeContentBrowserClient::IsFullscreenAllowedForUnfocusedWebContents(\n"
        "             unfocused_web_contents);\n"
        "}\n"
        "\n"
        "void ChromeContentBrowserClientCef::CleanupOnUIThread() {\n",
    ),
    (
        BROWSER + ".cc",
        '#include "cef/libcef/browser/surface_embed.h"\n',
        '#include "cef/libcef/browser/surface_embed.h"\n'
        '#include "components/surface_embed/browser/surface_embed_handle.h"\n',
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

apply = ["git", "-C", str(SRC), "apply"]
if subprocess.run([*apply, "--check", "--reverse", HERE / "pinch.patch"], stderr=subprocess.DEVNULL).returncode:
    subprocess.run([*apply, HERE / "pinch.patch"], check=True)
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
