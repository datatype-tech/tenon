#ifndef TENON_DISPLAY_WIN_H
#define TENON_DISPLAY_WIN_H
// Load per-monitor v2 dynamically so older systems can use system DPI.
static void desktop_dpi(void) {
    typedef BOOL(WINAPI * SetDpi)(HANDLE);
    HMODULE user = GetModuleHandleW(L"user32.dll");
    SetDpi aware = (SetDpi)(void*)GetProcAddress(user, "SetProcessDpiAwarenessContext");
    if (!aware || !aware((HANDLE)(INT_PTR)-4))
        SetProcessDPIAware();
}

static void resize_window(bool full) {
    RECT rect = saved;
    if (full) {
        GetWindowRect(window, &saved);
        MONITORINFO monitor = {.cbSize = sizeof(monitor)};
        GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor);
        rect = monitor.rcMonitor;
    }
    input.fullscreen = full;
    SetWindowLongPtr(window, GWL_STYLE, (full ? WS_POPUP : WS_OVERLAPPEDWINDOW) | WS_VISIBLE);
    SetWindowPos(window, HWND_TOP, rect.left, rect.top, rect.right - rect.left,
                 rect.bottom - rect.top, SWP_FRAMECHANGED | SWP_NOOWNERZORDER);
}
#endif
