#ifndef TENON_SCREEN_API_H
#define TENON_SCREEN_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** RGB24 staging for SDL/stb. Text shaping and glyph masks via HarfBuzz and FreeType. */
int32_t tenon_screen_effects(int64_t id, int32_t fxaa, int32_t filter, int32_t strength);
int32_t tenon_screen_begin(int64_t id, int32_t width, int32_t height, int32_t pass, double exposure,
                           int32_t tone);
int32_t tenon_screen_color(int64_t id);
int32_t tenon_screen_put(int64_t id, int32_t index, int32_t color);
int32_t tenon_screen_get(int64_t id, int32_t index);
int32_t tenon_screen_finish(int64_t id);
/** Exclusive pixel bounds, clipped to the active RGB24 staging image. */
int32_t tenon_screen_fill(int64_t id, int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t color,
                          int32_t alpha);
int32_t tenon_screen_stamp(int64_t id, int64_t font, int32_t x, int32_t y, int32_t x0, int32_t y0,
                           int32_t x1, int32_t y1, int32_t color, int32_t alpha);
int64_t tenon_screen_image(const char* path);
int64_t tenon_screen_sheet(int32_t width, int32_t height);
int32_t tenon_screen_dimension(int64_t handle, int32_t axis);
int32_t tenon_screen_texel(int64_t handle, int32_t x, int32_t y, int32_t color, int32_t alpha);
void tenon_screen_dispose(int64_t handle);
/** Source extent in texels, destination and clip rectangles have exclusive ends. */
int32_t tenon_screen_blit(int64_t id, int64_t handle, int32_t sx, int32_t sy, int32_t sw,
                          int32_t sh, int32_t dx, int32_t dy, int32_t right, int32_t bottom,
                          int32_t x0, int32_t y0, int32_t x1, int32_t y1, int32_t color,
                          int32_t alpha, int32_t flags);
int64_t tenon_screen_font(const char* file);
void tenon_screen_release(int64_t font);
int32_t tenon_screen_shape(int64_t font, const char* text, int32_t pixels);
/** Shape the UTF-8 byte interval [first,last) without allocating a substring. */
int32_t tenon_screen_span(int64_t font, const char* text, int32_t pixels, int32_t first,
                          int32_t last);
int32_t tenon_screen_advance(int64_t font);
int32_t tenon_screen_glyph(int64_t font, int32_t index);
int32_t tenon_screen_metric(int64_t font, int32_t field);
int32_t tenon_screen_coverage(int64_t font, int32_t x, int32_t y);

#ifdef __cplusplus
}
#endif
#endif
