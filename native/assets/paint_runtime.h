#ifndef TENON_PAINT_RUNTIME_H
#define TENON_PAINT_RUNTIME_H
#include "mipstream.h"

/** A material retains its own resolved defaults, original input offsets and output dependencies.
 * The atlas may move after every load. Never keep pointers into its texel buffer here.
 */
typedef struct PaintInstance {
    PaintGraph graph;
    PaintValue initial[PAINT_LIMIT + 1], next[PAINT_LIMIT + 1];
    uint8_t affects[PAINT_LIMIT + 1];
    Texture inputs[3];
    int links[7];
    uint32_t start, size;
} PaintInstance;

/** Color shares RGBA with opacity. Metallic and roughness occupy one packed image. */
static inline unsigned paint_slot(int output) {
    const uint8_t slot[] = {0, 1, 1, 2, 3, 4, 0};
    return slot[output];
}

bool paint_prepare(PaintPlan* plan, const PaintGraph* graph, const int* links, bool* sampled);
void paint_draw(PaintPlan* plan, const int* links, uint32_t** maps, float* field, int size);
int paint_index(const PaintInstance* live, const char* name);
bool paint_capture(Atlas* a, int material, const PaintPlan* plan, const int* links, int size);
bool paint_update(Atlas* a, int material, PaintInstance* live, unsigned changed);
float* paint_scratch(Atlas* a, int size);
#endif
