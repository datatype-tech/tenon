#ifndef TENON_RELATIVE_WIN_H
#define TENON_RELATIVE_WIN_H
/** Win32 delivers relative deltas to WM_INPUT even at the desktop boundary.
 * Register only for a captured gesture. Never constrain other applications. */
static bool view_allowed(void) {
    return input.dual && !input.menu && !input.modal && !text_active();
}
void port_mouse_leave(void) {
    if (input.pointer.locked) {
        RAWINPUTDEVICE device = {1, 2, RIDEV_REMOVE, NULL};
        RegisterRawInputDevices(&device, 1, sizeof(device));
        ClipCursor(NULL);
        SetCursor(LoadCursorW(NULL, IDC_ARROW));
    }
    relative_mode(&input.pointer, false);
}
static void view_begin(HWND w) {
    RECT r;
    if (!view_allowed() || input.pointer.locked || GetForegroundWindow() != w ||
        !GetClientRect(w, &r) || r.right < 1 || r.bottom < 1)
        return;
    POINT a = {0}, b = {r.right, r.bottom};
    if (!ClientToScreen(w, &a) || !ClientToScreen(w, &b))
        return;
    RAWINPUTDEVICE device = {1, 2, 0, w};
    if (!RegisterRawInputDevices(&device, 1, sizeof(device)))
        return;
    relative_mode(&input.pointer, true);
    r = (RECT){a.x, a.y, b.x, b.y};
    if (!ClipCursor(&r)) {
        port_mouse_leave();
        return;
    }
    SetCursor(NULL);
}
/** Map double-click messages back to normal presses for all game bindings. */
static bool view_message(HWND w, UINT* msg, WPARAM key) {
    if (*msg == WM_LBUTTONDBLCLK) {
        if ((GetMessageExtraInfo() & 0xFFFFFF80) != 0xFF515780)
            view_begin(w);
        *msg = WM_LBUTTONDOWN;
    } else if (*msg == WM_RBUTTONDBLCLK)
        *msg = WM_RBUTTONDOWN;
    if (!input.pointer.locked)
        return false;
    if (*msg == WM_KEYDOWN && key == VK_ESCAPE) {
        port_mouse_leave();
        return true;
    }
    if (*msg == WM_CLOSE || *msg == WM_DESTROY || *msg == WM_KILLFOCUS || *msg == WM_CANCELMODE ||
        *msg == WM_MOVE || *msg == WM_SIZE || *msg == WM_ENTERSIZEMOVE || !view_allowed())
        port_mouse_leave();
    else if (*msg == WM_SETCURSOR) {
        SetCursor(NULL);
        return true;
    }
    return false;
}
#endif
