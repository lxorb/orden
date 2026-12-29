#ifndef CEF_INCLUDE_CEF_SURFACE_EMBED_H_
#define CEF_INCLUDE_CEF_SURFACE_EMBED_H_
#pragma once

#ifdef __cplusplus
extern "C" {
#endif

#include "include/internal/cef_export.h"

///
/// Lets documents of |origin| ("app://ui") in the browser |browser_id| show
/// other browsers in
///   <embed type="application/x-chromium-surface-embed" data-content-id="...">
/// Only its main frame, and nobody else. NULL takes the right back.
/// Returns 0 if there is no such browser. Browser process UI thread only.
///
CEF_EXPORT int cef_surface_embed_allow(int browser_id, const char* origin);

///
/// Writes the data-content-id of the browser |browser_id| into |id|: 32
/// characters and a null. The browser's page leaves the view it is in when an
/// embed element with that id appears, and moves on to the last such element.
/// Returns 0 if there is no such browser. Browser process UI thread only.
///
CEF_EXPORT int cef_surface_embed_id(int browser_id, char id[33]);

#ifdef __cplusplus
}
#endif

#endif  // CEF_INCLUDE_CEF_SURFACE_EMBED_H_
