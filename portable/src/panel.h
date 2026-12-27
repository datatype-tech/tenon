#ifndef TENON_GRAPHICS_PANEL_H
#define TENON_GRAPHICS_PANEL_H
#include "desktop.h"

// Coordinate system of the panel. The original frame stays intact until
// Apply. Rows select real renderer options, never graphics API aliases.
enum { PANEL_W = 422, PANEL_H = 540, FIRST_ROW = 100, ROW_H = 49, FOOTER = 456 };
enum { RESOLUTION, SAMPLING, TEXTURE, QUALITY, LOOK, AMOUNT, CHANNEL, ROWS };
typedef struct {
    int value[ROWS], row;
    bool en;
    int64_t latin, han;
    int x, y;
    float scale;
} GraphicsPanel;

int port_ray_setting(void);
void panel_override(const char* key);
void panel_restore(void);
void panel_save(const GraphicsPanel* panel);
bool port_panel(void);
void panel_draw(const GraphicsPanel* panel);
#endif
