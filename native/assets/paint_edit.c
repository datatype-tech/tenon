#include "paint_runtime.h"
#include <math.h>

/** A height field is temporary. All material instances in one atlas reuse its largest allocation. */
float* paint_scratch(Atlas* a, int size) {
    uint32_t count = (uint32_t)size * (uint32_t)size;
    if (a->height_capacity < count) {
        float* field = realloc(a->height_scratch, count * sizeof(float));
        if (!field)
            return NULL;
        a->height_scratch = field;
        a->height_capacity = count;
    }
    return a->height_scratch;
}

/** Unnamed and unreachable constants incur no per-material allocation. */
bool paint_capture(Atlas* a, int material, const PaintPlan* plan, const int* links, int size) {
    const PaintGraph* graph = plan->graph;
    PaintInstance* live = NULL;
    for (int i = 1; i <= graph->length; ++i) {
        if (!plan->affects[i] || !graph->names[i][0])
            continue;
        live = calloc(1, sizeof(*live));
        if (!live)
            return false;
        live->graph = *graph;
        live->start = a->count;
        live->size = (uint32_t)size;
        memcpy(live->links, links, sizeof(live->links));
        memcpy(live->affects, plan->affects, sizeof(live->affects));
        for (int j = 0; j < 3; ++j)
            if (plan->inputs[j].width)
                live->inputs[j] = a->maps[material][j];
        for (int j = 1; j <= graph->length; ++j)
            live->initial[j] = live->next[j] = graph->code[j].value;
        break;
    }
    free(a->instances[material]);
    a->instances[material] = live;
    return true;
}

static void restore(PaintInstance* live) {
    for (int i = 1; i <= live->graph.length; ++i)
        live->next[i] = live->graph.code[i].value;
}

static bool stage(PaintInstance* live, const char* name, int width, double x, double y, double z) {
    if (!name || !(fabs(x) <= 1024 && fabs(y) <= 1024 && fabs(z) <= 1024))
        return false;
    if (!width && !*name) {
        memcpy(live->next, live->initial, sizeof(live->next));
        return true;
    }
    int i = paint_index(live, name);
    if (!i)
        return false;
    PaintOp op = live->graph.code[i].op;
    if (width == 0)
        live->next[i] = live->initial[i];
    else if (width == 1 && op == P_VALUE)
        live->next[i] = (PaintValue){(float)x, (float)x, (float)x};
    else if (op != P_COLOR)
        return false;
    else if (width == 3)
        live->next[i] = (PaintValue){(float)x, (float)y, (float)z};
    else if (width == 4)
        live->next[i].r = (float)x;
    else if (width == 5)
        live->next[i].g = (float)x;
    else if (width == 6)
        live->next[i].b = (float)x;
    else
        return false;
    return true;
}

int32_t tenon_texture_stage(int64_t id, int32_t material, const char* name, int32_t width, double x,
                            double y, double z) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS || !a->instances[material])
        return 0;
    PaintInstance* live = a->instances[material];
    if (!a->pending && !a->written && stage(live, name, width, x, y, z))
        return 1;
    restore(live);
    return 0;
}

int32_t tenon_texture_apply(int64_t id, int32_t material, int32_t commit) {
    Atlas* a = get_atlas(id);
    if (!a || (unsigned)material >= MAX_MATERIALS || !a->instances[material])
        return 0;
    PaintInstance* live = a->instances[material];
    if (commit != 1 || a->pending || a->written) {
        restore(live);
        return commit == 0 ? 2 : 0;
    }
    unsigned changed = 0;
    for (int i = 1; i <= live->graph.length; ++i) {
        PaintValue u = live->graph.code[i].value, v = live->next[i];
        if (u.r != v.r || u.g != v.g || u.b != v.b)
            changed |= live->affects[i];
    }
    if (!changed)
        return 2;
    if (paint_update(a, material, live, changed))
        return 1;
    restore(live);
    return 0;
}
