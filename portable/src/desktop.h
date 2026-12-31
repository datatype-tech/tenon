#ifndef TENON_DESKTOP_H
#define TENON_DESKTOP_H
#include "bindings.h"
#include "relative.h"
typedef struct {
    KeyBindings bindings;
    int shortcuts;
    int held, edge, x, y, controller, mouse, move, aim;
    int device, wheel, origin_x, origin_y;
    int forward, turn;
    Relative pointer;
    bool running, fullscreen, orbit, menu, dual, modal;
} Input;
typedef struct {
    int x, y, w, h;
} Box2;
extern Input input;
/** Use Q/E only when the game asks for a separate look stick and neither
 * source has an explicit project binding. Opposite keys cancel each other. */
static inline void port_turn_keys(bool left, bool right) {
    if (!input.dual)
        return;
    int axis = (right && !input.bindings.keys['E']) - (left && !input.bindings.keys['Q']);
    if (axis) {
        input.turn = axis * 32767;
        input.device = 0;
    }
}
/** Keep player shortcuts out of the simulated game input mask. */
enum { DEBUG_INFO = 1, DEBUG_HOLD = 2, DEBUG_STEP = 4, AA_KEY = 8, FILTER_KEY = 16, VIEW_KEY = 32 };
static inline int port_shortcut(unsigned function) {
    static const int map[] = {[3] = DEBUG_INFO, [4] = AA_KEY,     [5] = FILTER_KEY,
                              [6] = DEBUG_HOLD, [7] = DEBUG_STEP, [9] = VIEW_KEY};
    return function < sizeof(map) / sizeof(*map) ? map[function] : 0;
}
extern const char* const port_aa[5];
extern const char* const port_looks[8];
extern bool headless, port_debug;
extern char port_script_brief[192];
bool port_script_option(const char* key, const char* arg);
bool port_script_pause(int remaining);
void port_caption(const char* title);
extern int renderer;
extern const char *input_file, *record_file, *save_dir, *audio_file;
extern int config[OPTIONS], limit, stride;
extern const char* capture;
bool port_options(void);
void port_button(int code, bool pressed);
Box2 port_letterbox(int width, int height);
void port_mouse(int x, int y, Box2 box);
void port_default_size(void);
Box2 port_client_area(void);
Box2 port_window_size(int width, int height);
void port_video_defaults(void);
void port_video_begin(bool first);
void port_video_end(bool paused);
void port_stats(const char* caption, int frames, bool hold, bool force);
bool port_open_window(const char* title);
bool port_present(void);
bool port_surface_show(void);
extern bool port_vulkan_window;
const char* const* port_window_extensions(unsigned* count);
bool port_window_surface(void* instance, void* surface);
void port_poll(void);
void port_close_window(void);
double port_seconds(void);
void port_idle(void);
#endif
