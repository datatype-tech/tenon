#include "gl_device.h"
#include <limits.h>
#define DEFINE(upper, name) PFNGL##upper##PROC gl##name;
TENON_GL(DEFINE)
#undef DEFINE

static bool extensions(void) {
#define LOAD(upper, name)                                                                          \
    do {                                                                                           \
        PROC addr = wglGetProcAddress("gl" #name);                                                 \
        if ((uintptr_t)addr <= 3 || (uintptr_t)addr == UINTPTR_MAX)                                \
            return false;                                                                          \
        memcpy(&gl##name, &addr, sizeof(addr));                                                    \
    } while (0);
    TENON_GL(LOAD)
#undef LOAD
    return true;
}
void port_gl_shutdown(void) {
    if (graphics.context) {
        wglMakeCurrent(NULL, NULL);
        wglDeleteContext(graphics.context);
    }
    if (graphics.dc)
        ReleaseDC(graphics.window, graphics.dc);
    graphics = (Graphics){0};
    screen.hardware = false;
}
bool port_gl_start(HWND window) {
    PIXELFORMATDESCRIPTOR pfd = {.nSize = sizeof(pfd),
                                 .nVersion = 1,
                                 .dwFlags =
                                     PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER,
                                 .iPixelType = PFD_TYPE_RGBA,
                                 .cColorBits = 32,
                                 .cDepthBits = 24,
                                 .iLayerType = PFD_MAIN_PLANE};
    graphics.window = window;
    HDC dc = graphics.dc = GetDC(window);
    int format = ChoosePixelFormat(dc, &pfd);
    if (format && SetPixelFormat(dc, format, &pfd)) {
        graphics.context = wglCreateContext(dc);
        if (graphics.context && wglMakeCurrent(dc, graphics.context) && extensions() &&
            port_gl_pipeline()) {
            screen.hardware = true;
            fprintf(stdout, "Tenon | OpenGL %s | %s\n", glGetString(GL_VERSION),
                    glGetString(GL_RENDERER));
            return true;
        }
    }
    port_gl_shutdown();
    return false;
}

Box2 port_bounds(void) {
    RECT r;
    GetClientRect(graphics.window, &r);
    return port_letterbox(r.right, r.bottom);
}
bool port_swap(void) {
    return SwapBuffers(graphics.dc) != 0;
}
