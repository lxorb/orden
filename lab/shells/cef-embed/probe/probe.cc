// Stands in for include/cef_surface_embed.h on the engine that probe.py opened.
#include <cstdint>
#include <cstdio>
#include <cstring>

#include "include/capi/cef_app_capi.h"
#include "offsets.h"

#if defined(_WIN32)
#include <windows.h>
#elif defined(__APPLE__)
#include <mach-o/dyld.h>
#else
#include <dlfcn.h>
#endif

namespace {

char* Base() {
#if defined(_WIN32)
  return reinterpret_cast<char*>(GetModuleHandleW(L"libcef.dll"));
#elif defined(__APPLE__)
  for (uint32_t at = 0; at < _dyld_image_count(); at++) {
    if (std::strstr(_dyld_get_image_name(at), "/Chromium Embedded Framework.framework/")) {
      return reinterpret_cast<char*>(const_cast<mach_header*>(_dyld_get_image_header(at)));
    }
  }
  return nullptr;
#else
  Dl_info info;
  dladdr(reinterpret_cast<void*>(&cef_initialize), &info);
  return static_cast<char*>(info.dli_fbase);
#endif
}

template <class T>
T At(long long offset) {
  return reinterpret_cast<T>(Base() + offset);
}

void* Contents(int browser_id) {
  void* browser = nullptr;
#if defined(_WIN32)
  At<void* (*)(void**, int)>(kGetBrowser)(&browser, browser_id);
#else
  browser = At<void* (*)(int)>(kGetBrowser)(browser_id);
#endif
  return browser ? At<void* (*)(void*)>(kGetContents)(browser) : nullptr;
}

}  // namespace

void ProbeFocus(int browser_id) {
  At<void (*)(void*)>(kFocus)(Contents(browser_id));
}

extern "C" int cef_surface_embed_allow(int, const char*) {
  return 1;
}

extern "C" int cef_surface_embed_id(int browser_id, char id[33]) {
  void* contents = Contents(browser_id);
  if (!contents) {
    return 0;
  }
  char* handle = At<char* (*)(void*)>(kCreateHandle)(contents);
  const auto* token = reinterpret_cast<const uint64_t*>(handle + 0x30);
  std::snprintf(id, 33, "%016llX%016llX", static_cast<unsigned long long>(token[0]),
                static_cast<unsigned long long>(token[1]));
  return 1;
}
