#include "atlas.h"
#include <math.h>
#include <string.h>

static const char* const names[] = {
    "uv",     "value",   "color",  "tile",   "offset",   "rotate",   "checker", "noise",
    "cells",  "wave",    "radial", "add",    "subtract", "multiply", "min",     "max",
    "mix",    "compose", "red",    "green",  "blue",     "invert",   "clamp",   "fract",
    "smooth", "power",   "albedo", "packed", "emissive", "mask"};

static float bound(float v) {
    return v < -1024 ? -1024 : v > 1024 ? 1024 : v;
}

static float unit(float v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

static PaintValue grey(float x) {
    return (PaintValue){x, x, x};
}

/** Validate every native call independently of the Bid graph loader. Earlier nodes only. */
int32_t tenon_texture_node(int64_t id, int32_t index, const char* name, int32_t a, int32_t b,
                           int32_t c, double x, double y, double z) {
    Atlas* atlas = get_atlas(id);
    if (!atlas || index < 1 || index > PAINT_LIMIT || !name)
        return 0;
    PaintGraph* p = &atlas->paint;
    if (index == 1)
        p->length = 0;
    if (index != p->length + 1 || !(fabs(x) <= 1024 && fabs(y) <= 1024 && fabs(z) <= 1024))
        return 0;
    int op = 0;
    while (op <= P_MASK && strcmp(name, names[op]))
        ++op;
    if (op > P_MASK)
        return 0;
    int arity = op <= P_COLOR                    ? 0
                : op >= P_ADD && op <= P_MAX     ? 2
                : op == P_MIX || op == P_COMPOSE ? 3
                                                 : 1;
    int sockets[3] = {a, b, c};
    for (int j = 0; j < 3; ++j)
        if (j < arity ? sockets[j] < 1 || sockets[j] >= index : sockets[j] != 0)
            return 0;
    if (op >= P_CHECKER && op <= P_RADIAL && (x < 1 || x > 256 || x != floor(x)))
        return 0;
    if (op == P_POWER && (x < 0.01 || x > 32))
        return 0;
    PaintValue v = {(float)x, (float)y, (float)z};
    if (op == P_VALUE || op == P_TILE)
        v = grey((float)x);
    else if (op == P_ROTATE) {
        float theta = (float)x * 0.01745329252f;
        v = (PaintValue){cosf(theta), sinf(theta), 0};
    }
    p->names[index][0] = 0;
    p->code[index] = (PaintNode){v, (PaintOp)op, (uint8_t)a, (uint8_t)b, (uint8_t)c};
    p->length = index;
    return 1;
}

static float channel(PaintOp op, float a, float b, float x) {
    switch (op) {
    case P_TILE:
        return bound(a * x);
    case P_OFFSET:
        return bound(a + x);
    case P_ADD:
        return bound(a + b);
    case P_SUBTRACT:
        return bound(a - b);
    case P_MULTIPLY:
        return bound(a * b);
    case P_MIN:
        return fminf(a, b);
    case P_MAX:
        return fmaxf(a, b);
    case P_INVERT:
        return bound(1 - a);
    case P_CLAMP:
        return unit(a);
    case P_FRACT:
        return a - floorf(a);
    case P_POWER:
        return powf(unit(a), x);
    default:
        return unit(a) * unit(a) * (3 - 2 * unit(a));
    }
}

static PaintValue execute(const PaintPlan* plan, const PaintNode* n, const PaintValue* reg,
                          PaintValue uv) {
    PaintValue a = reg[n->a], b = reg[n->b], v = n->value;
    switch (n->op) {
    case P_UV:
        return uv;
    case P_VALUE:
    case P_COLOR:
        return v;
    case P_ROTATE:
        return (PaintValue){bound((a.r - 0.5f) * v.r - (a.g - 0.5f) * v.g + 0.5f),
                            bound((a.r - 0.5f) * v.g + (a.g - 0.5f) * v.r + 0.5f), a.b};
    case P_CHECKER:
    case P_CELLS:
    case P_NOISE:
    case P_WAVE:
    case P_RADIAL:
        return paint_pattern(n->op, a, v.r);
    case P_MIX: {
        float t = unit(reg[n->c].r);
        return (PaintValue){a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t};
    }
    case P_COMPOSE:
        return (PaintValue){a.r, b.r, reg[n->c].r};
    case P_R:
        return grey(a.r);
    case P_G:
        return grey(a.g);
    case P_B:
        return grey(a.b);
    case P_ALBEDO:
    case P_PACKED:
    case P_EMISSIVE:
    case P_MASK:
        return paint_sample(plan, n->op, a);
    default:
        return (PaintValue){channel(n->op, a.r, b.r, v.r), channel(n->op, a.g, b.g, v.r),
                            channel(n->op, a.b, b.b, v.r)};
    }
}

void paint_fold(PaintPlan* plan, PaintValue* registers) {
    bool varying[PAINT_LIMIT + 1] = {false};
    int remaining = 0;
    for (int i = 0; i < plan->count; ++i) {
        int slot = plan->order[i];
        const PaintNode* node = plan->graph->code + slot;
        varying[slot] =
            node->op == P_UV || varying[node->a] || varying[node->b] || varying[node->c];
        if (varying[slot])
            plan->order[remaining++] = (uint8_t)slot;
        else
            registers[slot] = execute(plan, node, registers, (PaintValue){0});
    }
    plan->count = remaining;
}

void paint_pixel(const PaintPlan* plan, PaintValue* registers, float u, float v) {
    PaintValue uv = {u, v, 0};
    for (int i = 0; i < plan->count; ++i) {
        int slot = plan->order[i];
        registers[slot] = execute(plan, plan->graph->code + slot, registers, uv);
    }
}
