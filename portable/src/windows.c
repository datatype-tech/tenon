#define WIN32_LEAN_AND_MEAN
#define UNICODE
#include <windows.h>
#include <windowsx.h>
#include "desktop.h"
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
void port_hid_register(HWND window);
void port_hid_clear(HANDLE handle);
void port_hid_event(HRAWINPUT ref);
void port_reset_keys(void);
void port_press(int key, bool down);
#include "display_win.h"
#include "relative_win.h"
static int paint(HDC dc) {
    info.bmiHeader.biWidth = screen.width;
    info.bmiHeader.biHeight = -screen.height;
    return StretchDIBits(dc, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, screen.width,
                         screen.height, screen.pixels, &info, DIB_RGB_COLORS, SRCCOPY);
}
static LRESULT CALLBACK procedure(HWND w, UINT msg, WPARAM k, LPARAM l) {
    if (view_message(w, &msg, k))
        return TRUE;
    if (port_text(w, msg, k, l))
        return 0;
    switch (msg) {
    case WM_DESTROY:
    case WM_CLOSE:
        input.running = false;
        return 0;
    case WM_DPICHANGED:
        if (!input.fullscreen) {
            const RECT* rect = (const RECT*)l;
            SetWindowPos(w, NULL, rect->left, rect->top, rect->right - rect->left,
                         rect->bottom - rect->top, SWP_NOACTIVATE | SWP_NOZORDER);
        }
        return 0;
    case WM_SIZE:
        bounds = port_letterbox(LOWORD(l), HIWORD(l));
        InvalidateRect(w, NULL, TRUE);
        return 0;
    case WM_PAINT: {
        PAINTSTRUCT ps;
        HDC dc = BeginPaint(w, &ps);
        paint(dc);
        EndPaint(w, &ps);
        return 0;
    }
    case WM_INPUT:
        if (GET_RAWINPUT_CODE_WPARAM(k) == RIM_INPUT && GetForegroundWindow() == w)
            port_hid_event((HRAWINPUT)l);
        break;
    case WM_INPUT_DEVICE_CHANGE:
        if (k == GIDC_REMOVAL)
            port_hid_clear((HANDLE)l);
        return 0;
    case WM_KILLFOCUS:
        port_hid_clear(NULL);
        port_reset_keys();
        return 0;
    case WM_KEYDOWN:
    case WM_KEYUP:
        if (k == VK_F11 && msg == WM_KEYDOWN && !(l & (1 << 30)))
            resize_window(!input.fullscreen);
        port_press((int)k, msg == WM_KEYDOWN);
        return 0;
    case WM_MOUSEWHEEL:
        input.device = 2;
        input.wheel += (GET_WHEEL_DELTA_WPARAM(k) > 0) - (GET_WHEEL_DELTA_WPARAM(k) < 0);
        return 0;
    case WM_CAPTURECHANGED:
        if (input.mouse & FIRE) {
            input.edge |= RELEASE;
            input.x = input.y = -1;
        }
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
            input.device = ((GetMessageExtraInfo() & 0xFFFFFF80) == 0xFF515780) ? 1 : 2;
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
    if (input.pointer.locked && !view_allowed())
        port_mouse_leave();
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

Box2 port_client_area(void) {
    RECT r = {0};
    GetClientRect(window, &r);
    return (Box2){0, 0, r.right, r.bottom};
}
bool port_open_window(const char* title) {
    desktop_dpi();
    QueryPerformanceFrequency(&frequency);
    HINSTANCE instance = GetModuleHandleW(NULL);
    WNDCLASSW cls = {.style = CS_OWNDC | CS_DBLCLKS,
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
    Box2 opening = port_window_size(GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
    RECT box = {0, 0, opening.w, opening.h};
    AdjustWindowRect(&box, WS_OVERLAPPEDWINDOW, FALSE);
    WCHAR caption[256] = L"Tenon";
    MultiByteToWideChar(CP_UTF8, 0, title, -1, caption, 256);
    window =
        CreateWindowW(cls.lpszClassName, caption, WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT,
                      box.right - box.left, box.bottom - box.top, NULL, NULL, instance, NULL);
    if (!window)
        return false;
    port_hid_register(window);
    ShowWindow(window, SW_SHOWNORMAL);
    if (input.fullscreen)
        resize_window(true);
    return true;
}
bool port_present(void) {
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
void port_close_window(void) {
    port_reset_keys();
    tenon_platform_writing(0, 0, 0, 0);
    DestroyWindow(window);
}
double port_seconds(void) {
    LARGE_INTEGER now;
    if (!frequency.QuadPart)
        QueryPerformanceFrequency(&frequency);
    QueryPerformanceCounter(&now);
    return (double)now.QuadPart / frequency.QuadPart;
}
void port_idle(void) {
    Sleep(1);
}
