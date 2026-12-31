#include "player.h"
#include "font_data.h"
#include "screen.h"
#include <math.h>

#define STB_TRUETYPE_IMPLEMENTATION
#define STBTT_STATIC
#include <stb_truetype.h>

#ifdef __wasm__
enum { FONTS = 12 };
#else
/** The F1 and F3 faces never consume the game's twelve font handles. */
enum { FONTS = 15 };
#endif
enum { GLYPHS = 4096, MASKS = 512 };
typedef struct {
    int glyph, size, w, h, x, y;
    unsigned char* pixels;
} Mask;
typedef struct {
    stbtt_fontinfo info;
    int64_t handle;
    int glyphs[GLYPHS], steps[GLYPHS];
    int count, total, index, size;
    float scale;
    Mask masks[MASKS];
    Mask* current;
} Font;
static Font fonts[FONTS];
static int64_t generation = 1;

static Font* lookup(int64_t handle) {
    return handle > 0 && fonts[handle % FONTS].handle == handle ? fonts + handle % FONTS : NULL;
}
int64_t tenon_screen_font(const char* path) {
    int n;
    const unsigned char* data = port_asset(path, &n);
    if (!data || n < 64)
        return 0;
    int first = 0, end = 12;
#ifndef __wasm__
    if (!strncmp(path, "tenon/panel/", 12)) {
        first = end;
        end = FONTS;
    }
#endif
    for (int i = first; i < end; ++i) {
        Font* f = fonts + i;
        if (f->handle)
            continue;
        int offset = font_offset(data, n);
        if (offset < 0 || offset > n - 12 || !stbtt_InitFont(&f->info, data, offset))
            return 0;
        f->handle = generation++ * FONTS + i;
        return f->handle;
    }
    return 0;
}
void tenon_screen_release(int64_t handle) {
    Font* f = lookup(handle);
    if (!f)
        return;
    for (int i = 0; i < MASKS; ++i)
        stbtt_FreeBitmap(f->masks[i].pixels, NULL);
    memset(f, 0, sizeof(*f));
}
void port_free_fonts(void) {
    for (int i = 0; i < FONTS; ++i)
        tenon_screen_release(fonts[i].handle);
}

/** Bid strings are UTF-8. Preserve advances, including for a space with no mask. */
int32_t tenon_screen_shape(int64_t handle, const char* text, int32_t px) {
    return tenon_screen_span(handle, text, px, 0, text ? (int32_t)strlen(text) : 0);
}

int32_t tenon_screen_span(int64_t handle, const char* text, int32_t px, int32_t first,
                          int32_t last) {
    Font* f = lookup(handle);
    if (!f || !text || px < 1 || px > 512 || first < 0 || last < first || last > 4096 ||
        (size_t)last > strlen(text) || (text[first] & 192) == 128 || (text[last] & 192) == 128)
        return -1;
    f->size = px;
    f->scale = stbtt_ScaleForMappingEmToPixels(&f->info, px);
    f->count = f->total = 0;
    f->current = NULL;
    const unsigned char* s = (const unsigned char*)text + first;
    const unsigned char* end = (const unsigned char*)text + last;
    while (s < end) {
        if (f->count == GLYPHS)
            return -1;
        unsigned lead = *s++, n = lead < 128 ? 0 : lead < 224 ? 1 : lead < 240 ? 2 : 3;
        int cp = lead & (n ? 127 >> (n + 1) : 127);
        for (unsigned i = 0; i < n; ++i) {
            if (s >= end || (*s & 192) != 128)
                return -1;
            cp = (cp << 6) | (*s++ & 63);
        }
        f->glyphs[f->count++] = stbtt_FindGlyphIndex(&f->info, cp);
    }
    for (int i = 0; i < f->count; ++i) {
        int a;
        stbtt_GetGlyphHMetrics(&f->info, f->glyphs[i], &a, NULL);
        if (i + 1 < f->count)
            a += stbtt_GetGlyphKernAdvance(&f->info, f->glyphs[i], f->glyphs[i + 1]);
        f->steps[i] = (int)roundf(a * f->scale * 64);
        f->total += f->steps[i];
    }
    return f->count;
}
int32_t tenon_screen_advance(int64_t handle) {
    Font* f = lookup(handle);
    return f ? (f->total + 32) / 64 : 0;
}
int32_t tenon_screen_glyph(int64_t handle, int32_t i) {
    Font* f = lookup(handle);
    if (!f || i < 0 || i >= f->count)
        return 0;
    int glyph = f->glyphs[i];
    Mask* m = f->masks + ((glyph * 1871u + f->size * 6337u) % MASKS);
    if (m->glyph != glyph || m->size != f->size) {
        stbtt_FreeBitmap(m->pixels, NULL);
        m->pixels =
            stbtt_GetGlyphBitmap(&f->info, f->scale, f->scale, glyph, &m->w, &m->h, &m->x, &m->y);
        m->glyph = glyph;
        m->size = f->size;
    }
    f->index = i;
    f->current = m;
    return 1;
}
int32_t tenon_screen_metric(int64_t handle, int32_t index) {
    Font* f = lookup(handle);
    if (!f || !f->current || (unsigned)index > 5)
        return 0;
    const Mask* m = f->current;
    int metrics[] = {m->x, m->y, m->w, m->h, f->steps[f->index], 0};
    return metrics[index];
}
int32_t tenon_screen_coverage(int64_t handle, int32_t x, int32_t y) {
    Font* f = lookup(handle);
    const Mask* m = f ? f->current : NULL;
    if (!m || !m->pixels || x < 0 || y < 0 || x >= m->w || y >= m->h)
        return 0;
    return m->pixels[y * m->w + x];
}
int32_t tenon_screen_fill(int64_t id, int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t color,
                          int32_t alpha) {
    if (id != 1 || !screen.pixels || (unsigned)alpha > 255)
        return 0;
    x0 = high(0, x0);
    y0 = high(0, y0);
    x1 = low(x1, screen.width);
    y1 = low(y1, screen.height);
    for (int y = y0; y < y1; ++y) {
        uint32_t* row = screen.pixels + y * screen.width;
        for (int x = x0; x < x1; ++x)
            row[x] = blend(row[x], color, alpha);
    }
    return 1;
}
int32_t tenon_screen_stamp(int64_t id, int64_t handle, int32_t x, int32_t y, int32_t x0, int32_t y0,
                           int32_t x1, int32_t y1, int32_t color, int32_t alpha) {
    Font* f = lookup(handle);
    const Mask* m = f ? f->current : NULL;
    if (id != 1 || !m || !screen.pixels || (unsigned)alpha > 255)
        return 0;
    if (!m->pixels || x >= screen.width || y >= screen.height)
        return 1;
    x0 = high(x, high(0, x0));
    y0 = high(y, high(0, y0));
    x1 = low(x + m->w, low(x1, screen.width));
    y1 = low(y + m->h, low(y1, screen.height));
    for (int j = y0; j < y1; ++j) {
        uint32_t* row = screen.pixels + j * screen.width;
        for (int i = x0; i < x1; ++i) {
            int coverage = m->pixels[(j - y) * m->w + i - x];
            row[i] = blend(row[i], color, (coverage * alpha + 127) / 255);
        }
    }
    return 1;
}
