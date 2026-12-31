#ifndef TENON_INPUT_BINDINGS_H
#define TENON_INPUT_BINDINGS_H
#include "player.h"

/** Zero inherits the platform mapping. A stored one explicitly unbinds a source. */
typedef struct {
    int keys[128], buttons[8], right;
} KeyBindings;

enum { MODIFIER_SHIFT = 16 };
static inline bool port_bind(KeyBindings* map, const char* source, int mask) {
    static const char* const labels[] = {"PadCross", "PadCircle", "PadSquare", "PadTriangle",
                                         "PadL1",    "PadR1",     "PadL2",     "PadR2"};
    if (!source || mask < 0 || mask > AIM_DOWN)
        return false;
    /** Keep primary confirmation available to an active HUD after action remapping. */
    if (!strcmp(source, "Space") || !strcmp(source, "PadCross"))
        mask |= HUD_ACCEPT;
    const int value = mask + 1;
    const int ch = source[0];
    if (((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) && !source[1])
        map->keys[ch] = value;
    else if (!strcmp(source, "Shift"))
        map->keys[MODIFIER_SHIFT] = value;
    else if (!strcmp(source, "Space"))
        map->keys[' '] = value;
    else if (!strcmp(source, "MouseRight"))
        map->right = value;
    else {
        for (int i = 0; i < 8; ++i) {
            if (strcmp(source, labels[i]) != 0)
                continue;
            map->buttons[i] = value;
            return true;
        }
        return false;
    }
    return true;
}

static inline int port_mouse_mask(const KeyBindings* map, int physical) {
    if (!(physical & GUARD) || !map->right)
        return physical;
    return (physical & ~GUARD) | (map->right - 1);
}

/** Standard gamepad order, also used for DualShock and DualSense raw reports.
 * Keep the cancel gesture available in submenus when Circle is reassigned. */
static inline int port_face(const KeyBindings* map, int i) {
    static const int normal[] = {JUMP, GUARD, FIRE, PAUSE_KEY, 0, DASH, GUARD, FIRE};
    const int override = map ? map->buttons[i] : 0;
    return (override ? override - 1 : normal[i]) | (i == 1 ? BACK_KEY : 0);
}
#endif
