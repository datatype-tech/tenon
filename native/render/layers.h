#ifndef TENON_HUD_LAYERS_H
#define TENON_HUD_LAYERS_H

#include "scene.h"

enum { HUD_SOLID, HUD_GLYPH, HUD_BITMAP };
enum { HUD_TILE = 16, HUD_WORDS = 4 * 1024 * 1024 };

/** One head per tile, then draw records, packed texels and forwarding links in paint order.
 * The host-only tail array makes appending constant time for each touched tile. */
typedef struct {
    uint32_t *data, *tail;
    uint32_t size, capacity, columns, tiles, width, height, draws;
    bool recording, composed, dirty;
} HudQueue;

bool hud_reset(HudQueue* q, unsigned width, unsigned height);
void hud_free(HudQueue* q);
uint32_t* hud_add(HudQueue* q, int x0, int y0, int x1, int y1, int kind, uint32_t argb);
void hud_replay(const HudQueue* q, uint8_t* pixels, uint8_t* alpha);
#ifdef TENON_PRESENT
HudQueue* hud_queue(const Frame* f);
bool hud_begin(Frame* f);
bool hud_reserve(const Frame* f, int x0, int y0, int x1, int y1, int kind, uint32_t color,
                 uint32_t** payload);
#endif
#endif
