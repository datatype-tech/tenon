#include "draw.h"
#include "gpu.h"
#include "particles.h"

static void put(float* p, V3 v, float w) {
    p[0] = v.x;
    p[1] = v.y;
    p[2] = v.z;
    p[3] = w;
}

/** Texture transforms and layer indices share the desktop and WebGPU layout. */
void port_gpu_materials(PortPacket* packet, bool shadows) {
    unsigned features = shadows ? 64u : 0;
    for (int i = 0; i < view.materials; ++i) {
        const Paint* m = view.paint + i;
        const Texture* t = m->texture;
        put(packet->table[i][0], m->base, m->metal);
        put(packet->table[i][1], m->emission, m->rough);
        const Pattern pattern = m->pattern ? *m->pattern : (Pattern){0};
        put(packet->table[i][18], vec(m->transmit, m->ior, m->f0), pattern.kind);
        put(packet->table[i][19], m->absorption, m->scale);
        put(packet->table[i][20], pattern.tint, pattern.amount);
        if (m->transmit > 0)
            features |= 256u;
        int maps = 0;
        for (int slot = 0; t && slot < MAP_COUNT; slot++) {
            if (!t[slot].width)
                continue;
            maps |= 1 << slot;
            const Mapping op = m->mapping[slot];
            const Texture image = t[slot];
            unsigned flags = (image.flags & 255u) | ((image.flags & MAP_UV1) ? 256u : 0);
            flags |=
                (image.flags & MAP_TILED ? 512u : 0) | (image.flags & MAP_FEEDBACK ? 1024u : 0);
            float strength = image.flags & 32u ? ((image.flags >> 8) & 65535u) / 1024.0f : 1.0f;
            float(*row)[4] = packet->table[i] + 2 + slot * 3;
            put(row[0], vec(image.offset % 8192, image.offset / 8192, image.width), image.height);
            put(row[1], vec(flags, strength, op.rotation_mask.x), op.rotation_mask.y);
            put(row[2], vec(op.uv.x, op.uv.y, op.uv.z), op.uv.w);
        }
        bool masked = t && (t->flags & MAP_ALPHA);
        bool blended = t && (t->flags & MAP_BLEND);
        features |= maps | (masked ? 32 : 0) | (blended ? 128 : 0);
        put(packet->table[i][17],
            vec(masked ? m->mapping->rotation_mask.z : 0, masked ? m->mapping->rotation_mask.w : 1,
                maps),
            blended);
    }
    for (int i = 0; i < view.waters; i++) {
        int index = view.materials + i;
        const Liquid* w = view.water + i;
        put(packet->table[index][0], vec(w->kind, w->level, w->flow), w->foam);
        put(packet->table[index][1], w->tint, w->impact);
        put(packet->table[index][2], w->absorption, 0);
    }
    packet->data[12][3] = (float)features;
}
