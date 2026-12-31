#ifndef TENON_DISPLAY_WIN_H
#define TENON_DISPLAY_WIN_H
unsigned port_display_rate(void) {
    MONITORINFOEXW info = {0};
    info.cbSize = sizeof(info);
    HMONITOR display = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
    DEVMODEW mode = {0};
    mode.dmSize = sizeof(mode);
    if (GetMonitorInfoW(display, (MONITORINFO*)&info) &&
        EnumDisplaySettingsW(info.szDevice, ENUM_CURRENT_SETTINGS, &mode) &&
        mode.dmDisplayFrequency >= 30 && mode.dmDisplayFrequency <= 1000)
        return mode.dmDisplayFrequency;
    return 60;
}

/** Load per-monitor v2 dynamically so older systems can use system DPI. */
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

/** Present a regular window through GDI. Vulkan owns the client area while active. */
static int paint(HDC dc) {
    info.bmiHeader.biWidth = screen.width;
    info.bmiHeader.biHeight = -screen.height;
    return StretchDIBits(dc, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, screen.width,
                         screen.height, screen.pixels, &info, DIB_RGB_COLORS, SRCCOPY);
}
bool port_surface_show(void) {
    if (IsIconic(window))
        return true;
    HDC dc = GetDC(window);
    int lines = paint(dc);
    ReleaseDC(window, dc);
    return lines != 0 && lines != -1;
}
void port_caption(const char* title) {
    WCHAR caption[512];
    if (MultiByteToWideChar(CP_UTF8, 0, title, -1, caption, 512))
        SetWindowTextW(window, caption);
}
#endif
