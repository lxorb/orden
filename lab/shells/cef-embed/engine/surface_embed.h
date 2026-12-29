#ifndef CEF_LIBCEF_BROWSER_SURFACE_EMBED_H_
#define CEF_LIBCEF_BROWSER_SURFACE_EMBED_H_
#pragma once

namespace blink {
class AssociatedInterfaceRegistry;
}

namespace content {
class RenderFrameHost;
}

namespace surface_embed {

// Binds the browser side of the embed element for documents that may use it.
void RegisterForCef(content::RenderFrameHost& frame,
                    blink::AssociatedInterfaceRegistry& registry);

}  // namespace surface_embed

#endif  // CEF_LIBCEF_BROWSER_SURFACE_EMBED_H_
