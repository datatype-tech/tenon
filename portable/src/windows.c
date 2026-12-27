#define WIN32_LEAN_AND_MEAN
#define UNICODE
#include <windows.h>
#include <windowsx.h>
#include "gl_device.h"
#include "text_events.h"

static HWND window;
static RECT saved;
static Box2 bounds;
static BITMAPINFO info;
static LARGE_INTEGER frequency;

HWND port_ime_window(Box2* area) {
    *area = bounds;
    return window;
}
bool port_text(HWND w, UINT msg, WPARAM k, LPARAM l);
int port_pad(HWND window);
void port_reset_keys(void);
void port_press(int key, bool down);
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
static int paint(HDC dc) {
    return StretchDIBits(dc, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, screen.width,
                         screen.height, screen.pixels, &info, DIB_RGB_COLORS, SRCCOPY);
}
static LRESULT CALLBACK procedure(HWND w, UINT msg, WPARAM k, LPARAM l) {
    if (port_text(w, msg, k, l))
        return 0;
    switch (msg) {
    case WM_DESTROY:
    case WM_CLOSE:
        input.running = false;
        return 0;
    case WM_SIZE:
        bounds = port_letterbox(LOWORD(l), HIWORD(l));
        InvalidateRect(w, NULL, TRUE);
        return 0;
    case WM_PAINT: {
        PAINTSTRUCT ps;
        HDC dc = BeginPaint(w, &ps);
        if (!screen.hardware)
            paint(dc);
        EndPaint(w, &ps);
        return 0;
    }
    case WM_KILLFOCUS:
        port_reset_keys();
        return 0;
    case WM_KEYDOWN:
    case WM_KEYUP:
        if (k == VK_F11 && msg == WM_KEYDOWN && !(l & (1 << 30)))
            resize_window(!input.fullscreen);
        port_press((int)k, msg == WM_KEYDOWN);
        return 0;
    case WM_CAPTURECHANGED:
        if (input.mouse & FIRE)
            input.edge |= RELEASE;
        input.mouse = 0;
        return 0;
    case WM_RBUTTONDOWN:
    case WM_RBUTTONUP:
        port_button(GUARD, msg == WM_RBUTTONDOWN);
        if (input.mouse)
            SetCapture(w);
        else
            ReleaseCapture();
        return 0;
    case WM_MOUSEMOVE:
    case WM_LBUTTONDOWN:
    case WM_LBUTTONUP:
        port_mouse(GET_X_LPARAM(l), GET_Y_LPARAM(l), bounds);
        if (msg == WM_LBUTTONDOWN) {
            port_button(FIRE, true);
            SetCapture(w);
            input.edge |= PRESS;
        }
        if (msg == WM_LBUTTONUP) {
            port_button(FIRE, false);
            if (!input.mouse)
                ReleaseCapture();
            input.edge |= RELEASE;
        }
        return 0;
    }
    return DefWindowProcW(w, msg, k, l);
}
void port_poll(void) {
    MSG msg;
    while (PeekMessageW(&msg, NULL, 0, 0, PM_REMOVE)) {
        if (msg.message == WM_QUIT)
            input.running = false;
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    int pad = port_pad(window);
    input.edge |= pad & ~input.controller;
    input.controller = pad;
}

bool port_open_window(const char* title) {
    SetProcessDPIAware();
    QueryPerformanceFrequency(&frequency);
    HINSTANCE instance = GetModuleHandleW(NULL);
    WNDCLASSW cls = {.style = CS_OWNDC,
                     .lpfnWndProc = procedure,
                     .hInstance = instance,
                     .hCursor = LoadCursorW(NULL, IDC_ARROW),
                     .hbrBackground = GetStockObject(BLACK_BRUSH),
                     .lpszClassName = L"TenonGame"};
    if (!RegisterClassW(&cls))
        return false;
    info.bmiHeader = (BITMAPINFOHEADER){.biSize = sizeof(BITMAPINFOHEADER),
                                        .biWidth = screen.width,
                                        .biHeight = -screen.height,
                                        .biPlanes = 1,
                                        .biBitCount = 32,
                                        .biCompression = BI_RGB};
    bounds = port_letterbox(screen.width, screen.height);
    RECT box = {0, 0, screen.width, screen.height};
    AdjustWindowRect(&box, WS_OVERLAPPEDWINDOW, FALSE);
    WCHAR caption[256] = L"Tenon";
    MultiByteToWideChar(CP_UTF8, 0, title, -1, caption, 256);
    window =
        CreateWindowW(cls.lpszClassName, caption, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT,
                      box.right - box.left, box.bottom - box.top, NULL, NULL, instance, NULL);
    if (!window)
        return false;
    if (renderer != 1 && !port_gl_start(window) && renderer == 2) {
        DestroyWindow(window);
        return false;
    }
    ShowWindow(window, SW_SHOWNORMAL);
    if (input.fullscreen)
        resize_window(true);
    return true;
}
bool port_present(void) {
    if (IsIconic(window))
        return true;
    if (screen.hardware)
        return port_gl_present(bounds, port_wants_capture());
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
void port_close_window(void) {
    tenon_platform_writing(0, 0, 0, 0);
    port_gl_shutdown();
    DestroyWindow(window);
}
double port_seconds(void) {
    LARGE_INTEGER now;
    QueryPerformanceCounter(&now);
    return (double)now.QuadPart / frequency.QuadPart;
}
void port_idle(void) {
    Sleep(1);
}
