/** Exercise the Windows timer with an in-memory motor sink, even on Wine. */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <xinput.h>
#include "desktop.h"
#include <stdio.h>

Input input;
static LONG volatile value, writes;
static HANDLE stopped;

static DWORD motor_sink(DWORD pad, XINPUT_VIBRATION* request) {
    if (pad != 2)
        return ERROR_DEVICE_NOT_CONNECTED;
    LONG levels = MAKELONG(request->wLeftMotorSpeed, request->wRightMotorSpeed);
    InterlockedExchange(&value, levels);
    InterlockedIncrement(&writes);
    if (!levels)
        SetEvent(stopped);
    return ERROR_SUCCESS;
}

#define XInputSetState motor_sink
#define GetForegroundWindow() ((HWND)1)
#include "../../portable/src/rumble_win.c"

#define CHECK(test) if (!(test)) { printf("line %d\n", __LINE__); return 1; }

int main(void) {
    stopped = CreateEventW(NULL, TRUE, FALSE, NULL);
    CHECK(stopped);
    input.device = 4;
    CHECK(!tenon_platform_rumble(1, 1, 60));
    port_rumble_route((HWND)1, 2);
    CHECK(!tenon_platform_rumble(10, 20, 1001));
    CHECK(!tenon_platform_rumble(-1, 20, 120));
    CHECK(!writes);
    CHECK(tenon_platform_rumble(100, 200, 35) && value == MAKELONG(100, 200));
    CHECK(WaitForSingleObject(stopped, 2000) == WAIT_OBJECT_0 && !value);
    CHECK(tenon_platform_rumble(10, 22, 150));
    CHECK(tenon_platform_rumble(35, 12, 1000));
    Sleep(200);
    CHECK(value == MAKELONG(35, 12));
    port_rumble_route(NULL, XUSER_MAX_COUNT);
    CHECK(!value && !tenon_platform_rumble(1, 2, 30));
    port_rumble_route((HWND)1, 2);
    input.device = 3;
    CHECK(!tenon_platform_rumble(1, 2, 30));
    input.device = 4;
    SetEnvironmentVariableW(L"TENON_RUMBLE", L"0");
    CHECK(!tenon_platform_rumble(1, 2, 30));
    CloseHandle(stopped);
    return 0;
}
