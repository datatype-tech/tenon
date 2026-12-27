#include "draw.h"
#include "gpu.h"
#include "particles.h"
#include "visibility.h"
#include <string.h>

static void put(float* p, V3 v, float w) {
    p[0] = v.x;
    p[1] = v.y;
    p[2] = v.z;
    p[3] = w;
}

// A small textured prop should not force the entire level to evaluate
// texture and coverage branches. Split consecutive faces, without changing
// order or copying the vertex/index streams. If the order is fragmented,
// fall back to the original all-material draw instead of flooding the GPU.
static int groups(PortPacket* packet, const Point* points, const Face* faces, int count) {
    if (!packet->data[12][3] || !count)
        return 0;
    int n = 0, previous = 0;
    for (int i = 0; i < count; i++) {
        int length = view.paint[points[faces[i].a].material].texture ? 3 : -3;
        if (length != previous) {
            if (n == (int)(sizeof(packet->runs) / sizeof(*packet->runs)))
                return 0;
            packet->runs[n++] = 0;
            previous = length;
        }
        packet->runs[n - 1] += length;
    }
    if (n == 1 && previous < 0)
        packet->data[12][3] = 0;
    return n > 1 ? n : 0;
}

// Small frame constants and material lookup table are shared between
// WebGL 2 and OpenGL 3.3. No serialization of the original scene is needed.
int port_accelerate(const void* points, int vertices, const void* faces, int count) {
    if (!screen.hardware)
        return 0;
    static PortPacket packet;
    packet.points = points;
    packet.faces = faces;
    packet.vertices = vertices;
    packet.indices = count * 3;
    packet.materials = view.materials + view.waters;
    packet.texels = view.texels;
    packet.texel_count = view.texel_count;
    packet.atlas = view.atlas;
    float(*p)[4] = packet.data;
    const Texture pano = view.dome.image;
    put(p[162], vec(pano.offset % 2048, pano.offset / 2048, pano.width), pano.height);
    memcpy(p[163], &view.dome.control, sizeof(Vec4));
    memcpy(p[164], view.dome.diffuse, sizeof(view.dome.diffuse));
    const Texture grid = view.baked.layout;
    memcpy(p[173], &view.baked.origin, sizeof(Vec4));
    memcpy(p[174], &view.baked.inverse, sizeof(Vec4));
    p[174][3] = grid.offset / 2048;
    put(p[175], vec(grid.offset % 2048, grid.width, grid.height), grid.flags);
    put(p[0], view.eye, view.ortho);
    put(p[1], view.forward, view.focal);
    put(p[2], view.right, screen.width);
    put(p[3], view.up, screen.height);
    put(p[4], scale(view.top, 1 / 255.0f), view.mode);
    put(p[5], scale(view.horizon, 1 / 255.0f), view.fog);
    put(p[6], scale(view.ground, 1 / 255.0f), view.flash);
    put(p[7], view.sun, view.overcast);
    put(p[8], vec(view.time, view.wind, view.lights), view.trails);
    V3 axis = fabsf(view.sun.y) < 0.98f ? vec(0, 1, 0) : vec(0, 0, 1);
    V3 right = unit(cross(view.sun, axis)), up = cross(view.sun, right);
    V3 t = sub(view.target, view.eye);
    float half = clampf(sqrtf(dot(t, t)) * 1.35f, 8, 65);
    float texel = 2 * half / SHADOW_SIZE;
    float u = dot(view.target, right) / texel, v = dot(view.target, up) / texel;
    V3 origin = add(view.target,
                    add(scale(right, texel * (roundf(u) - u)), scale(up, texel * (roundf(v) - v))));
    put(p[9], scale(right, 1 / half),
        view.lights && !view.light[0].kind && view.overcast < 0.96f &&
            dot(view.light[0].energy, view.light[0].energy) > 0);
    put(p[10], scale(up, 1 / half), 1 / 140.0f);
    put(p[11], origin, texel);
    put(p[14], vec(view.aperture * view.focal, view.focus > 0 ? 1 / view.focus : 0, view.daylight), view.beams);
    put(p[15], scale(view.solar, 1 / 255.0f), view.stars);
    put(p[12], vec(tenon_port_option(EFFECTS), view.waters, view.materials), 0);
    for (int i = 0; i < view.trails; ++i) {
        const Trail* w = view.wake + i;
        put(p[16 + 2 * i], vec(w->x, w->z, w->scale), w->power);
        int slot = 0;
        for (int j = 0; j < view.waters; j++)
            if (view.water[j].object == w->object)
                slot = j + 1;
        put(p[17 + 2 * i], vec(w->dx, w->dz, slot), 0);
    }
    for (int i = 0; i < view.lights; ++i) {
        const Lamp* a = view.light + i;
        put(p[32 + 4 * i], a->p, a->kind);
        put(p[33 + 4 * i], a->d, a->range2);
        put(p[34 + 4 * i], a->energy, a->spread);
        put(p[35 + 4 * i], vec(a->inner, a->outer, a->scatter), view.fog_start);
    }
    unsigned features = 0;
    for (int i = 0; i < view.materials; ++i) {
        const Paint* m = view.paint + i;
        const Texture* t = m->texture;
        put(packet.table[i][0], m->base, m->metal);
        put(packet.table[i][1], m->emission, m->rough);
        int maps = 0;
        for (int slot = 0; t && slot < MAP_COUNT; slot++) {
            if (!t[slot].width)
                continue;
            maps |= 1 << slot;
            const Mapping op = m->mapping[slot];
            const Texture image = t[slot];
            unsigned flags = (image.flags & 255u) | ((image.flags & MAP_UV1) ? 256u : 0);
            float strength = image.flags & 32u ? ((image.flags >> 8) & 65535u) / 1024.0f : 1.0f;
            float(*row)[4] = packet.table[i] + 2 + slot * 3;
            put(row[0], vec(image.offset % 8192, image.offset / 8192, image.width), image.height);
            put(row[1], vec(flags, strength, op.rotation_mask.x), op.rotation_mask.y);
            put(row[2], vec(op.uv.x, op.uv.y, op.uv.z), op.uv.w);
        }
        bool masked = t && (t->flags & MAP_ALPHA);
        bool blended = t && (t->flags & MAP_BLEND);
        features |= maps | (masked ? 32 : 0);
        put(packet.table[i][17],
            vec(masked ? m->mapping->rotation_mask.z : 0, masked ? m->mapping->rotation_mask.w : 1,
                maps),
            blended);
    }
    for (int i = 0; i < view.waters; i++) {
        int index = view.materials + i;
        const Liquid* w = view.water + i;
        put(packet.table[index][0], vec(w->kind, w->level, w->flow), w->foam);
        put(packet.table[index][1], w->tint, w->impact);
        put(packet.table[index][2], w->absorption, 0);
    }
    p[12][3] = (float)features;
    const TenonGrade* g = &view.grade;
    put(p[160], vec(g->gain, g->slope, g->saturation), g->vignette);
    put(p[161], vec(g->red, g->blue, g->bloom), view.filmic ? 2 : view.graded);
    // The last rows of the same texture hold four visible particles each.
    _Static_assert(MAX_MATERIALS + 128 + (MAX_VOLUMES + 3) / 4 <= 512, "particle rows");
    _Static_assert(sizeof(Volume) == 12 * sizeof(float), "particle packing");
    put(p[13], vec(particle_count, packet.materials, view.transparent * 3),
        groups(&packet, points, faces, count));
    for (int i = 0; i < particle_count; i++) {
        float(*out)[4] = packet.table[packet.materials + i / 4] + 4 * (i % 4);
        memcpy(out, &particles[i].volume, sizeof(Volume));
        memcpy(out + 3, &particles[i].bounds, sizeof(Vec4));
    }
    packet.materials += (particle_count + 3) / 4;
    return port_gpu_frame(&packet);
}
