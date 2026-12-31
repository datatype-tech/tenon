#ifndef TENON_GRAPHICS_PANEL_H
#define TENON_GRAPHICS_PANEL_H
#include "desktop.h"

/** Coordinate system of the panel. The original frame stays intact until
 * Apply. Rows select real renderer options, never graphics API aliases. */
enum { PANEL_W = 422, PANEL_H = 540, FIRST_ROW = 100, ROW_H = 49, FOOTER = 456 };
enum { RESOLUTION, SAMPLING, TEXTURE, QUALITY, LOOK, AMOUNT, CHANNEL, ROWS };
typedef struct {
    int value[ROWS], row;
    bool en, has_ngx, advanced, rejected, edited;
    int tuning[ROWS], prior_row;
    unsigned sr, rr;
    int64_t latin, han;
    int x, y, w, h;
    float scale;
} GraphicsPanel;

enum { WHITE = 0xf6f4f0, MUTED = 0xaeb3bd, GOLD = 0xf3c882, INK = 0x151619 };
int panel_px(const GraphicsPanel* p, int x);
void panel_box(const GraphicsPanel* p, int x, int y, int w, int h, int c, int a);
void panel_round(const GraphicsPanel* p, int x, int y, int w, int h, int r, int color, int alpha);
void panel_text(const GraphicsPanel* p, int x, int y, int size, int color, const char* s,
                int align);

void panel_status(const GraphicsPanel* p, int y, const char* left, const char* right);

enum { PROBE_HEIGHT = 214 };
void panel_probe(const GraphicsPanel* p, int y);
bool panel_mark(const GraphicsPanel* p);
int port_ray_setting(void);
void panel_override(const char* key);
void panel_restore(void);
void panel_save(const GraphicsPanel* panel);
void panel_save_tuning(void);
bool panel_load_tuning(void);
int panel_start_renderer(const char* title);
enum { DLSS_MODE, DLSS_RAYS, DLSS_MODEL, DLSS_RATE, FRAME_MODE, FRAME_RATE, REFLEX };
void panel_tab(GraphicsPanel* p);
void panel_tuning(GraphicsPanel* p);
bool panel_locked(const GraphicsPanel* p, int row);
void panel_change(GraphicsPanel* p, int step);
const char* panel_tuning_name(const GraphicsPanel* p, int row);
const char* panel_tuning_label(const GraphicsPanel* p, int row);
int panel_reconfigure(GraphicsPanel* p);
bool panel_available(void);
bool port_panel(void);
void panel_draw(const GraphicsPanel* panel);
#endif
