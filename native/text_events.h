#ifndef TENON_TEXT_EVENTS_H
#define TENON_TEXT_EVENTS_H

#include "platform.h"
#include <stdbool.h>

/** Shared with engine/ui/field.bid and portable/web/text.js. */
enum {
    TEXT_COMMIT = 1,
    TEXT_PREEDIT,
    TEXT_LEFT,
    TEXT_RIGHT,
    TEXT_HOME,
    TEXT_END,
    TEXT_BACKSPACE,
    TEXT_DELETE,
    TEXT_ALL,
    TEXT_COPY,
    TEXT_CUT,
    TEXT_UNDO,
    TEXT_REDO,
    TEXT_ACCEPT,
    TEXT_CANCEL,
    TEXT_UP,
    TEXT_DOWN,
    TEXT_REMOVE,
    TEXT_SHIFT = 256,
    TEXT_CTRL = 512,
    TEXT_CAP = 4096
};
bool text_active(void);
bool text_composing(void);
void text_reset(bool active);
void text_post(int code, const char* utf8, int mark);
#endif
