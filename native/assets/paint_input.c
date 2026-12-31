#include "paint_runtime.h"

int32_t tenon_texture_label(int64_t id, int32_t index, const char* name) {
    Atlas* a = get_atlas(id);
    if (!a || index < 1 || index != a->paint.length || !name || !*name || strlen(name) > 64)
        return 0;
    PaintGraph* graph = &a->paint;
    PaintOp op = graph->code[index].op;
    if (op != P_VALUE && op != P_COLOR)
        return 0;
    for (int i = 1; i < index; ++i)
        if (!strcmp(graph->names[i], name))
            return 0;
    memcpy(graph->names[index], name, strlen(name) + 1);
    return 1;
}

/** Only constants connected to an output can be bound to gameplay logic. */
int paint_index(const PaintInstance* live, const char* name) {
    if (live && name && *name)
        for (int i = 1; i <= live->graph.length; ++i)
            if (live->affects[i] && !strcmp(live->graph.names[i], name))
                return i;
    return 0;
}

static const PaintNode* input(int64_t id, int32_t material, const char* name) {
    const Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS)
        return NULL;
    const PaintInstance* live = a->instances[material];
    int i = paint_index(live, name);
    return i ? &live->graph.code[i] : NULL;
}

int32_t tenon_texture_input(int64_t id, int32_t material, const char* name) {
    const PaintNode* n = input(id, material, name);
    return !n ? 0 : n->op == P_COLOR ? 3 : 1;
}

double tenon_texture_value(int64_t id, int32_t material, const char* name, int32_t component,
                           double fallback) {
    const PaintNode* n = input(id, material, name);
    if (!n)
        return fallback;
    if (n->op == P_VALUE)
        return component == 0 ? n->value.r : fallback;
    switch (component) {
    case 1:
        return n->value.r;
    case 2:
        return n->value.g;
    case 3:
        return n->value.b;
    default:
        return fallback;
    }
}
