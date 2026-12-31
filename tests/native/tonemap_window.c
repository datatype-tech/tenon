#define _POSIX_C_SOURCE 200809L
#include "platform.h"
#include "platform/input.h"
#include "screen.h"
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <string.h>
#include <time.h>

static Window locate(Display* d, const char* title) {
    Window root, parent, *windows, selected = 0;
    unsigned count;
    if (!XQueryTree(d, DefaultRootWindow(d), &root, &parent, &windows, &count))
        return 0;
    for (unsigned i = 0; i < count; ++i) {
        char* name = NULL;
        if (XFetchName(d, windows[i], &name)) {
            if (!strcmp(name, title))
                selected = windows[i];
            XFree(name);
        }
    }
    XFree(windows);
    return selected;
}

static bool color(Display* d, Window w, unsigned expected) {
    struct timespec interval = {.tv_nsec = 10000000};
    for (int i = 0; i < 100; ++i) {
        XImage* image = XGetImage(d, w, 2, 24, 1, 1, AllPlanes, ZPixmap);
        if (!image)
            return false;
        unsigned pixel = XGetPixel(image, 0, 0) & 0xffffff;
        XDestroyImage(image);
        if (pixel == expected)
            return true;
        nanosleep(&interval, NULL);
    }
    return false;
}

/** Force a redraw and check X11 pixels. An untouched host window buffer would be black. */
bool check_window(int64_t id, const char* title) {
    Display* d = XOpenDisplay(NULL);
    if (!d)
        return false;
    Window w = locate(d, title);
    bool ok = w && tenon_screen_effects(id, 1, 0, 0) &&
              tenon_platform_present_device(id, 0, 0) == 2 && tenon_screen_effects(id, 0, 0, 0) &&
              tenon_platform_present_device(id, 1, 0) == 2 &&
              tenon_platform_present_device(id, 0, 0) == 1 && color(d, w, 0x00ff00);
    if (ok) {
        XClearWindow(d, w);
        XSync(d, False);
        ok = window_refresh(false) && color(d, w, 0x00ff00);
    }
    XCloseDisplay(d);
    return ok;
}

/** Repainting and appending to the same frame must retain the overlay without a host copy. */
bool check_hud_window(int64_t id, const char* title) {
    Display* d = XOpenDisplay(NULL);
    if (!d)
        return false;
    Window w = locate(d, title);
    bool ok = w && tenon_screen_fill(id, 0, 20, 6, 26, 0xef1234, 255) &&
              tenon_platform_present_device(id, 0, 0) == 1 && color(d, w, 0xef1234);
    if (ok) {
        XClearWindow(d, w);
        XSync(d, False);
        ok = window_refresh(false) && color(d, w, 0xef1234) &&
             tenon_screen_fill(id, 0, 20, 6, 26, 0x00ff00, 255) &&
             tenon_platform_present_device(id, 0, 0) == 1 && color(d, w, 0x00ff00);
    }
    XCloseDisplay(d);
    return ok;
}
