#include "cef/libcef/browser/surface_embed.h"

#include <cstring>
#include <string>

#include "base/functional/bind.h"
#include "base/supports_user_data.h"
#include "cef/include/cef_surface_embed.h"
#include "cef/libcef/browser/browser_host_base.h"
#include "cef/libcef/browser/chrome/views/chrome_browser_view.h"
#include "cef/libcef/browser/thread_util.h"
#include "cef/libcef/browser/views/browser_view_impl.h"
#include "chrome/browser/ui/views/frame/contents_web_view.h"
#include "chrome/browser/ui/views/frame/multi_contents_view.h"
#include "chrome/browser/ui/webui_browser/webui_browser_ui.h"
#include "components/surface_embed/browser/surface_embed_handle.h"
#include "components/surface_embed/browser/surface_embed_host.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_ui.h"
#include "content/public/browser/web_ui_controller.h"
#include "third_party/blink/public/common/associated_interfaces/associated_interface_registry.h"
#include "url/gurl.h"
#include "url/origin.h"

namespace {

const char kAllowed[] = "cef-surface-embed-allowed";

struct Allowed : base::SupportsUserData::Data {
  explicit Allowed(url::Origin origin) : origin(std::move(origin)) {}
  const url::Origin origin;
};

content::WebContents* ContentsOf(int browser_id) {
  auto browser = CefBrowserHostBase::GetBrowserForBrowserId(browser_id);
  return browser ? browser->GetWebContents() : nullptr;
}

bool MayEmbed(content::RenderFrameHost* frame) {
  auto* web_ui = frame->GetWebUI();
  if (web_ui && web_ui->GetController() &&
      web_ui->GetController()->GetAs<WebUIBrowserUI>()) {
    return true;
  }
  auto* contents = content::WebContents::FromRenderFrameHost(frame);
  if (!contents || !frame->IsInPrimaryMainFrame()) {
    return false;
  }
  auto* allowed = static_cast<Allowed*>(contents->GetUserData(kAllowed));
  return allowed && allowed->origin == frame->GetLastCommittedOrigin();
}

}  // namespace

namespace surface_embed {

void RegisterForCef(content::RenderFrameHost& frame,
                    blink::AssociatedInterfaceRegistry& registry) {
  registry.RemoveInterface(mojom::SurfaceEmbedHost::Name_);
  registry.AddInterface<mojom::SurfaceEmbedHost>(base::BindRepeating(
      [](content::RenderFrameHost* frame,
         mojo::PendingAssociatedReceiver<mojom::SurfaceEmbedHost> receiver) {
        if (MayEmbed(frame)) {
          SurfaceEmbedHost::Create(frame, std::move(receiver));
        }
      },
      &frame));
}

}  // namespace surface_embed

CEF_EXPORT int cef_surface_embed_allow(int browser_id, const char* origin) {
  CEF_REQUIRE_UIT_RETURN(0);
  auto* contents = ContentsOf(browser_id);
  if (!contents) {
    return 0;
  }
  if (origin) {
    contents->SetUserData(kAllowed, std::make_unique<Allowed>(
                                        url::Origin::Create(GURL(origin))));
  } else {
    contents->RemoveUserData(kAllowed);
  }
  return 1;
}

CEF_EXPORT int cef_surface_embed_id(int browser_id, char id[33]) {
  CEF_REQUIRE_UIT_RETURN(0);
  auto* contents = ContentsOf(browser_id);
  if (!contents) {
    return 0;
  }
  surface_embed::SurfaceEmbedHandle::CreateForWebContents(contents);
  // An embedded page answers with the native view of the page around it. The
  // view that held it so far would take that one, so it lets go of the page, and
  // ContentsWebView does not take a page that has a handle.
  auto browser = CefBrowserHostBase::GetBrowserForBrowserId(browser_id);
  auto browser_view = CefBrowserView::GetForBrowser(browser.get());
  if (browser_view && browser->IsChromeStyle()) {
    static_cast<CefBrowserViewImpl*>(browser_view.get())
        ->chrome_browser_view()
        ->multi_contents_view()
        ->GetActiveContentsView()
        ->SetWebContents(nullptr);
  }
  const std::string text =
      surface_embed::SurfaceEmbedHandle::FromWebContents(contents)
          ->id()
          .ToString();
  CHECK_EQ(text.size(), 32u);
  std::memcpy(id, text.c_str(), 33);
  return 1;
}
