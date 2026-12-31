#include "pages.hpp"
#include <new>

int32_t tenon_terrain_batch(int64_t frame, int32_t mask) {
    Frame* f = rt_frame(frame);
    if (!f || unsigned(mask) > 65535)
        return -1;
    f->terrain = nullptr;
    for (int i = 0; i < 16; ++i) {
        if (mask & (1 << i)) {
            if (auto* t = f->fields[i]) {
                land_reset(&t->edges);
                t->pending = t->selecting = false;
            }
            continue;
        }
        delete f->fields[i];
        f->fields[i] = nullptr;
    }
    return std::min(2048u, (MAX_TRIANGLES - f->triangles) / 224);
}

int32_t tenon_terrain_select(int64_t frame, int32_t slot) {
    Frame* f = rt_frame(frame);
    if (!f || unsigned(slot) >= 16)
        return 0;
    auto*& field = f->fields[slot];
    if (!field)
        field = new (std::nothrow) Terrain();
    if (!field)
        return 0;
    f->terrain = field;
    field->transforms = 0;
    field->pending = field->selecting = false;
    return 1;
}

static int64_t stat(const Terrain* t, int key) {
    if (!t || !t->token || unsigned(key) >= 8)
        return -1;
    int64_t counts[] = {2LL * t->resolution * t->resolution,
                        int64_t(t->cut.size()),
                        int64_t(t->pages.size()),
                        t->hits,
                        int64_t(t->missing.size()),
                        t->evicted,
                        t->count,
                        t->seams};
    return counts[key];
}

int64_t tenon_terrain_info(int64_t frame, int32_t slot, int32_t key) {
    const Frame* f = rt_frame(frame);
    if (!f || unsigned(slot) >= 16 || !f->fields[slot])
        return -1;
    if (key == 9)
        return f->fields[slot]->edges.added;
    if (key == 10)
        return f->fields[slot]->edges.links;
    return key == 8 ? f->fields[slot]->token : stat(f->fields[slot], key);
}

int64_t tenon_terrain_metric(int64_t frame, int32_t key) {
    const Frame* f = rt_frame(frame);
    if (!f || unsigned(key) >= 8)
        return -1;
    int64_t total = 0;
    for (auto* field : f->fields)
        if (field && field->token)
            total += stat(field, key);
    return total;
}
