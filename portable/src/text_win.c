#define WIN32_LEAN_AND_MEAN
#define UNICODE
#include <windows.h>
#include <imm.h>
#include "desktop.h"
#include "text_events.h"
HWND port_ime_window(Box2* area);
void port_reset_keys(void);
static WCHAR lead_surrogate;
static bool ime;
static void post_wide(int code, const WCHAR* w, int count, int mark) {
    char value[3 * TEXT_CAP + 1];
    if (count <= 0 || !w) {
        if (code == TEXT_PREEDIT)
            text_post(code, NULL, 0);
        return;
    }
    if (count > TEXT_CAP)
        count = TEXT_CAP;
    if (IS_HIGH_SURROGATE(w[count - 1]))
        count--;
    int n = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, w, count, value, sizeof(value) - 1,
                                NULL, NULL);
    if (n <= 0)
        return;
    value[n] = 0;
    int at = mark;
    for (int i = 0; i < count && i < mark; ++i)
        if (IS_LOW_SURROGATE(w[i]))
            at--;
    text_post(code, value, at);
}
int32_t tenon_platform_writing(int32_t mode, double x, double y, double h) {
    Box2 area;
    HWND w = port_ime_window(&area);
    if (mode == 0) {
        if (w && text_active()) {
            HIMC context = ImmGetContext(w);
            if (context) {
                ImmNotifyIME(context, NI_COMPOSITIONSTR, CPS_CANCEL, 0);
                ImmReleaseContext(w, context);
            }
        }
        text_reset(false);
        return 1;
    }
    if (!w || (mode != 1 && (mode != 2 || !text_active())) ||
        !(x >= 0 && x <= 1 && y >= 0 && y <= 1 && h > 0 && h <= 1))
        return 0;
    if (mode == 1) {
        ime = false;
        lead_surrogate = 0;
        port_reset_keys();
        text_reset(true);
    }
    HIMC context = ImmGetContext(w);
    if (context) {
        POINT p = {area.x + (int)(x * area.w), area.y + (int)(y * area.h)};
        COMPOSITIONFORM line = {.dwStyle = CFS_POINT, .ptCurrentPos = p};
        ImmSetCompositionWindow(context, &line);
        p.y += 1 + (int)(h * area.h);
        CANDIDATEFORM menu = {.dwStyle = CFS_CANDIDATEPOS, .ptCurrentPos = p};
        ImmSetCandidateWindow(context, &menu);
        ImmReleaseContext(w, context);
    }
    return 1;
}
int32_t tenon_platform_clipboard(int32_t copy, const char* s) {
    if (!copy)
        return 1;
    Box2 area;
    HWND w = port_ime_window(&area);
    if (!w || !text_active() || !s || !*s || !OpenClipboard(w))
        return 0;
    HGLOBAL item = GlobalAlloc(GMEM_MOVEABLE, (TEXT_CAP + 1) * sizeof(WCHAR));
    WCHAR* out = item ? GlobalLock(item) : NULL;
    int n = out ? MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s, -1, out, TEXT_CAP + 1) : 0;
    if (out)
        GlobalUnlock(item);
    bool ok = n && EmptyClipboard() && SetClipboardData(CF_UNICODETEXT, item);
    if (!ok && item)
        GlobalFree(item);
    CloseClipboard();
    return ok;
}
static void paste(HWND w) {
    if (!OpenClipboard(w))
        return;
    HANDLE item = GetClipboardData(CF_UNICODETEXT);
    const WCHAR* src = item ? GlobalLock(item) : NULL;
    if (src) {
        size_t cap = GlobalSize(item) / sizeof(WCHAR);
        int n = 0;
        while ((size_t)n < cap && n < TEXT_CAP && src[n])
            ++n;
        post_wide(TEXT_COMMIT, src, n, -1);
        GlobalUnlock(item);
    }
    CloseClipboard();
}
static int key(HWND w, WPARAM k, LPARAM flags) {
    bool shift = GetKeyState(VK_SHIFT) < 0;
    bool ctrl = GetKeyState(VK_CONTROL) < 0 && GetKeyState(VK_MENU) >= 0;
    int mask = (shift ? TEXT_SHIFT : 0) | (ctrl ? TEXT_CTRL : 0);
    switch (k) {
    case VK_LEFT:
        return TEXT_LEFT | mask;
    case VK_RIGHT:
        return TEXT_RIGHT | mask;
    case VK_HOME:
        return TEXT_HOME | mask;
    case VK_END:
        return TEXT_END | mask;
    case VK_UP:
        return TEXT_UP;
    case VK_DOWN:
        return TEXT_DOWN;
    case VK_TAB:
        return shift ? TEXT_UP : TEXT_DOWN;
    case VK_BACK:
        return TEXT_BACKSPACE | mask;
    case VK_DELETE:
        return TEXT_DELETE | mask;
    }
    if (flags & (1 << 30))
        return 0;
    if (k == VK_ESCAPE)
        return TEXT_CANCEL;
    if (k == VK_RETURN)
        return TEXT_ACCEPT;
    if (ctrl)
        switch (k) {
        case 'A':
            return TEXT_ALL;
        case 'C':
            return TEXT_COPY;
        case 'X':
            return TEXT_CUT;
        case 'V':
            paste(w);
            break;
        case 'Z':
            return shift ? TEXT_REDO : TEXT_UNDO;
        case 'Y':
            return TEXT_REDO;
        }
    return 0;
}
bool port_text(HWND w, UINT msg, WPARAM k, LPARAM l) {
    if (!text_active())
        return false;
    switch (msg) {
    case WM_KEYDOWN:
        if (!ime)
            text_post(key(w, k, l), NULL, -1);
        return true;
    case WM_CHAR: {
        WCHAR value = (WCHAR)k;
        if (IS_HIGH_SURROGATE(value)) {
            lead_surrogate = value;
            return true;
        }
        WCHAR pair[2] = {lead_surrogate, value};
        lead_surrogate = 0;
        bool two = IS_LOW_SURROGATE(value) && pair[0];
        if (k >= 32 && k != 127)
            post_wide(TEXT_COMMIT, pair + !two, 1 + two, -1);
        return true;
    }
    case WM_IME_STARTCOMPOSITION:
        ime = true;
        return true;
    case WM_IME_COMPOSITION: {
        HIMC context = ImmGetContext(w);
        if (!context)
            return false;
        WCHAR text[TEXT_CAP];
        int result = (l & GCS_RESULTSTR) != 0;
        if (result || (l & GCS_COMPSTR)) {
            LONG n = ImmGetCompositionStringW(context, result ? GCS_RESULTSTR : GCS_COMPSTR, text,
                                              sizeof(text));
            LONG at = ImmGetCompositionStringW(context, GCS_CURSORPOS, NULL, 0);
            if (n >= 0 && n <= (LONG)sizeof(text))
                post_wide(result ? TEXT_COMMIT : TEXT_PREEDIT, text, n / 2, result ? -1 : at);
        }
        ImmReleaseContext(w, context);
        return true;
    }
    case WM_KILLFOCUS:
    case WM_IME_ENDCOMPOSITION:
        ime = false;
        lead_surrogate = 0;
        text_post(TEXT_PREEDIT, NULL, 0);
        return msg == WM_IME_ENDCOMPOSITION;
    }
    return false;
}
