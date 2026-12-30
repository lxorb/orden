#include "mac.h"

#import <Cocoa/Cocoa.h>
#include <dlfcn.h>
#include <objc/runtime.h>

#include "include/cef_application_mac.h"
#include "include/cef_surface_embed.h"
#include "lab.h"

@interface LabApplication : NSApplication <CefAppProtocol> {
  BOOL _sending;
}
@end

@implementation LabApplication
- (BOOL)isHandlingSendEvent {
  return _sending;
}
- (void)setHandlingSendEvent:(BOOL)sending {
  _sending = sending;
}
- (void)sendEvent:(NSEvent*)event {
  CefScopedSendingEvent scoped;
  [super sendEvent:event];
}
// AppKit's own way ends the process without a word to the pages.
- (void)terminate:(id)sender {
  Quit();
}
@end

namespace {

NSMenuItem* Item(NSMenu* menu, NSString* title, SEL action, NSString* key) {
  return [menu addItemWithTitle:title action:action keyEquivalent:key];
}

}  // namespace

void StayHidden(void* view) {
  // On the window itself: @NO while it is not in full screen, @YES while it is said to be. Other windows have neither.
  static const char kFull = 0;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    const SEL toggle = @selector(toggleFullScreen:);
    Method method = class_getInstanceMethod(NSWindow.class, toggle);
    auto plain = reinterpret_cast<void (*)(NSWindow*, SEL, id)>(method_getImplementation(method));
    method_setImplementation(method, imp_implementationWithBlock(^(NSWindow* window, id sender) {
      NSNumber* full = objc_getAssociatedObject(window, &kFull);
      id<NSWindowDelegate> told = window.delegate;
      if (!full) {
        plain(window, toggle, sender);
      } else if (!full.boolValue) {
        objc_setAssociatedObject(window, &kFull, @YES, OBJC_ASSOCIATION_RETAIN);
        [told windowWillEnterFullScreen:[NSNotification notificationWithName:NSWindowWillEnterFullScreenNotification object:window]];
        [told windowDidEnterFullScreen:[NSNotification notificationWithName:NSWindowDidEnterFullScreenNotification object:window]];
      } else {
        objc_setAssociatedObject(window, &kFull, @NO, OBJC_ASSOCIATION_RETAIN);
        [told windowWillExitFullScreen:[NSNotification notificationWithName:NSWindowWillExitFullScreenNotification object:window]];
        [told windowDidExitFullScreen:[NSNotification notificationWithName:NSWindowDidExitFullScreenNotification object:window]];
      }
    }));
  });
  objc_setAssociatedObject([(__bridge NSView*)view window], &kFull, @NO, OBJC_ASSOCIATION_RETAIN);
}

std::string Resources() {
  return NSBundle.mainBundle.resourcePath.fileSystemRepresentation;
}

void StartMac() {
  [LabApplication sharedApplication];
  NSMenu* bar = [[NSMenu alloc] init];
  NSMenu* app = [[NSMenu alloc] initWithTitle:@"Web Lab"];
  Item(app, @"Hide Web Lab", @selector(hide:), @"h");
  Item(app, @"Quit Web Lab", @selector(terminate:), @"q");
  NSMenu* edit = [[NSMenu alloc] initWithTitle:@"Edit"];
  Item(edit, @"Undo", @selector(undo:), @"z");
  Item(edit, @"Redo", @selector(redo:), @"Z");
  Item(edit, @"Cut", @selector(cut:), @"x");
  Item(edit, @"Copy", @selector(copy:), @"c");
  Item(edit, @"Paste", @selector(paste:), @"v");
  Item(edit, @"Select All", @selector(selectAll:), @"a");
  for (NSMenu* menu : {app, edit}) {
    Item(bar, menu.title, nil, @"").submenu = menu;
  }
  NSApp.mainMenu = bar;
}

#if !defined(LAB_PROBE)
// The engine is loaded and not linked on macOS, and CEF's wrapper only knows CEF's own functions.
namespace {

template <class T>
T Engine(const char* name) {
  NSString* path = [NSBundle.mainBundle.privateFrameworksPath
      stringByAppendingPathComponent:@"Chromium Embedded Framework.framework/Chromium Embedded Framework"];
  return reinterpret_cast<T>(dlsym(dlopen(path.fileSystemRepresentation, RTLD_LAZY | RTLD_NOLOAD), name));
}

}  // namespace

int cef_surface_embed_allow(int browser_id, const char* origin) {
  static const auto call = Engine<decltype(&cef_surface_embed_allow)>("cef_surface_embed_allow");
  return call(browser_id, origin);
}

int cef_surface_embed_id(int browser_id, char id[33]) {
  static const auto call = Engine<decltype(&cef_surface_embed_id)>("cef_surface_embed_id");
  return call(browser_id, id);
}
#endif
