#define UNICODE
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdio.h>
#include "desktop.h"
#include "text_events.h"

static HWND app;
bool port_text(HWND w, UINT message, WPARAM code, LPARAM l);
HWND port_ime_window(Box2* box) {
    *box = (Box2){10, 10, 400, 240};
    return app;
}
void port_reset_keys(void) {
}

#define CHECK(x)                                                                                   \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "IME %d: %s\n", __LINE__, #x);                                         \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)
int main(void) {
    app = CreateWindowW(L"STATIC", L"Tenon test", WS_OVERLAPPEDWINDOW, 0, 0, 420, 260, NULL, NULL,
                        NULL, NULL);
    CHECK(app && !port_text(app, WM_KEYDOWN, 'W', 0));
    CHECK(tenon_platform_writing(1, .4, .6, .07) && tenon_platform_writing(2, .5, .6, .07));
    CHECK(port_text(app, WM_KEYDOWN, 'W', 0) && !tenon_platform_edit());
    CHECK(port_text(app, WM_IME_STARTCOMPOSITION, 0, 0));
    CHECK(port_text(app, WM_KEYDOWN, VK_RETURN, 0) && !tenon_platform_edit());
    CHECK(port_text(app, WM_IME_ENDCOMPOSITION, 0, 0) && tenon_platform_edit() == TEXT_PREEDIT);
    CHECK(port_text(app, WM_CHAR, 0xd83c, 0) && port_text(app, WM_CHAR, 0xdf0a, 0));
    CHECK(tenon_platform_edit() == TEXT_COMMIT && tenon_platform_scalar() == 0x1f30a);
    CHECK(!tenon_platform_scalar());
    CHECK(port_text(app, WM_CHAR, 0x6c34, 0));
    CHECK(tenon_platform_edit() == TEXT_COMMIT && tenon_platform_scalar() == 0x6c34);
    CHECK(tenon_platform_clipboard(1, "水🌊"));
    BYTE state[256] = {0};
    state[VK_CONTROL] = 0x80;
    state[VK_SHIFT] = 0x80;
    CHECK(SetKeyboardState(state));
    CHECK(port_text(app, WM_KEYDOWN, 'V', 0));
    CHECK(tenon_platform_edit() == TEXT_COMMIT && tenon_platform_scalar() == 0x6c34);
    CHECK(tenon_platform_scalar() == 0x1f30a && !tenon_platform_scalar());
    CHECK(port_text(app, WM_KEYDOWN, VK_LEFT, 1 << 30));
    CHECK(tenon_platform_edit() == (TEXT_LEFT | TEXT_CTRL | TEXT_SHIFT));
    CHECK(port_text(app, WM_KEYDOWN, 'Z', 0) && tenon_platform_edit() == TEXT_REDO);
    CHECK(port_text(app, WM_KEYDOWN, VK_RETURN, 0) && tenon_platform_edit() == TEXT_ACCEPT);
    CHECK(port_text(app, WM_KEYDOWN, VK_ESCAPE, 0) && tenon_platform_edit() == TEXT_CANCEL);
    CHECK(tenon_platform_writing(0, 0, 0, 0) && !port_text(app, WM_KEYDOWN, VK_BACK, 0));
    DestroyWindow(app);
    puts("UTF-16, selection, paste, focus and IME keys passed");
    return 0;
}
