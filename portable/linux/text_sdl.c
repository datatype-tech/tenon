#include "text_sdl.h"

int32_t tenon_platform_writing(int32_t mode, double x, double y, double h) {
    SDL_Rect area = {0};
    SDL_Window* w = text_viewport(&area);
    if (mode == 0) {
        if (w && text_active())
            SDL_StopTextInput(w);
        text_reset(false);
        return 1;
    }
    if (!w || (mode != 1 && (mode != 2 || !text_active())) ||
        !(x >= 0 && x <= 1 && y >= 0 && y <= 1 && h > 0 && h <= 1))
        return 0;
    SDL_Rect rect = {area.x + (int)(x * area.w), area.y + (int)(y * area.h), 1,
                     1 + (int)(h * area.h)};
    SDL_SetTextInputArea(w, &rect, 0);
    if (mode == 1)
        text_reset(SDL_StartTextInput(w));
    return text_active();
}

int32_t tenon_platform_clipboard(int32_t copy, const char* selection) {
    return !copy || (text_active() && selection && *selection && SDL_SetClipboardText(selection));
}

static int key(const SDL_KeyboardEvent* e) {
    unsigned mod = e->mod;
    bool ctrl = (mod & (SDL_KMOD_CTRL | SDL_KMOD_GUI)) && !(mod & SDL_KMOD_ALT);
    int flags = (mod & SDL_KMOD_SHIFT ? TEXT_SHIFT : 0) | (ctrl ? TEXT_CTRL : 0);
    switch (e->scancode) {
    case SDL_SCANCODE_LEFT:
        return TEXT_LEFT | flags;
    case SDL_SCANCODE_RIGHT:
        return TEXT_RIGHT | flags;
    case SDL_SCANCODE_HOME:
        return TEXT_HOME | flags;
    case SDL_SCANCODE_END:
        return TEXT_END | flags;
    case SDL_SCANCODE_UP:
        return TEXT_UP;
    case SDL_SCANCODE_DOWN:
        return TEXT_DOWN;
    case SDL_SCANCODE_TAB:
        return flags & TEXT_SHIFT ? TEXT_UP : TEXT_DOWN;
    case SDL_SCANCODE_BACKSPACE:
        return TEXT_BACKSPACE | flags;
    case SDL_SCANCODE_DELETE:
        return TEXT_DELETE | flags;
    case SDL_SCANCODE_ESCAPE:
        return e->repeat ? 0 : TEXT_CANCEL;
    case SDL_SCANCODE_RETURN:
    case SDL_SCANCODE_KP_ENTER:
        return e->repeat ? 0 : TEXT_ACCEPT;
    default:
        break;
    }
    if (ctrl && !e->repeat)
        switch (e->scancode) {
        case SDL_SCANCODE_A:
            return TEXT_ALL;
        case SDL_SCANCODE_C:
            return TEXT_COPY;
        case SDL_SCANCODE_X:
            return TEXT_CUT;
        case SDL_SCANCODE_Z:
            return flags & TEXT_SHIFT ? TEXT_REDO : TEXT_UNDO;
        case SDL_SCANCODE_Y:
            return TEXT_REDO;
        case SDL_SCANCODE_V: {
            char* value = SDL_GetClipboardText();
            if (value && *value)
                text_post(TEXT_COMMIT, value, -1);
            SDL_free(value);
            break;
        }
        default:
            break;
        }
    return 0;
}

bool text_event(const SDL_Event* e) {
    if (!text_active())
        return false;
    switch (e->type) {
    case SDL_EVENT_TEXT_INPUT:
        text_post(TEXT_COMMIT, e->text.text, -1);
        return true;
    case SDL_EVENT_TEXT_EDITING:
        text_post(TEXT_PREEDIT, e->edit.text, e->edit.start);
        return true;
    case SDL_EVENT_KEY_DOWN:
        if (!text_composing())
            text_post(key(&e->key), NULL, -1);
        return true;
    case SDL_EVENT_WINDOW_FOCUS_LOST:
        text_post(TEXT_PREEDIT, "", 0);
        break;
    }
    return false;
}
