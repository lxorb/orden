#include <filesystem>

#include "include/cef_command_line.h"
#include "include/cef_path_util.h"
#include "lab.h"

#if defined(OS_WIN)
#include <windows.h>
#elif defined(OS_MAC)
#include "include/wrapper/cef_library_loader.h"
#include "mac.h"
#endif

namespace fs = std::filesystem;

namespace {

fs::path Here() {
#if defined(OS_WIN)
  wchar_t path[MAX_PATH];
  GetModuleFileNameW(nullptr, path, MAX_PATH);
  return fs::path(path).parent_path();
#elif defined(OS_MAC)
  CefString path;
  CefGetPath(PK_DIR_RESOURCES, path);
  return path.ToString();
#else
  return fs::read_symlink("/proc/self/exe").parent_path();
#endif
}

fs::path Data() {
#if defined(OS_WIN)
  return fs::path(_wgetenv(L"LOCALAPPDATA")) / "web-lab-cef-embed";
#elif defined(OS_MAC)
  return fs::path(getenv("HOME")) / "Library/Application Support/web-lab-cef-embed";
#else
  return fs::path(getenv("HOME")) / ".local/share/web-lab-cef-embed";
#endif
}

NO_STACK_PROTECTOR int Run(const CefMainArgs& args) {
  auto app = MakeApp((Here() / "ui").string());
  const int code = CefExecuteProcess(args, app, nullptr);
  if (code >= 0) {
    return code;
  }
#if defined(OS_MAC)
  StartMac();
#endif
  CefSettings settings;
  settings.no_sandbox = true;
  const char* data = getenv("LAB_DATA");
  CefString(&settings.root_cache_path) = data ? std::string(data) : Data().string();
  CefString(&settings.cache_path) = (fs::path(CefString(&settings.root_cache_path).ToString()) / "main").string();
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
  if (!(std::string(argv[0]).find(" Helper") == std::string::npos ? engine.LoadInMain() : engine.LoadInHelper())) {
    return 1;
  }
#endif
  return Run(CefMainArgs(argc, argv));
}
#endif
