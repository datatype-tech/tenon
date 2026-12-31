#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>
#include "desktop.h"
#include "platform.h"

/** XInput has no duration parameter. Use a one-shot timer rather than the
 * next frame so a slow render or a suspended Bid statement cannot prolong
 * a pulse. The callback only owns its controller index. */
static DWORD selected = XUSER_MAX_COUNT;
static HWND owner;
static HANDLE deadline;

static VOID CALLBACK quiet(PVOID data, BOOLEAN expired) {
    (void)expired;
    XINPUT_VIBRATION zero = {0};
    XInputSetState((DWORD)(UINT_PTR)data, &zero);
}

static void cancel(void) {
    if (deadline) {
        /** Join any running callback before replacing a pulse on this pad. */
        DeleteTimerQueueTimer(NULL, deadline, INVALID_HANDLE_VALUE);
        deadline = NULL;
        quiet((PVOID)(UINT_PTR)selected, FALSE);
    }
}

void port_rumble_route(HWND window, DWORD index) {
    if (selected != index || window != owner)
        cancel();
    owner = window;
    selected = index;
}

int32_t tenon_platform_rumble(int32_t low, int32_t high, int32_t ms) {
    if ((unsigned)low > 65535 || (unsigned)high > 65535 || (unsigned)ms > 1000)
        return 0;
    cancel();
    if (!ms || (!low && !high))
        return 1;
    if (!owner || selected >= XUSER_MAX_COUNT || input.device != 4 ||
        GetForegroundWindow() != owner)
        return 0;
    WCHAR option[2];
    if (GetEnvironmentVariableW(L"TENON_RUMBLE", option, 2) == 1 && option[0] == L'0')
        return 0;
    XINPUT_VIBRATION pulse = {(WORD)low, (WORD)high};
    if (XInputSetState(selected, &pulse) != ERROR_SUCCESS)
        return 0;
    PVOID target = (PVOID)(UINT_PTR)selected;
    HANDLE handle;
    if (!CreateTimerQueueTimer(&handle, NULL, quiet, target, ms, 0, WT_EXECUTEONLYONCE)) {
        quiet(target, FALSE);
        return 0;
    }
    deadline = handle;
    return 1;
}
