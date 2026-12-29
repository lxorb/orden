#include "files.h"

#include <algorithm>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <map>

#include "include/cef_parser.h"
#include "include/cef_resource_handler.h"
#include "include/cef_scheme.h"

namespace fs = std::filesystem;

namespace {

const std::map<std::string, std::string> kTypes = {
    {".html", "text/html"},       {".js", "text/javascript"}, {".css", "text/css"},
    {".mp4", "video/mp4"},        {".webm", "video/webm"},    {".m4a", "audio/mp4"},
    {".mp3", "audio/mpeg"},       {".svg", "image/svg+xml"},  {".txt", "text/plain"},
    {".map", "application/json"},
};

class File : public CefResourceHandler {
 public:
  explicit File(fs::path path) : path_(std::move(path)) {}

  bool Open(CefRefPtr<CefRequest> request, bool& handled, CefRefPtr<CefCallback>) override {
    handled = true;
    std::error_code error;
    if (!fs::is_regular_file(path_, error)) {
      return true;
    }
    size_ = static_cast<int64_t>(fs::file_size(path_));
    end_ = size_ - 1;
    long long from = 0, to = 0;
    const std::string range = request->GetHeaderByName("Range");
    const int found = std::sscanf(range.c_str(), "bytes=%lld-%lld", &from, &to);
    if (found > 0 && from >= 0 && from < size_) {
      part_ = true;
      start_ = from;
      if (found == 2) {
        end_ = std::min<int64_t>(to, size_ - 1);
      }
    }
    file_.open(path_, std::ios::binary);
    left_ = size_;
    return true;
  }

  void GetResponseHeaders(CefRefPtr<CefResponse> response, int64_t& length, CefString&) override {
    if (!file_.is_open()) {
      response->SetStatus(404);
      length = 0;
      return;
    }
    const auto type = kTypes.find(path_.extension().string());
    response->SetMimeType(type == kTypes.end() ? "application/octet-stream" : type->second);
    response->SetCharset("utf-8");
    response->SetStatus(part_ ? 206 : 200);
    response->SetHeaderByName("Accept-Ranges", "bytes", true);
    response->SetHeaderByName("Cache-Control", "no-store", true);
    if (part_) {
      response->SetHeaderByName("Content-Range",
                                "bytes " + std::to_string(start_) + "-" + std::to_string(end_) + "/" +
                                    std::to_string(size_),
                                true);
    }
    length = end_ - start_ + 1;
    left_ = end_ + 1;
  }

  bool Skip(int64_t bytes, int64_t& skipped, CefRefPtr<CefResourceSkipCallback>) override {
    file_.seekg(bytes, std::ios::cur);
    left_ -= bytes;
    skipped = bytes;
    return true;
  }

  bool Read(void* to, int bytes, int& read, CefRefPtr<CefResourceReadCallback>) override {
    file_.read(static_cast<char*>(to), static_cast<std::streamsize>(std::min<int64_t>(bytes, left_)));
    read = static_cast<int>(file_.gcount());
    left_ -= read;
    return read > 0;
  }

  void Cancel() override {}

 private:
  const fs::path path_;
  std::ifstream file_;
  int64_t size_ = 0, start_ = 0, end_ = -1, left_ = 0;
  bool part_ = false;
  IMPLEMENT_REFCOUNTING(File);
};

class Files : public CefSchemeHandlerFactory {
 public:
  explicit Files(fs::path root) : root_(std::move(root)) {}

  CefRefPtr<CefResourceHandler> Create(CefRefPtr<CefBrowser>,
                                       CefRefPtr<CefFrame>,
                                       const CefString&,
                                       CefRefPtr<CefRequest> request) override {
    CefURLParts parts;
    CefParseURL(request->GetURL(), parts);
    const std::string path = CefURIDecode(CefString(&parts.path), true, UU_SPACES).ToString();
    const fs::path inside = fs::path(path).relative_path().lexically_normal();
    if (!inside.empty() && *inside.begin() == "..") {
      return new File({});
    }
    return new File(root_ / (inside.empty() ? fs::path("index.html") : inside));
  }

 private:
  const fs::path root_;
  IMPLEMENT_REFCOUNTING(Files);
};

}  // namespace

void ServeFiles(CefRefPtr<CefRequestContext> context, const std::string& root) {
  context->RegisterSchemeHandlerFactory("lab", "ui", new Files(root));
  context->RegisterSchemeHandlerFactory("http", "samples.localhost", new Files(fs::path(root) / "samples"));
}
