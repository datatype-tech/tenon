#ifndef TENON_ASSETS_PAINT_H
#define TENON_ASSETS_PAINT_H

#include <stdbool.h>
#include <stdint.h>

/** Index zero is an empty socket. Only named constants may change after the initial bake. */
enum { PAINT_LIMIT = 64 };
typedef enum {
    P_UV,
    P_VALUE,
    P_COLOR,
    P_TILE,
    P_OFFSET,
    P_ROTATE,
    P_CHECKER,
    P_NOISE,
    P_CELLS,
    P_WAVE,
    P_RADIAL,
    P_ADD,
    P_SUBTRACT,
    P_MULTIPLY,
    P_MIN,
    P_MAX,
    P_MIX,
    P_COMPOSE,
    P_R,
    P_G,
    P_B,
    P_INVERT,
    P_CLAMP,
    P_FRACT,
    P_SMOOTH,
    P_POWER,
    P_ALBEDO,
    P_PACKED,
    P_EMISSIVE,
    P_MASK
} PaintOp;

typedef struct {
    float r, g, b;
} PaintValue;

typedef struct {
    PaintValue value;
    PaintOp op;
    uint8_t a, b, c;
} PaintNode;

typedef struct {
    PaintNode code[PAINT_LIMIT + 1];
    char names[PAINT_LIMIT + 1][65];
    int length;
} PaintGraph;

typedef struct {
    const uint32_t* pixels;
    uint32_t width, height;
} PaintImage;

typedef struct {
    const PaintGraph* graph;
    PaintImage inputs[3];
    float linear[256];
    uint8_t order[PAINT_LIMIT];
    uint8_t affects[PAINT_LIMIT + 1];
    int count;
} PaintPlan;

/** Read a repeating image with bilinear interpolation in linear light. */
PaintValue paint_sample(const PaintPlan* plan, PaintOp op, PaintValue uv);
PaintValue paint_pattern(PaintOp op, PaintValue uv, float scale);
/** Precompute UV-independent registers once per draw, pruning them from the pixel loop. */
void paint_fold(PaintPlan* plan, PaintValue* registers);
void paint_pixel(const PaintPlan* plan, PaintValue* registers, float u, float v);

#endif
