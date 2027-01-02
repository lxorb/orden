#pragma once

// The application object that CEF asks for.
void StartMac();

// Keeps a hidden window (its NSView) hidden: its full screen is only said to be entered and left.
void StayHidden(void* view);
