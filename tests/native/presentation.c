#define _POSIX_C_SOURCE 200809L
#include "platform.h"
#include "compute_fixture.h"
#include "render/vulkan/present.h"
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <string.h>
#include <time.h>

enum { W = 256, H = 128 };
static uint8_t film[H][W][3];
static const char* title = "Tenon Vulkan pixel check";

static Window locate(Display* display) {
    Window root, parent, *windows, selected = 0;
    unsigned count;
    if (!XQueryTree(display, DefaultRootWindow(display), &root, &parent, &windows, &count))
        return 0;
    for (unsigned i = 0; i < count; ++i) {
        char* name = NULL;
        if (XFetchName(display, windows[i], &name)) {
            if (!strcmp(name, title))
                selected = windows[i];
            XFree(name);
        }
    }
    XFree(windows);
    return selected;
}

static bool check(Display* d, Window window, int width, int height, int red) {
    struct timespec interval = {.tv_nsec = 10000000};
    for (unsigned attempt = 0; attempt < 100; ++attempt) {
        if (tenon_platform_poll() != 1 || !present_pixels(&film[0][0][0], false))
            return false;
        nanosleep(&interval, NULL);
        XWindowAttributes attrs;
        if (!XGetWindowAttributes(d, window, &attrs) || attrs.width != width ||
            attrs.height != height)
            continue;
        XImage* img = XGetImage(d, window, 0, 0, width, height, AllPlanes, ZPixmap);
        if (!img)
            return false;
        unsigned left = XGetPixel(img, width * 3 / 8, height / 2) & 0xffffff;
        unsigned right = XGetPixel(img, width * 5 / 8, height / 2) & 0xffffff;
        unsigned corner = XGetPixel(img, 0, 0) & 0xffffff;
        XDestroyImage(img);
        unsigned color = ((unsigned)red << 16) | 0x2277;
        if (left == color && right == 0x1854db && corner == (width == 2 * height ? color : 0))
            return true;
        if (attempt == 99)
            fprintf(stderr, "Window %dx%d returned %06x, %06x, %06x\n", width, height, left, right,
                    corner);
    }
    return false;
}

static bool wait_pixel(Display* d, Window window, unsigned rgb) {
    struct timespec interval = {.tv_nsec = 10000000};
    for (unsigned i = 0; i < 100; ++i) {
        XImage* image = XGetImage(d, window, W / 4, H / 2, 1, 1, AllPlanes, ZPixmap);
        if (!image)
            return false;
        unsigned result = XGetPixel(image, 0, 0) & 0xffffff;
        XDestroyImage(image);
        if (result == rgb)
            return true;
        nanosleep(&interval, NULL);
    }
    return false;
}

/** Read the retained transfer source after presentation and check every RGB pixel. */
static bool archived(Gpu* g, Surface* output, unsigned pass) {
    if (!surface_readback(g, output, 4))
        return false;
    const uint8_t* rgba = output->staging.mapped;
    for (size_t i = 0; i < W * H; ++i)
        if (rgba[4 * i] != 0xa9 || rgba[4 * i + 1] != 0x43 || rgba[4 * i + 2] != 0x31 + pass)
            return false;
    return true;
}

/** Check the actual presentation of a compute-written image and its sampled input in sequence. */
static bool direct(Gpu* g, Display* d, Window window) {
    Test t = {0};
    Surface images[2] = {0};
    VkFormat format = VK_FORMAT_R8G8B8A8_UNORM;
    bool ok = surface_create(&g->d, images, format, 4, false, W, H) &&
              surface_create(&g->d, images + 1, format, 0, true, W, H) &&
              !images[1].staging.mapped && prepare(g->d.device, &t, images, 2, 1);
    for (unsigned pass = 0; ok && pass < 3; ++pass) {
        uint8_t* rgba = images[0].staging.mapped;
        for (size_t i = 0; i < W * H; ++i) {
            rgba[4 * i] = 0x31 + pass;
            rgba[4 * i + 1] = 0x43;
            rgba[4 * i + 2] = 0xa9;
            rgba[4 * i + 3] = 0xff;
        }
        if (!commands_begin(g) || !surface_upload(g, images)) {
            ok = false;
            break;
        }
        surface_target(g, images + 1);
        dispatch(g, &t, W / 8, H / 8);
        ok = present_generated(g, images + 1, pass != 0) &&
             wait_pixel(d, window, pass ? 0xa94331 + pass : 0x962277) &&
             (pass ? archived(g, images + 1, pass) : !images[1].staging.mapped) &&
             present_sampled(g, images) && wait_pixel(d, window, 0x3143a9 + (pass << 16));
    }
    vkDeviceWaitIdle(g->d.device);
    release(g->d.device, &t);
    surface_free(&g->d, images + 1);
    surface_free(&g->d, images);
    return ok;
}

static bool exercise(Gpu* g) {
    VkCommandPoolCreateInfo pool = {.sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
                                    .queueFamilyIndex = g->d.family};
    if (!VK_OK(vkCreateCommandPool(g->d.device, &pool, NULL, &g->pool)))
        return false;
    VkCommandBufferAllocateInfo info = {.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
                                        .commandPool = g->pool,
                                        .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY,
                                        .commandBufferCount = 1};
    if (!VK_OK(vkAllocateCommandBuffers(g->d.device, &info, &g->cmd)) || !present_attach(g))
        return false;
    Display* display = XOpenDisplay(NULL);
    if (!display)
        return false;
    Window window = locate(display);
    bool ok = window != 0;
    const int sizes[][2] = {{W, H}, {W, W}, {W * 2, H}, {W, H}};
    for (unsigned i = 0; i < 4 && ok; ++i) {
        uint8_t r = 210 - 20 * i;
        for (int y = 0; y < H; ++y) {
            for (int x = 0; x < W; ++x) {
                film[y][x][0] = x < W / 2 ? r : 0x18;
                film[y][x][1] = x < W / 2 ? 0x22 : 0x54;
                film[y][x][2] = x < W / 2 ? 0x77 : 0xdb;
            }
        }
        ok = tenon_platform_resize(sizes[i][0], sizes[i][1]) &&
             check(display, window, sizes[i][0], sizes[i][1], r);
    }
    if (ok) {
        XUnmapWindow(display, window);
        XSync(display, False);
        for (int i = 0; i < 3 && ok; ++i)
            ok = tenon_platform_poll() == 1 && present_pixels(&film[0][0][0], true);
        XMapWindow(display, window);
        XSync(display, False);
        ok = ok && check(display, window, W, H, 150);
    }
    ok = ok && direct(g, display, window);
    XCloseDisplay(display);
    return ok;
}

int main(void) {
    if (tenon_platform_vulkan(W, H, title, 4))
        return 1;
    for (int i = 0; i < 2; ++i) {
        if (!tenon_platform_vulkan(W, H, title, i ? 0 : 3))
            return 1;
        Gpu g = {0};
        int started = rt_device_open(&g.d, -1, false, true, 0);
        if (started != 1) {
            tenon_platform_close();
            return started == 0 ? 77 : 1;
        }
        bool ok = exercise(&g);
        if (i)
            tenon_platform_close();
        present_detach(&g);
        vkDestroyCommandPool(g.d.device, g.pool, NULL);
        rt_device_close(&g.d);
        if (!i)
            tenon_platform_close();
        if (!ok)
            return 1;
    }
    return 0;
}
