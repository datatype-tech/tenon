#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stddef.h>
#include "desktop.h"
#include "sony.h"

typedef struct {
    HANDLE handle;
    int family;
    SonyPad state;
} Slot;
static Slot slots[8];

void port_hid_register(HWND window) {
    RAWINPUTDEVICE device = {1, 5, RIDEV_DEVNOTIFY, window};
    RegisterRawInputDevices(&device, 1, sizeof(device));
}
void port_hid_clear(HANDLE handle) {
    for (unsigned i = 0; i < 8; ++i)
        if (!handle || slots[i].handle == handle)
            slots[i] = (Slot){0};
    if (input.device == 3)
        input.device = 0;
}

static Slot* slot(HANDLE handle) {
    Slot* free_slot = NULL;
    for (unsigned i = 0; i < 8; ++i) {
        if (slots[i].handle == handle)
            return &slots[i];
        if (!slots[i].handle)
            free_slot = &slots[i];
    }
    if (!free_slot)
        return NULL;
    RID_DEVICE_INFO info = {.cbSize = sizeof(info)};
    UINT size = sizeof(info);
    if (GetRawInputDeviceInfoW(handle, RIDI_DEVICEINFO, &info, &size) == (UINT)-1 ||
        info.dwType != RIM_TYPEHID)
        return NULL;
    free_slot->family = sony_family(info.hid.dwVendorId, info.hid.dwProductId);
    free_slot->handle = handle;
    return free_slot;
}

void port_hid_event(HRAWINPUT ref) {
    union {
        RAWINPUT input;
        uint8_t bytes[4096];
    } packet;
    UINT size = sizeof(packet);
    UINT read = GetRawInputData(ref, RID_INPUT, &packet, &size, sizeof(RAWINPUTHEADER));
    if (read <= sizeof(packet) && read >= offsetof(RAWINPUT, data.mouse) + sizeof(RAWMOUSE) &&
        packet.input.header.dwType == RIM_TYPEMOUSE && input.pointer.locked) {
        const RAWMOUSE* m = &packet.input.data.mouse;
        if (!(m->usFlags & MOUSE_MOVE_ABSOLUTE)) {
            Box2 bounds = port_client_area();
            relative_move(&input.pointer, m->lLastX, m->lLastY, bounds.w, bounds.h);
            input.device = 2;
        }
        return;
    }
    size_t offset = offsetof(RAWINPUT, data.hid.bRawData);
    if (read > sizeof(packet) || read <= offset || packet.input.header.dwType != RIM_TYPEHID)
        return;
    const RAWHID* hid = &packet.input.data.hid;
    const unsigned n = hid->dwSizeHid;
    if (!n || hid->dwCount > (read - offset) / n)
        return;
    Slot* s = slot(packet.input.header.hDevice);
    if (!s || !s->family)
        return;
    for (unsigned i = 0; i < hid->dwCount; ++i) {
        SonyPad state;
        if (sony_buttons(&state, s->family, packet.bytes + offset + n * i, n, input.orbit,
                         &input.bindings)) {
            input.edge |= state.keys & ~s->state.keys;
            s->state = state;
        }
    }
}

int port_hid_pad(void) {
    int keys = 0;
    for (unsigned i = 0; i < 8; ++i) {
        SonyPad state = slots[i].state;
        if (!state.keys && abs(state.move) <= 5242 && abs(state.aim) <= 5570 &&
            (!input.dual || (abs(state.turn) <= 5570 && abs(state.forward) <= 5570)))
            continue;
        keys |= state.keys;
        input.device = 3;
        if (abs(state.move) > abs(input.move))
            input.move = state.move;
        if (input.dual && abs(state.forward) > abs(input.forward))
            input.forward = state.forward;
        if (input.dual && abs(state.turn) > abs(input.turn))
            input.turn = state.turn;
        if (abs(state.aim) > abs(input.aim))
            input.aim = state.aim;
    }
    return keys;
}
