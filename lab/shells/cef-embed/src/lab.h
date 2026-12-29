#pragma once

#include "include/cef_app.h"

// The app of every process. |root| is the folder of the built interface.
CefRefPtr<CefApp> MakeApp(const std::string& root);

// Closes every window, which ends the program.
void Quit();
