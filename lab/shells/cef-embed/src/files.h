#pragma once

#include <string>

#include "include/cef_request_context.h"

inline constexpr char kUi[] = "lab://ui";
inline constexpr char kSamples[] = "http://samples.localhost/";

// Serves |root| at lab://ui/ and its folder samples at http://samples.localhost/ in |context|.
void ServeFiles(CefRefPtr<CefRequestContext> context, const std::string& root);
