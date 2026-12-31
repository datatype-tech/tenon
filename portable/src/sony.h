#ifndef TENON_SONY_PAD_H
#define TENON_SONY_PAD_H
#include "bindings.h"

/** Input reports use the standard PlayStation hat order (clockwise from up).
 * Only consume buttons and axes. No feature reports or output/rumble writes. */
typedef struct {
    int keys, move, aim, forward, turn;
} SonyPad;

static inline int sony_family(unsigned vendor, unsigned product) {
    if (vendor != 0x054c)
        return 0;
    switch (product) {
    case 0x05c4: /** DualShock 4 */
    case 0x09cc:
    case 0x0ba0:
        return 4;
    case 0x0ce6: /** DualSense */
    case 0x0df2: /** Edge */
        return 5;
    default:
        return 0;
    }
}

static inline bool sony_buttons(SonyPad* out, int family, const uint8_t* bytes, size_t size,
                                bool orbit, const KeyBindings* map) {
    if (!out || !bytes || size < 10 || (family != 4 && family != 5))
        return false;
    const unsigned report = bytes[0];
    unsigned header = 1;
    bool extended = false;
    if (report == 1) {
        /** Basic Bluetooth mode uses the short DS4 layout on both generations. */
        extended = family == 5 && size != 10 && size != 78;
    } else if (family == 4 && report == 0x11)
        header = 3;
    else if (family == 5 && report == 0x31) {
        header = 2;
        extended = true;
    } else
        return false;
    if (size < header + (extended ? 11 : 9))
        return false;
    const uint8_t* p = bytes + header;
    unsigned front = p[extended ? 7 : 4], top = p[extended ? 8 : 5];
    unsigned lt = p[extended ? 4 : 7], rt = p[extended ? 5 : 8];
    static const int hat[] = {UP_KEY,   UP_KEY | RIGHT_KEY,  RIGHT_KEY, RIGHT_KEY | DOWN_KEY,
                              DOWN_KEY, DOWN_KEY | LEFT_KEY, LEFT_KEY,  LEFT_KEY | UP_KEY,
                              0};
    int k = (front & 15) < 9 ? hat[front & 15] : 0;
    if (orbit && (k & UP_KEY))
        k |= AIM_UP;
    if (orbit && (k & DOWN_KEY))
        k |= AIM_DOWN;
    if (front & 0x20)
        k |= port_face(map, 0);
    if (front & 0x40)
        k |= port_face(map, 1);
    if (front & 0x80)
        k |= port_face(map, 3);
    if (front & 0x10)
        k |= port_face(map, 2);
    if (rt > 51 || (top & 8))
        k |= port_face(map, 7);
    if (lt > 51 || (top & 4))
        k |= port_face(map, 6);
    if (top & 1)
        k |= port_face(map, 4);
    if (top & 2)
        k |= port_face(map, 5);
    if (top & 16)
        k |= SETTINGS;
    if (top & 32)
        k |= (top & 1) ? PICTURE_KEY : ACCEPT;
    const int move = p[0] * 257 - 32768;
    const int aim = 32767 - p[3] * 257;
    if (move < -15000)
        k |= SLIDE_LEFT;
    if (move > 15000)
        k |= SLIDE_RIGHT;
    if (p[1] < 91)
        k |= UP_KEY;
    if (p[1] > 164)
        k |= DOWN_KEY;
    *out = (SonyPad){k, move, aim, 32767 - p[1] * 257, p[2] * 257 - 32768};
    return true;
}

static inline bool sony_decode(SonyPad* out, int family, const uint8_t* bytes, size_t size,
                               bool orbit) {
    return sony_buttons(out, family, bytes, size, orbit, NULL);
}
#endif
