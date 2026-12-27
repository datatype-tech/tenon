#include "api.h"

#include <ft2build.h>
#include FT_FREETYPE_H
#include <hb-ft.h>

static FT_Face open_face(const char* path, FT_Library* library) {
    FT_Face face;
    if (FT_Init_FreeType(library))
        return NULL;
    if (FT_New_Face(*library, path, 0, &face)) {
        FT_Done_FreeType(*library);
        return NULL;
    }
    return face;
}

int32_t tenon_font_glyph_index(const char* path, int32_t codepoint) {
    if (codepoint < 0 || codepoint > 0x10ffff ||
        (codepoint >= 0xd800 && codepoint <= 0xdfff))
        return -1;
    FT_Library library;
    FT_Face face = open_face(path, &library);
    if (!face)
        return -1;
    int32_t glyph = (int32_t)FT_Get_Char_Index(face, (FT_ULong)codepoint);
    FT_Done_Face(face);
    FT_Done_FreeType(library);
    return glyph;
}

double tenon_font_text_width(const char* path, const char* text, int32_t pixels) {
    if (pixels <= 0 || pixels > 65535)
        return -1;
    FT_Library library;
    FT_Face face = open_face(path, &library);
    if (!face)
        return -1;
    double width = -1;
    if (!FT_Set_Pixel_Sizes(face, 0, (FT_UInt)pixels)) {
        hb_font_t* font = hb_ft_font_create_referenced(face);
        hb_buffer_t* buffer = hb_buffer_create();
        hb_buffer_add_utf8(buffer, text, -1, 0, -1);
        hb_buffer_guess_segment_properties(buffer);
        hb_shape(font, buffer, NULL, 0);
        if (hb_buffer_allocation_successful(buffer)) {
            unsigned count;
            const hb_glyph_position_t* positions =
                hb_buffer_get_glyph_positions(buffer, &count);
            int64_t advance = 0;
            for (unsigned i = 0; i < count; ++i)
                advance += positions[i].x_advance;
            width = (double)advance / 64.0;
        }
        hb_buffer_destroy(buffer);
        hb_font_destroy(font);
    }
    FT_Done_Face(face);
    FT_Done_FreeType(library);
    return width;
}
