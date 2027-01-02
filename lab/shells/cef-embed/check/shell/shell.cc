// The smallest program that shows one page of CEF inside another: "/ui" of --check=<address> in
// a window, "/page" in a window that is never shown. "/ui" asks for the page with prompt("id").
#include <cstdlib>
#include <filesystem>
#include <string>

#include "include/base/cef_callback.h"
#include "include/cef_app.h"
#include "include/cef_client.h"
#include "include/cef_command_line.h"
#include "include/cef_surface_embed.h"
#include "include/views/cef_browser_view.h"
#include "include/views/cef_fill_layout.h"
#include "include/views/cef_window.h"
#include "include/wrapper/cef_closure_task.h"

#if defined(OS_WIN)
#include <windows.h>
#elif defined(OS_MAC)
#include "include/wrapper/cef_library_loader.h"
#include "shell_mac.h"
#endif

namespace {

std::string address;
CefRefPtr<CefBrowser> ui, page;
CefRefPtr<CefWindow> hidden;

class Window : public CefWindowDelegate {
 public:
  Window(CefRefPtr<CefBrowserView> view, bool seen) : view_(view), seen_(seen) {}

  void OnWindowCreated(CefRefPtr<CefWindow> window) override {
    window->SetToFillLayout();
    window->AddChildView(view_);
    view_ = nullptr;
    if (seen_) {
      window->Show();
      return;
    }
    // The full screen of a page would show its window.
#if defined(OS_WIN)
    SetParent(window->GetWindowHandle(), HWND_MESSAGE);
#elif defined(OS_MAC)
    StayHidden(window->GetWindowHandle());
#endif
  }
  CefRect GetInitialBounds(CefRefPtr<CefWindow>) override { return {0, 0, 900, 700}; }
  cef_show_state_t GetInitialShowState(CefRefPtr<CefWindow>) override {
    return seen_ ? CEF_SHOW_STATE_NORMAL : CEF_SHOW_STATE_HIDDEN;
  }

 private:
  CefRefPtr<CefBrowserView> view_;
  const bool seen_;
  IMPLEMENT_REFCOUNTING(Window);
};

void Open(bool seen);

class View : public CefBrowserViewDelegate {
 public:
  explicit View(bool seen) : seen_(seen) {}

  void OnBrowserCreated(CefRefPtr<CefBrowserView>, CefRefPtr<CefBrowser> browser) override {
    (seen_ ? ui : page) = browser;
    if (!seen_) {
      CefPostTask(TID_UI, base::BindOnce(&Open, true));
    }
  }
  cef_runtime_style_t GetBrowserRuntimeStyle() override { return CEF_RUNTIME_STYLE_CHROME; }

 private:
  const bool seen_;
  IMPLEMENT_REFCOUNTING(View);
};

class Client : public CefClient, public CefJSDialogHandler, public CefLifeSpanHandler {
 public:
  CefRefPtr<CefJSDialogHandler> GetJSDialogHandler() override { return this; }
  CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }

  bool OnJSDialog(CefRefPtr<CefBrowser> browser,
                  const CefString&,
                  JSDialogType,
                  const CefString& asked,
                  const CefString&,
                  CefRefPtr<CefJSDialogCallback> callback,
                  bool&) override {
    char id[33] = "";
    if (ui && browser->IsSame(ui) && page) {
      if (asked == "id") {
        cef_surface_embed_allow(ui->GetIdentifier(), address.c_str());
        cef_surface_embed_id(page->GetIdentifier(), id);
      } else if (asked == "close") {
        page->GetHost()->CloseBrowser(true);
      }
    }
    callback->Continue(true, id);
    return true;
  }

  void OnBeforeClose(CefRefPtr<CefBrowser> browser) override {
    if (page && browser->IsSame(page)) {
      page = nullptr;
      hidden->Close();
      hidden = nullptr;
    } else if (ui && browser->IsSame(ui)) {
      ui = nullptr;
      CefQuitMessageLoop();
    }
  }

 private:
  IMPLEMENT_REFCOUNTING(Client);
};

void Open(bool seen) {
  auto view = CefBrowserView::CreateBrowserView(new Client, address + (seen ? "/ui" : "/page"), {}, nullptr,
                                                CefRequestContext::GetGlobalContext(), new View(seen));
  auto window = CefWindow::CreateTopLevelWindow(new Window(view, seen));
  if (!seen) {
    hidden = window;
  }
}

class App : public CefApp, public CefBrowserProcessHandler {
 public:
  CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override { return this; }
  void OnBeforeCommandLineProcessing(const CefString&, CefRefPtr<CefCommandLine> line) override {
#if defined(OS_MAC)
    line->AppendSwitch("use-mock-keychain");
#endif
  }
  void OnContextInitialized() override {
    address = CefCommandLine::GetGlobalCommandLine()->GetSwitchValue("check");
    Open(false);
  }

 private:
  IMPLEMENT_REFCOUNTING(App);
};

NO_STACK_PROTECTOR int Run(const CefMainArgs& args) {
  CefRefPtr<CefApp> app = new App;
  const int code = CefExecuteProcess(args, app, nullptr);
  if (code >= 0) {
    return code;
  }
#if defined(OS_MAC)
  StartMac();
#endif
  CefSettings settings;
  settings.no_sandbox = true;
  const char* data = getenv("CHECK_DATA");
  CefString(&settings.root_cache_path) = data ? data : (std::filesystem::temp_directory_path() / "check-shell").string();
  if (!CefInitialize(args, settings, app, nullptr)) {
    return CefGetExitCode();
  }
  CefRunMessageLoop();
  CefShutdown();
  return 0;
}

}  // namespace

#if defined(OS_WIN)
int APIENTRY wWinMain(HINSTANCE instance, HINSTANCE, LPWSTR, int) {
  return Run(CefMainArgs(instance));
}
#else
NO_STACK_PROTECTOR int main(int argc, char* argv[]) {
#if defined(OS_MAC)
  // The helpers in Contents/Frameworks are this same program.
  CefScopedLibraryLoader engine;
  const bool helper = std::string(argv[0]).find(" Helper") != std::string::npos;
  if (!(helper ? engine.LoadInHelper() : engine.LoadInMain())) {
    return 1;
  }
#endif
  return Run(CefMainArgs(argc, argv));
}
#endif
