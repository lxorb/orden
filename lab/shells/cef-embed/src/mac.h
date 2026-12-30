#pragma once

#include <string>

// The application object that CEF asks for, and a menu bar with the keys of editing.
void StartMac();

// Keeps a hidden window (its NSView) hidden: its full screen is only said to be entered and left.
void StayHidden(void* view);

// The Resources folder of the app. CefGetPath gives another one before CefInitialize.
std::string Resources();
