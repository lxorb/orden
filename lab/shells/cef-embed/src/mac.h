#pragma once

#include <string>

// The application object that CEF asks for, and a menu bar with the keys of editing.
void StartMac();

// The Resources folder of the app. CefGetPath gives another one before CefInitialize.
std::string Resources();
