#ifndef TENON_DESKTOP_H
#define TENON_DESKTOP_H
#include "player.h"
typedef struct {
    int held, edge, x, y, controller, mouse, move, aim;
    bool running, fullscreen;
} Input;
typedef struct {
    int x, y, w, h;
} Box2;
extern Input input;
enum { DEBUG_INFO = 1 << 24, DEBUG_HOLD = 1 << 25, DEBUG_STEP = 1 << 26 };
extern bool headless, port_debug;
void port_caption(const char* title);
extern int renderer;
extern const char *input_file, *record_file, *save_dir, *audio_file;
extern int config[OPTIONS], limit, stride;
extern const char* capture;
bool port_options(void);
bool port_wants_capture(void);
void port_button(int code, bool pressed);
Box2 port_letterbox(int width, int height);
void port_mouse(int x, int y, Box2 box);
bool port_open_window(const char* title);
bool port_present(void);
void port_poll(void);
void port_close_window(void);
double port_seconds(void);
void port_idle(void);
#endif
