#include "lab.h"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <functional>
#include <map>
#include <set>
#include <vector>

#include "files.h"
#include "include/base/cef_callback.h"
#include "include/cef_browser.h"
#include "include/cef_client.h"
#include "include/cef_command_ids.h"
#include "include/cef_parser.h"
#include "include/cef_path_util.h"
#include "include/cef_surface_embed.h"
#include "include/cef_task_manager.h"
#include "include/cef_version_info.h"
#include "include/views/cef_browser_view.h"
#include "include/views/cef_fill_layout.h"
#include "include/views/cef_window.h"
#include "include/wrapper/cef_closure_task.h"
#include "include/wrapper/cef_helpers.h"

#if defined(OS_WIN)
#include <windows.h>
#elif defined(OS_MAC)
#include "mac.h"
#endif

#if defined(LAB_PROBE)
void ProbeFocus(int browser_id);
#endif

namespace {

using Dict = CefRefPtr<CefDictionaryValue>;

const char kTell[] = "tell";
const char kPrivate[] = "private";

struct Ui {
  std::string id;
  CefRefPtr<CefWindow> window;
  CefRefPtr<CefBrowser> browser;
  std::vector<std::string> waiting;
  bool started = false;
  bool closing = false;
};

struct Page {
  std::string id;
  std::string url;
  std::string profile;
  std::string title;
  std::string icon;
  Ui* ui = nullptr;
  CefRefPtr<CefWindow> nest;
  CefRefPtr<CefBrowser> browser;
};

Dict Make() {
  return CefDictionaryValue::Create();
}

std::string Text(CefRefPtr<CefValue> value) {
  return CefWriteJSON(value, JSON_WRITER_DEFAULT);
}

std::string Text(Dict dict) {
  auto value = CefValue::Create();
  value->SetDictionary(dict);
  return Text(value);
}

// All windows and pages. Lives on the UI thread of the browser process.
class Lab {
 public:
  explicit Lab(std::string root) : root_(std::move(root)) {}

  void NewWindow();
  void Hear(Ui* ui, Dict message);
  void Gone(Ui* ui);
  void Quit() {
    for (const auto& ui : uis_) {
      ui->window->Close();
    }
  }

  Page* Find(const std::string& id) {
    auto found = pages_.find(id);
    return found == pages_.end() ? nullptr : &found->second;
  }
  Page* Find(CefRefPtr<CefBrowser> browser) {
    for (auto& [id, page] : pages_) {
      if (page.browser && page.browser->IsSame(browser)) {
        return &page;
      }
    }
    return nullptr;
  }
  Page* Adopt(Page* opener);
  void Born(const std::string& id, CefRefPtr<CefBrowser> browser);
  void Embed(const std::string& id);
  void Died(CefRefPtr<CefBrowser> browser);

  void Tell(Ui* ui, Dict message);
  void Event(Page* page, const char* on, Dict event = nullptr);
  void Arrive(Page* page);
  std::string Ask(std::function<void(bool, CefString)> done) {
    const std::string id = std::to_string(++last_);
    asks_[id] = std::move(done);
    return id;
  }
  bool Claimed(const CefKeyEvent& event, Dict& key);

 private:
  CefRefPtr<CefRequestContext> Context(const std::string& profile);
  void Create(Ui* ui, const std::string& id, const std::string& url, const std::string& profile);
  void Act(Page& page, Dict act);
  void Close(const std::string& id);
  bool Move(const std::string& id, const std::string& window);
  Dict Start(Ui* ui);
  Dict Stats();
  void QuitIfDone();

  const std::string root_;
  std::vector<std::unique_ptr<Ui>> uis_;
  std::map<std::string, Page> pages_;
  std::map<std::string, CefRefPtr<CefRequestContext>> contexts_;
  std::map<std::string, std::function<void(bool, CefString)>> asks_;
  std::vector<Dict> claims_;
  int last_ = 0;
};

Lab* lab = nullptr;

// A window that is never shown and only holds a page's browser. The page is
// seen in the embed element of the interface.
class Nest : public CefWindowDelegate {
 public:
  explicit Nest(CefRefPtr<CefBrowserView> view) : view_(view) {}
  void OnWindowCreated(CefRefPtr<CefWindow> window) override {
    window->SetToFillLayout();
    window->AddChildView(view_);
    view_ = nullptr;
    // The full screen of a page would show it.
#if defined(OS_WIN)
    SetParent(window->GetWindowHandle(), HWND_MESSAGE);  // Windows below this one are never on the screen.
#elif defined(OS_MAC)
    StayHidden(window->GetWindowHandle());
#endif
  }
  CefRect GetInitialBounds(CefRefPtr<CefWindow>) override { return {0, 0, 1200, 800}; }
  cef_show_state_t GetInitialShowState(CefRefPtr<CefWindow>) override { return CEF_SHOW_STATE_HIDDEN; }

 private:
  CefRefPtr<CefBrowserView> view_;
  IMPLEMENT_REFCOUNTING(Nest);
};

class Plain : public CefWindowDelegate {
 public:
  explicit Plain(CefRefPtr<CefBrowserView> view) : view_(view) {}
  void OnWindowCreated(CefRefPtr<CefWindow> window) override {
    window->SetToFillLayout();
    window->AddChildView(view_);
    view_ = nullptr;
    window->Show();
  }
  CefSize GetPreferredSize(CefRefPtr<CefView>) override { return {900, 700}; }

 private:
  CefRefPtr<CefBrowserView> view_;
  IMPLEMENT_REFCOUNTING(Plain);
};

class PageView : public CefBrowserViewDelegate {
 public:
  explicit PageView(std::string id) : id_(std::move(id)) {}

  void OnBrowserCreated(CefRefPtr<CefBrowserView>, CefRefPtr<CefBrowser> browser) override {
    if (!id_.empty()) {
      lab->Born(id_, browser);
    }
  }
  cef_runtime_style_t GetBrowserRuntimeStyle() override { return CEF_RUNTIME_STYLE_CHROME; }

  CefRefPtr<CefBrowserViewDelegate> GetDelegateForPopupBrowserView(CefRefPtr<CefBrowserView>,
                                                                   const CefBrowserSettings&,
                                                                   CefRefPtr<CefClient>,
                                                                   bool) override {
    return new PageView("");
  }
  bool OnPopupBrowserViewCreated(CefRefPtr<CefBrowserView>,
                                 CefRefPtr<CefBrowserView> popup,
                                 bool is_devtools) override {
    if (is_devtools) {
      CefWindow::CreateTopLevelWindow(new Plain(popup));
      return true;
    }
    auto* page = lab->Adopt(lab->Find(id_));
    static_cast<PageView*>(popup->GetDelegate().get())->id_ = page->id;
    page->nest = CefWindow::CreateTopLevelWindow(new Nest(popup));
    if (popup->GetBrowser()) {
      lab->Born(page->id, popup->GetBrowser());
    }
    return true;
  }

 private:
  std::string id_;
  IMPLEMENT_REFCOUNTING(PageView);
};

class PageClient : public CefClient,
                   public CefCommandHandler,
                   public CefContextMenuHandler,
                   public CefDisplayHandler,
                   public CefDownloadHandler,
                   public CefFindHandler,
                   public CefFocusHandler,
                   public CefJSDialogHandler,
                   public CefKeyboardHandler,
                   public CefLifeSpanHandler,
                   public CefLoadHandler,
                   public CefPermissionHandler,
                   public CefRequestHandler {
 public:
  CefRefPtr<CefCommandHandler> GetCommandHandler() override { return this; }
  CefRefPtr<CefContextMenuHandler> GetContextMenuHandler() override { return this; }
  CefRefPtr<CefDisplayHandler> GetDisplayHandler() override { return this; }
  CefRefPtr<CefDownloadHandler> GetDownloadHandler() override { return this; }
  CefRefPtr<CefFindHandler> GetFindHandler() override { return this; }
  CefRefPtr<CefFocusHandler> GetFocusHandler() override { return this; }
  CefRefPtr<CefJSDialogHandler> GetJSDialogHandler() override { return this; }
  CefRefPtr<CefKeyboardHandler> GetKeyboardHandler() override { return this; }
  CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
  CefRefPtr<CefLoadHandler> GetLoadHandler() override { return this; }
  CefRefPtr<CefPermissionHandler> GetPermissionHandler() override { return this; }
  CefRefPtr<CefRequestHandler> GetRequestHandler() override { return this; }

  // The interface has the shortcuts, not Chrome.
  bool OnChromeCommand(CefRefPtr<CefBrowser>, int command, cef_window_open_disposition_t) override {
    static const std::set<int> kept = {IDC_CUT, IDC_COPY, IDC_PASTE, IDC_CONTENT_CONTEXT_CUT,
                                       IDC_CONTENT_CONTEXT_COPY, IDC_CONTENT_CONTEXT_PASTE,
                                       IDC_CONTENT_CONTEXT_SELECTALL};
    return !kept.count(command);
  }

  bool RunContextMenu(CefRefPtr<CefBrowser> browser,
                      CefRefPtr<CefFrame>,
                      CefRefPtr<CefContextMenuParams> params,
                      CefRefPtr<CefMenuModel>,
                      CefRefPtr<CefRunContextMenuCallback> callback) override {
    auto menu = Make();
    menu->SetInt("x", params->GetXCoord());
    menu->SetInt("y", params->GetYCoord());
    Put(menu, "link", params->GetLinkUrl());
    if (params->GetMediaType() == CM_MEDIATYPE_IMAGE) {
      Put(menu, "image", params->GetSourceUrl());
    }
    Put(menu, "selection", params->GetSelectionText());
    menu->SetBool("editable", params->IsEditable());
    auto event = Make();
    event->SetDictionary("menu", menu);
    lab->Event(lab->Find(browser), "menu", event);
    callback->Cancel();
    return true;
  }

  void OnTitleChange(CefRefPtr<CefBrowser> browser, const CefString& title) override {
    if (auto* page = lab->Find(browser)) {
      page->title = title;
      One(page, "title", title);
    }
  }
  void OnFaviconURLChange(CefRefPtr<CefBrowser> browser, const std::vector<CefString>& icons) override {
    auto* page = lab->Find(browser);
    if (page && !icons.empty()) {
      page->icon = icons.front();
      One(page, "icon", icons.front());
    }
  }
  void OnAddressChange(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame> frame, const CefString& url) override {
    if (frame->IsMain()) {
      Url(browser, url);
    }
  }
  void OnFullscreenModeChange(CefRefPtr<CefBrowser> browser, bool full) override {
    auto event = Make();
    event->SetBool("full", full);
    auto* page = lab->Find(browser);
    lab->Event(page, "full", event);
    // The hidden window goes full screen as well and takes the keyboard with it.
    if (page) {
      CefPostTask(TID_UI, base::BindOnce([](CefRefPtr<CefWindow> window) { window->Activate(); }, page->ui->window));
    }
  }

  bool OnBeforeDownload(CefRefPtr<CefBrowser>,
                        CefRefPtr<CefDownloadItem>,
                        const CefString& name,
                        CefRefPtr<CefBeforeDownloadCallback> callback) override {
    CefString folder;
    CefGetPath(PK_DIR_TEMP, folder);
    callback->Continue(folder.ToString() + "/" + name.ToString(), false);
    return true;
  }
  void OnDownloadUpdated(CefRefPtr<CefBrowser> browser,
                         CefRefPtr<CefDownloadItem> item,
                         CefRefPtr<CefDownloadItemCallback>) override {
    auto download = Make();
    download->SetString("key", "download-" + std::to_string(item->GetId()));
    download->SetString("name", item->GetSuggestedFileName());
    download->SetDouble("received", static_cast<double>(item->GetReceivedBytes()));
    download->SetDouble("total", static_cast<double>(item->GetTotalBytes()));
    download->SetString("state", item->IsComplete()                           ? "done"
                                 : item->IsCanceled() || item->IsInterrupted() ? "failed"
                                                                              : "going");
    auto event = Make();
    event->SetDictionary("download", download);
    lab->Event(lab->Find(browser), "download", event);
  }

  void OnFindResult(CefRefPtr<CefBrowser> browser, int, int count, const CefRect&, int at, bool last) override {
    auto event = Make();
    event->SetInt("at", at);
    event->SetInt("of", count);
    if (last) {
      lab->Event(lab->Find(browser), "found", event);
    }
  }

  void OnGotFocus(CefRefPtr<CefBrowser> browser) override { lab->Event(lab->Find(browser), "focus"); }

  bool OnJSDialog(CefRefPtr<CefBrowser> browser,
                  const CefString&,
                  JSDialogType type,
                  const CefString& text,
                  const CefString& value,
                  CefRefPtr<CefJSDialogCallback> callback,
                  bool&) override {
    auto what = Make();
    what->SetString("kind", type == JSDIALOGTYPE_ALERT     ? "alert"
                            : type == JSDIALOGTYPE_CONFIRM ? "confirm"
                                                           : "prompt");
    what->SetString("text", text);
    what->SetString("value", value);
    Ask(browser, what, [callback](bool yes, CefString said) { callback->Continue(yes, said); });
    return true;
  }
  bool GetAuthCredentials(CefRefPtr<CefBrowser> browser,
                          const CefString&,
                          bool,
                          const CefString& host,
                          int,
                          const CefString&,
                          const CefString&,
                          CefRefPtr<CefAuthCallback> callback) override {
    CefPostTask(TID_UI, base::BindOnce(&PageClient::LogIn, browser, host.ToString(), callback));
    return true;
  }
  static void LogIn(CefRefPtr<CefBrowser> browser, const std::string& host, CefRefPtr<CefAuthCallback> callback) {
    const auto ask = [browser, host](const char* wants, std::function<void(bool, CefString)> done) {
      auto what = Make();
      what->SetString("kind", "prompt");
      what->SetString("text", host + " wants a " + wants);
      what->SetString("value", "");
      Ask(browser, what, std::move(done));
    };
    ask("name", [ask, callback](bool yes, CefString name) {
      if (!yes) {
        callback->Cancel();
        return;
      }
      ask("password", [callback, name](bool yes, CefString password) {
        yes ? callback->Continue(name, password) : callback->Cancel();
      });
    });
  }
  bool OnBeforeUnloadDialog(CefRefPtr<CefBrowser> browser,
                            const CefString&,
                            bool,
                            CefRefPtr<CefJSDialogCallback> callback) override {
    auto what = Make();
    what->SetString("kind", "leave");
    what->SetString("text", "");
    Ask(browser, what, [callback](bool yes, CefString) { callback->Continue(yes, ""); });
    return true;
  }

  bool OnPreKeyEvent(CefRefPtr<CefBrowser> browser, const CefKeyEvent& event, CefEventHandle, bool*) override {
    Dict key;
    if (event.type != KEYEVENT_RAWKEYDOWN || !lab->Claimed(event, key)) {
      return false;
    }
    auto said = Make();
    said->SetDictionary("key", key);
    lab->Event(lab->Find(browser), "key", said);
    return true;
  }

  void OnBeforeClose(CefRefPtr<CefBrowser> browser) override { lab->Died(browser); }

  void OnLoadingStateChange(CefRefPtr<CefBrowser> browser, bool loading, bool, bool) override {
    auto event = Make();
    event->SetBool("loading", loading);
    lab->Event(lab->Find(browser), "loading", event);
    Url(browser, browser->GetMainFrame()->GetURL());
  }
  void OnLoadError(CefRefPtr<CefBrowser> browser,
                   CefRefPtr<CefFrame> frame,
                   ErrorCode code,
                   const CefString& text,
                   const CefString&) override {
    if (frame->IsMain() && code != ERR_ABORTED) {
      One(lab->Find(browser), "failed", text, "reason");
    }
  }

  bool OnRequestMediaAccessPermission(CefRefPtr<CefBrowser> browser,
                                      CefRefPtr<CefFrame>,
                                      const CefString& origin,
                                      uint32_t wants,
                                      CefRefPtr<CefMediaAccessCallback> callback) override {
    Permission(browser, origin, "media", [callback, wants](bool yes, CefString) {
      yes ? callback->Continue(wants) : callback->Cancel();
    });
    return true;
  }
  bool OnShowPermissionPrompt(CefRefPtr<CefBrowser> browser,
                              uint64_t,
                              const CefString& origin,
                              uint32_t wants,
                              CefRefPtr<CefPermissionPromptCallback> callback) override {
    Permission(browser, origin,
               wants & CEF_PERMISSION_TYPE_GEOLOCATION     ? "geolocation"
               : wants & CEF_PERMISSION_TYPE_NOTIFICATIONS ? "notifications"
               : wants & CEF_PERMISSION_TYPE_CLIPBOARD     ? "clipboard"
                                                           : "something else",
               [callback](bool yes, CefString) {
                 callback->Continue(yes ? CEF_PERMISSION_RESULT_ACCEPT : CEF_PERMISSION_RESULT_DENY);
               });
    return true;
  }

  bool OnOpenURLFromTab(CefRefPtr<CefBrowser> browser,
                        CefRefPtr<CefFrame>,
                        const CefString& url,
                        CefRequestHandler::WindowOpenDisposition where,
                        bool) override {
    if (where == CEF_WOD_CURRENT_TAB) {
      return false;
    }
    One(lab->Find(browser), "open", url, "url");
    return true;
  }
  void OnRenderProcessTerminated(CefRefPtr<CefBrowser> browser,
                                 TerminationStatus,
                                 int,
                                 const CefString&) override {
    One(lab->Find(browser), "failed", "The page's process ended", "reason");
  }

 private:
  static void Put(Dict dict, const char* key, const CefString& value) {
    if (!value.empty()) {
      dict->SetString(key, value);
    }
  }
  static void One(Page* page, const char* on, const CefString& value, const char* key = nullptr) {
    auto event = Make();
    event->SetString(key ? key : on, value);
    lab->Event(page, on, event);
  }
  static void Url(CefRefPtr<CefBrowser> browser, const CefString& url) {
    auto* page = lab->Find(browser);
    if (!page || url.empty()) {
      return;
    }
    page->url = url;
    auto event = Make();
    event->SetString("url", url);
    event->SetBool("back", browser->CanGoBack());
    event->SetBool("forward", browser->CanGoForward());
    lab->Event(page, "url", event);
  }
  static void Ask(CefRefPtr<CefBrowser> browser, Dict what, std::function<void(bool, CefString)> done) {
    auto event = Make();
    event->SetString("ask", lab->Ask(std::move(done)));
    event->SetDictionary("what", what);
    lab->Event(lab->Find(browser), "ask", event);
  }
  static void Permission(CefRefPtr<CefBrowser> browser,
                         const CefString& origin,
                         const char* wants,
                         std::function<void(bool, CefString)> done) {
    auto what = Make();
    what->SetString("kind", "permission");
    what->SetString("origin", origin);
    what->SetString("wants", wants);
    Ask(browser, what, std::move(done));
  }
  IMPLEMENT_REFCOUNTING(PageClient);
};

class UiClient : public CefClient,
                 public CefContextMenuHandler,
                 public CefLifeSpanHandler,
                 public CefPermissionHandler {
 public:
  explicit UiClient(Ui* ui) : ui_(ui) {}
  CefRefPtr<CefContextMenuHandler> GetContextMenuHandler() override { return this; }
  CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
  CefRefPtr<CefPermissionHandler> GetPermissionHandler() override { return this; }

  // The interface is the app itself and may do what it asks for.
  bool OnShowPermissionPrompt(CefRefPtr<CefBrowser>,
                              uint64_t,
                              const CefString&,
                              uint32_t,
                              CefRefPtr<CefPermissionPromptCallback> callback) override {
    callback->Continue(CEF_PERMISSION_RESULT_ACCEPT);
    return true;
  }

  void OnBeforeContextMenu(CefRefPtr<CefBrowser>,
                           CefRefPtr<CefFrame>,
                           CefRefPtr<CefContextMenuParams>,
                           CefRefPtr<CefMenuModel> model) override {
    model->Clear();
  }
  void OnAfterCreated(CefRefPtr<CefBrowser> browser) override {
    ui_->browser = browser;
    cef_surface_embed_allow(browser->GetIdentifier(), kUi);
  }
  void OnBeforeClose(CefRefPtr<CefBrowser>) override { lab->Gone(ui_); }

  bool OnProcessMessageReceived(CefRefPtr<CefBrowser>,
                                CefRefPtr<CefFrame>,
                                CefProcessId,
                                CefRefPtr<CefProcessMessage> message) override {
    auto value = CefParseJSON(message->GetArgumentList()->GetString(0), JSON_PARSER_RFC);
    if (value && value->GetType() == VTYPE_DICTIONARY) {
      lab->Hear(ui_, value->GetDictionary());
    }
    return true;
  }

 private:
  Ui* ui_;
  IMPLEMENT_REFCOUNTING(UiClient);
};

class UiView : public CefBrowserViewDelegate {
 public:
  cef_runtime_style_t GetBrowserRuntimeStyle() override { return CEF_RUNTIME_STYLE_ALLOY; }
  IMPLEMENT_REFCOUNTING(UiView);
};

class UiWindow : public CefWindowDelegate {
 public:
  UiWindow(Ui* ui, CefRefPtr<CefBrowserView> view) : ui_(ui), view_(view) {}
  void OnWindowCreated(CefRefPtr<CefWindow> window) override {
    ui_->window = window;
    window->SetTitle("Web Lab: B. CEF, clean");
    window->SetToFillLayout();
    window->AddChildView(view_);
    window->Show();
    view_->RequestFocus();
  }
  bool CanClose(CefRefPtr<CefWindow>) override {
    ui_->closing = true;
    auto browser = view_->GetBrowser();
    return !browser || browser->GetHost()->TryCloseBrowser();
  }
  void OnWindowDestroyed(CefRefPtr<CefWindow>) override { view_ = nullptr; }
  CefSize GetPreferredSize(CefRefPtr<CefView>) override { return {1280, 820}; }
  CefSize GetMinimumSize(CefRefPtr<CefView>) override { return {480, 320}; }
  cef_runtime_style_t GetWindowRuntimeStyle() override { return CEF_RUNTIME_STYLE_ALLOY; }

 private:
  Ui* ui_;
  CefRefPtr<CefBrowserView> view_;
  IMPLEMENT_REFCOUNTING(UiWindow);
};

void Lab::NewWindow() {
  auto* ui = uis_.emplace_back(std::make_unique<Ui>()).get();
  ui->id = "window-" + std::to_string(++last_);
  auto extra = Make();
  extra->SetBool("ui", true);
  auto view = CefBrowserView::CreateBrowserView(new UiClient(ui), std::string(kUi) + "/index.html", {}, extra,
                                                nullptr, new UiView);
  CefWindow::CreateTopLevelWindow(new UiWindow(ui, view));
}

void Lab::Tell(Ui* ui, Dict message) {
  if (ui->closing || !ui->browser) {
    return;
  }
  ui->browser->GetMainFrame()->ExecuteJavaScript("told(" + Text(message) + ")", kUi, 1);
}

void Lab::Event(Page* page, const char* on, Dict event) {
  if (!page || !page->ui || !page->ui->started) {
    return;
  }
  if (!event) {
    event = Make();
  }
  event->SetString("on", on);
  event->SetString("id", page->id);
  auto message = Make();
  message->SetDictionary("event", event);
  Tell(page->ui, message);
}

void Lab::Arrive(Page* page) {
  if (!page->ui->started) {
    return;
  }
  auto said = Make();
  said->SetString("id", page->id);
  said->SetString("url", page->url);
  said->SetString("profile", page->profile);
  said->SetString("title", page->title.empty() ? page->url : page->title);
  if (!page->icon.empty()) {
    said->SetString("icon", page->icon);
  }
  auto event = Make();
  event->SetDictionary("page", said);
  Event(page, "arrive", event);
  if (page->browser) {
    Born(page->id, page->browser);
  }
}

void Lab::Born(const std::string& id, CefRefPtr<CefBrowser> browser) {
  auto* page = Find(id);
  if (!page) {
    browser->GetHost()->CloseBrowser(true);
    return;
  }
  page->browser = browser;
  // Not now: the hidden window is still taking the page in, and would keep it.
  CefPostTask(TID_UI, base::BindOnce([](const std::string& id) { lab->Embed(id); }, id));
}

void Lab::Embed(const std::string& id) {
  auto* page = Find(id);
  char content[33];
  if (!page || !page->browser || !cef_surface_embed_id(page->browser->GetIdentifier(), content)) {
    return;
  }
  auto message = Make();
  message->SetString("embed", id);
  message->SetString("content", content);
  Tell(page->ui, message);
}

void Lab::Died(CefRefPtr<CefBrowser> browser) {
  if (auto* page = Find(browser)) {
    if (page->nest) {
      page->nest->Close();
    }
    pages_.erase(page->id);
  }
  QuitIfDone();
}

void Lab::Gone(Ui* ui) {
  std::vector<std::string> mine;
  for (auto& [id, page] : pages_) {
    if (page.ui == ui) {
      mine.push_back(id);
    }
  }
  for (const auto& id : mine) {
    pages_[id].ui = nullptr;
    Close(id);
  }
  std::erase_if(uis_, [ui](const auto& one) { return one.get() == ui; });
  QuitIfDone();
}

void Lab::QuitIfDone() {
  if (uis_.empty() && pages_.empty()) {
    CefQuitMessageLoop();
  }
}

Page* Lab::Adopt(Page* opener) {
  const std::string id = "popup-" + std::to_string(++last_);
  auto& page = pages_[id];
  page.id = id;
  page.url = "about:blank";
  page.profile = opener ? opener->profile : "";
  page.ui = opener && opener->ui ? opener->ui : uis_.front().get();
  Arrive(&page);
  return &page;
}

CefRefPtr<CefRequestContext> Lab::Context(const std::string& profile) {
  if (profile.empty()) {
    return CefRequestContext::GetGlobalContext();
  }
  auto& context = contexts_[profile];
  if (!context) {
    CefRequestContextSettings settings;
    if (profile != kPrivate) {
      CefString root;
      CefGetPath(PK_USER_DATA, root);
      CefString(&settings.cache_path) = root.ToString() + "/" + profile;
    }
    context = CefRequestContext::CreateContext(settings, nullptr);
    ServeFiles(context, root_);
  }
  return context;
}

void Lab::Create(Ui* ui, const std::string& id, const std::string& url, const std::string& profile) {
  auto& page = pages_[id];
  page.id = id;
  page.url = url;
  page.profile = profile;
  page.ui = ui;
  auto view = CefBrowserView::CreateBrowserView(new PageClient, url, {}, nullptr, Context(profile), new PageView(id));
  page.nest = CefWindow::CreateTopLevelWindow(new Nest(view));
}

void Lab::Close(const std::string& id) {
  auto* page = Find(id);
  if (!page) {
    return;
  }
  if (page->browser) {
    page->browser->GetHost()->CloseBrowser(true);
  } else {
    pages_.erase(id);
  }
}

bool Lab::Move(const std::string& id, const std::string& window) {
  auto* page = Find(id);
  if (!page) {
    return false;
  }
  if (window.empty()) {
    NewWindow();
  }
  for (auto& ui : uis_) {
    if (window.empty() ? ui == uis_.back() : ui->id == window) {
      if (page->ui != ui.get()) {
        Event(page, "depart");
        page->ui = ui.get();
        Arrive(page);
      }
      return true;
    }
  }
  return false;
}

void Lab::Act(Page& page, Dict act) {
  if (!page.browser) {
    return;
  }
  auto browser = page.browser;
  auto host = browser->GetHost();
  auto frame = browser->GetFocusedFrame() ? browser->GetFocusedFrame() : browser->GetMainFrame();
  const std::string what = act->GetString("do");
  if (what == "back") {
    browser->GoBack();
  } else if (what == "forward") {
    browser->GoForward();
  } else if (what == "reload") {
    browser->Reload();
  } else if (what == "stop") {
    browser->StopLoad();
  } else if (what == "cut") {
    frame->Cut();
  } else if (what == "copy") {
    frame->Copy();
  } else if (what == "paste") {
    frame->Paste();
  } else if (what == "selectAll") {
    frame->SelectAll();
  } else if (what == "inspect") {
    host->ShowDevTools({}, nullptr, {}, {});
  } else if (what == "go") {
    browser->GetMainFrame()->LoadURL(act->GetString("url"));
  } else if (what == "save") {
    host->StartDownload(act->GetString("url"));
  } else if (what == "find") {
    host->Find(act->GetString("text"), !act->GetBool("back"), false, false);
  } else if (what == "findEnd") {
    host->StopFinding(true);
  } else if (what == "zoom") {
    const double factor = act->GetType("factor") == VTYPE_INT ? act->GetInt("factor") : act->GetDouble("factor");
    host->SetZoomLevel(std::log(factor) / std::log(1.2));
  }
}

bool Lab::Claimed(const CefKeyEvent& event, Dict& key) {
#if defined(OS_MAC)
  const bool mod = event.modifiers & EVENTFLAG_COMMAND_DOWN;
#else
  const bool mod = event.modifiers & EVENTFLAG_CONTROL_DOWN;
#endif
  const bool shift = event.modifiers & EVENTFLAG_SHIFT_DOWN;
  const bool alt = event.modifiers & EVENTFLAG_ALT_DOWN;
  static const std::map<int, std::string> kNames = {
      {0x09, "Tab"},       {0x0D, "Enter"},      {0x1B, "Escape"},     {0x25, "ArrowLeft"}, {0x26, "ArrowUp"},
      {0x27, "ArrowRight"}, {0x28, "ArrowDown"}, {0xBB, "="},          {0xBD, "-"},         {0xBC, ","},
      {0xBE, "."},         {0xBF, "/"},          {0xDC, "\\"},         {0xDB, "["},         {0xDD, "]"},
  };
  const int code = event.windows_key_code;
  std::string name;
  if (const auto found = kNames.find(code); found != kNames.end()) {
    name = found->second;
  } else if (code >= 0x70 && code <= 0x7B) {
    name = "F" + std::to_string(code - 0x6F);
  } else if ((code >= '0' && code <= '9') || (code >= 'A' && code <= 'Z')) {
    name = static_cast<char>(std::tolower(code));
  }
  for (const auto& claim : claims_) {
    std::string wanted = claim->GetString("key");
    if (wanted == "+") {
      wanted = "=";
    }
    if (wanted.size() == 1) {
      wanted[0] = static_cast<char>(std::tolower(wanted[0]));
    }
    if (!name.empty() && wanted == name && claim->GetBool("mod") == mod && claim->GetBool("shift") == shift &&
        claim->GetBool("alt") == alt) {
      key = claim->Copy(false);
      return true;
    }
  }
  return false;
}

Dict Lab::Start(Ui* ui) {
  auto info = Make();
  info->SetString("name", "B. CEF, clean");
  cef_version_info_t version = {};
  version.size = sizeof(version);
  cef_version_info_all(&version);
  info->SetString("engine", "CEF " + std::to_string(version.cef_version_major) + ", Chromium " +
                                std::to_string(version.chrome_version_major) + "." +
                                std::to_string(version.chrome_version_minor) + "." +
                                std::to_string(version.chrome_version_build) + "." +
                                std::to_string(version.chrome_version_patch));
  const std::vector<std::string> said = {
#if defined(LAB_PROBE)
      "The official CEF, opened in place. Only for tests.",
#else
      "CEF: a browser may show other browsers in embed elements. 210 lines of ours.",
      "Chromium: a page shown small keeps its layout. 5 lines of ours.",
      "Chromium: a page that loses the focus gives the keys back to the interface. 18 lines of ours.",
#if defined(OS_LINUX)
      "Chromium: the hidden window of a page does not hold the page as well. 7 lines of ours.",
#endif
      "Chromium: a pinch enlarges the page. Its own change of October 2026, brought to version 156.",
#endif
      "Each page belongs to a window that is never shown, because CEF makes no browser without one.",
#if defined(OS_WIN) || defined(OS_MAC)
      "That window would show itself when its page fills the screen. It is kept hidden, and the interface keeps the keys.",
#endif
  };
  auto patches = CefListValue::Create();
  for (size_t at = 0; at < said.size(); at++) {
    patches->SetString(at, said[at]);
  }
  info->SetList("patches", patches);
  info->SetString("samples", kSamples);
  const char* check = std::getenv("LAB_CHECK");
  check ? info->SetString("check", check) : info->SetNull("check");
  info->SetString("window", ui->id);
  info->SetBool("first", ui->id == "window-1");
  info->SetBool("first", ui->id == "window-1");
  return info;
}

Dict Lab::Stats() {
  auto manager = CefTaskManager::GetTaskManager();
  CefTaskManager::TaskIdList ids;
  auto stats = Make();
  double memory = 0;
  int count = 0;
  if (manager && manager->GetTaskIdsList(ids)) {
    for (const auto id : ids) {
      CefTaskInfo one;
      if (manager->GetTaskInfo(id, one)) {
        memory += static_cast<double>(std::max<int64_t>(one.memory, 0));
        count++;
      }
    }
  }
  stats->SetInt("processes", count);
  stats->SetDouble("memory", memory);
  return stats;
}

void Lab::Hear(Ui* ui, Dict message) {
  const std::string what = message->GetString("do");
  const std::string id = message->GetString("id");
  auto answer = CefValue::Create();
  if (what == "start") {
    answer->SetDictionary(Start(ui));
  } else if (what == "create") {
    Create(ui, id, message->GetString("url"), message->GetString("profile"));
  } else if (what == "close") {
    Close(id);
  } else if (what == "act") {
    if (auto* page = Find(id)) {
      Act(*page, message->GetDictionary("act"));
    }
  } else if (what == "answer") {
    if (auto found = asks_.extract(message->GetString("ask").ToString())) {
      found.mapped()(message->GetBool("yes"), message->GetString("value"));
    }
  } else if (what == "claim") {
    claims_.clear();
    auto keys = message->GetList("keys");
    for (size_t at = 0; at < keys->GetSize(); at++) {
      claims_.push_back(keys->GetDictionary(at)->Copy(false));
    }
  } else if (what == "toWindow") {
    answer->SetBool(Move(id, message->GetString("window")));
#if defined(LAB_PROBE)
  } else if (what == "focus") {
    ProbeFocus(ui->browser->GetIdentifier());
#endif
  } else if (what == "newWindow") {
    NewWindow();
  } else if (what == "fullWindow") {
    ui->window->SetFullscreen(message->GetBool("full"));
  } else if (what == "windows") {
    auto all = CefListValue::Create();
    for (const auto& one : uis_) {
      auto said = Make();
      said->SetString("id", one->id);
      said->SetString("title", "Window " + one->id.substr(7));
      all->SetDictionary(all->GetSize(), said);
    }
    answer->SetList(all);
  } else if (what == "stats") {
    answer->SetDictionary(Stats());
  }
  if (message->HasKey("answer")) {
    auto said = Make();
    said->SetInt("answer", message->GetInt("answer"));
    said->SetValue("value", answer);
    Tell(ui, said);
  }
  if (what == "start") {
    ui->started = true;
    for (auto& [key, page] : pages_) {
      if (page.ui == ui) {
        Arrive(&page);
      }
    }
  }
}

class Teller : public CefV8Handler {
 public:
  bool Execute(const CefString&,
               CefRefPtr<CefV8Value>,
               const CefV8ValueList& given,
               CefRefPtr<CefV8Value>&,
               CefString&) override {
    if (given.size() == 1 && given[0]->IsString()) {
      auto message = CefProcessMessage::Create(kTell);
      message->GetArgumentList()->SetString(0, given[0]->GetStringValue());
      CefV8Context::GetCurrentContext()->GetFrame()->SendProcessMessage(PID_BROWSER, message);
    }
    return true;
  }
  IMPLEMENT_REFCOUNTING(Teller);
};

class App : public CefApp, public CefBrowserProcessHandler, public CefRenderProcessHandler {
 public:
  explicit App(std::string root) : root_(std::move(root)) {}
  CefRefPtr<CefBrowserProcessHandler> GetBrowserProcessHandler() override { return this; }
  CefRefPtr<CefRenderProcessHandler> GetRenderProcessHandler() override { return this; }

  // Chrome would show its own windows for these over the hidden window of the page.
  void OnBeforeCommandLineProcessing(const CefString& process, CefRefPtr<CefCommandLine> line) override {
    if (process.empty()) {
      line->AppendSwitch("disable-print-preview");
      line->AppendSwitch("disable-chrome-login-prompt");
#if defined(OS_MAC)
      // An app signed for one machine only would be asked for the keychain at every start.
      line->AppendSwitch("use-mock-keychain");
#endif
    }
  }
  void OnRegisterCustomSchemes(CefRawPtr<CefSchemeRegistrar> registrar) override {
    registrar->AddCustomScheme("lab", CEF_SCHEME_OPTION_STANDARD | CEF_SCHEME_OPTION_SECURE |
                                          CEF_SCHEME_OPTION_CORS_ENABLED | CEF_SCHEME_OPTION_FETCH_ENABLED);
  }

  void OnContextInitialized() override {
    ServeFiles(CefRequestContext::GetGlobalContext(), root_);
    lab = new Lab(root_);
    lab->NewWindow();
  }

  void OnBrowserCreated(CefRefPtr<CefBrowser> browser, Dict extra) override {
    if (extra && extra->GetBool("ui")) {
      uis_.insert(browser->GetIdentifier());
    }
  }
  void OnBrowserDestroyed(CefRefPtr<CefBrowser> browser) override { uis_.erase(browser->GetIdentifier()); }
  void OnContextCreated(CefRefPtr<CefBrowser> browser,
                        CefRefPtr<CefFrame> frame,
                        CefRefPtr<CefV8Context> context) override {
    if (frame->IsMain() && uis_.count(browser->GetIdentifier())) {
      context->GetGlobal()->SetValue(kTell, CefV8Value::CreateFunction(kTell, new Teller),
                                     V8_PROPERTY_ATTRIBUTE_NONE);
    }
  }

 private:
  const std::string root_;
  std::set<int> uis_;
  IMPLEMENT_REFCOUNTING(App);
};

}  // namespace

CefRefPtr<CefApp> MakeApp(const std::string& root) {
  return new App(root);
}

void Quit() {
  lab->Quit();
}
