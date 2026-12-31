#include "../screen.h"
#include <ft2build.h>
#include FT_FREETYPE_H
#include <hb-ft.h>
#include <stdlib.h>
#include <stdbool.h>
#include <string.h>

typedef struct {
    int64_t id;
    FT_Library library;
    FT_Face face;
    hb_font_t* font;
    hb_buffer_t* buffer;
    int pen, baseline, advance, width, height, pixels;
    bool rendered;
} Face;

static Face faces[32];
static int64_t next_id = 32;

static Face* lookup(int64_t id) {
    return id > 0 && faces[id % 32].id == id ? &faces[id % 32] : NULL;
}

void tenon_screen_release(int64_t id) {
    Face* f = lookup(id);
    if (!f)
        return;
    if (f->buffer)
        hb_buffer_destroy(f->buffer);
    if (f->font)
        hb_font_destroy(f->font);
    if (f->face)
        FT_Done_Face(f->face);
    if (f->library)
        FT_Done_FreeType(f->library);
    *f = (Face){0};
}

int64_t tenon_screen_font(const char* file) {
    if (!file || !*file || next_id > INT64_MAX - 32)
        return 0;
    for (int i = 0; i < 32; ++i) {
        Face* f = &faces[i];
        if (f->id)
            continue;
        f->id = next_id + i;
        next_id += 32;
        if (FT_Init_FreeType(&f->library) || FT_New_Face(f->library, file, 0, &f->face)) {
            tenon_screen_release(f->id);
            return 0;
        }
        f->font = hb_ft_font_create_referenced(f->face);
        f->buffer = hb_buffer_create();
        return f->id;
    }
    return 0;
}

int32_t tenon_screen_shape(int64_t id, const char* text, int32_t pixels) {
    return tenon_screen_span(id, text, pixels, 0, text ? (int32_t)strlen(text) : 0);
}

int32_t tenon_screen_span(int64_t id, const char* text, int32_t pixels, int32_t first,
                          int32_t last) {
    Face* f = lookup(id);
    if (!f || !text || pixels < 1 || pixels > 1024 || first < 0 || last < first || last > 4096 ||
        (size_t)last > strlen(text) || (text[first] & 192) == 128 || (text[last] & 192) == 128)
        return -1;
    f->rendered = false;
    if (pixels != f->pixels) {
        if (FT_Set_Pixel_Sizes(f->face, 0, (unsigned)pixels))
            return -1;
        f->pixels = pixels;
        hb_ft_font_changed(f->font);
    }
    hb_buffer_clear_contents(f->buffer);
    hb_buffer_add_utf8(f->buffer, text + first, last - first, 0, last - first);
    hb_buffer_guess_segment_properties(f->buffer);
    hb_shape(f->font, f->buffer, NULL, 0);
    if (!hb_buffer_allocation_successful(f->buffer))
        return -1;
    unsigned count;
    const hb_glyph_position_t* positions = hb_buffer_get_glyph_positions(f->buffer, &count);
    int64_t total = 0;
    for (unsigned i = 0; i < count; ++i)
        total += positions[i].x_advance;
    f->advance = (int)(total / 64);
    return (int)count;
}

int32_t tenon_screen_advance(int64_t id) {
    Face* f = lookup(id);
    return f ? f->advance : -1;
}

int32_t tenon_screen_glyph(int64_t id, int32_t index) {
    Face* f = lookup(id);
    if (!f || (unsigned)index >= hb_buffer_get_length(f->buffer))
        return 0;
    const hb_glyph_info_t* info = hb_buffer_get_glyph_infos(f->buffer, NULL);
    const hb_glyph_position_t* pos = hb_buffer_get_glyph_positions(f->buffer, NULL);
    FT_GlyphSlot g = f->face->glyph;
    f->rendered = false;
    if (FT_Load_Glyph(f->face, info[index].codepoint, FT_LOAD_RENDER | FT_LOAD_NO_BITMAP) ||
        g->bitmap.pixel_mode != FT_PIXEL_MODE_GRAY)
        return 0;
    f->rendered = true;
    f->pen = g->bitmap_left + pos[index].x_offset / 64;
    f->width = pos[index].x_advance;
    f->height = pos[index].y_advance;
    f->baseline = -g->bitmap_top - pos[index].y_offset / 64;
    return 1;
}

int32_t tenon_screen_metric(int64_t id, int32_t field) {
    Face* f = lookup(id);
    if (!f || !f->rendered)
        return 0;
    const FT_Bitmap* b = &f->face->glyph->bitmap;
    return field == 0   ? f->pen
           : field == 1 ? f->baseline
           : field == 2 ? (int)b->width
           : field == 3 ? (int)b->rows
           : field == 4 ? f->width
           : field == 5 ? f->height
                        : 0;
}

int32_t tenon_screen_coverage(int64_t id, int32_t x, int32_t y) {
    Face* f = lookup(id);
    if (!f || !f->rendered)
        return 0;
    const FT_Bitmap* b = &f->face->glyph->bitmap;
    if ((unsigned)x >= b->width || (unsigned)y >= b->rows)
        return 0;
    return b->buffer[(ptrdiff_t)y * b->pitch + x];
}

#include "../render/paint.h"

int32_t tenon_screen_stamp(int64_t id, int64_t font, int32_t x, int32_t y, int32_t x0, int32_t y0,
                           int32_t x1, int32_t y1, int32_t color, int32_t alpha) {
    Face* f = lookup(font);
    Paint p;
    if (!f || !f->rendered || (unsigned)alpha > 255 || !paint_clip(&p, id, x0, y0, x1, y1))
        return 0;
    const FT_Bitmap* b = &f->face->glyph->bitmap;
    if (!alpha || p.left >= p.right || p.top >= p.bottom || x >= p.right || y >= p.bottom ||
        (int64_t)x + b->width <= p.left || (int64_t)y + b->rows <= p.top)
        return 1;
    int first = x < p.left ? p.left : x;
    int last = (int64_t)x + b->width > p.right ? p.right : x + (int)b->width;
    p.left = first;
    p.right = last;
    p.top = y < p.top ? p.top : y;
    if ((int64_t)y + b->rows < p.bottom)
        p.bottom = y + (int)b->rows;
    uint32_t* payload;
    if (!paint_record(&p, id, HUD_GLYPH, color & 0xffffff, &payload))
        return 0;
    unsigned offset = 0;
    for (int j = p.top; j < p.bottom; ++j) {
        const uint8_t* src = b->buffer + (ptrdiff_t)(j - y) * b->pitch;
        uint8_t* dst = p.pixels + 3 * (j * p.width + first);
        for (int i = first; i < last; ++i, dst += 3, ++offset) {
            unsigned a = (src[i - x] * alpha + 127) / 255;
            if (payload)
                payload[offset / 4] |= a << (8 * (offset % 4));
            else
                paint_rgb(&p, dst, (uint32_t)color, a);
        }
    }
    return 1;
}
