#include "monitor.h"
#include "../../native/assets/page_pressure.h"
#include "inspect.h"
#include "draw.h"
#include "gpu.h"
#include "resident.h"
#include "velocity.h"
#include "scene_delta.h"
#include "particles.h"
#include "trace.h"
#include "sampling.h"
#include "hold.h"
#include <string.h>

static void put(float* p, V3 v, float w) {
    p[0] = v.x;
    p[1] = v.y;
    p[2] = v.z;
    p[3] = w;
}

// Buffer order follows 00_data.wgsl. The atlas and geometry are uploaded
// only when they change. Material edits remain visible every frame.
int port_accelerate(const void* points, int vertices, const void* faces, int count) {
    _Static_assert(sizeof(Point) == 48 && sizeof(PhotoNode) == 32, "tracing layout");
    static PortPacket packet;
    static int phase, aa;
    const TraceGrid grid = trace_grid();
    int w = grid.width, h = grid.height;
    int pitch = (w + 63) & ~63;
    int requested = port_channel ? 0 : tenon_port_option(ANTIALIAS);
    bool compatible = aa == requested && packet.width == (unsigned)w &&
                      packet.height == (unsigned)h && packet.data[10][2] == grid.columns &&
                      packet.data[10][3] == grid.rows;
    int tracking = compatible && phase && requested == 2 ? previous_view.age : 0;
    if (!trace_stationary || !compatible)
        phase = 0;
    aa = requested;
    int materials = view.materials + view.waters;
    packet.width = w;
    packet.height = h;
    packet.pitch = pitch;
    packet.geometry = geometry_revision;
    packet.motion = motion_packet();
    packet.atlas = view.texel_revision;
    packet.updates = atlas_delta(get_atlas(view.atlas));
    packet.input[0] = packet.data;
    packet.input[1] = points;
    packet.input[2] = faces;
    packet.input[3] = world.nodes;
    packet.input[4] = world.ids;
    packet.input[5] = view.texels;
    packet.bytes[1] = vertices * sizeof(Point);
    packet.bytes[2] = count * sizeof(Face);
    packet.bytes[3] = world.nodes_used * sizeof(PhotoNode);
    packet.bytes[4] = count * sizeof(int);
    packet.bytes[5] = view.texel_count * sizeof(uint32_t);
    packet.bytes[6] = w * h * sizeof(Vec4);
    // Pack TAA history, then the light reference after the presented image.
    // Even with all four planes 3840x2160 fits a 128 MiB storage binding.
    bool shadows = trace_spread(aa);
    int planes = (aa == 2 ? 2 : 0) + shadows;
    packet.bytes[7] = (pitch + planes * w) * h * sizeof(uint32_t);
    float(*p)[4] = packet.data;
    const Texture pano = view.dome.image;
    put(p[162], vec(pano.offset % 2048, pano.offset / 2048, pano.width), pano.height);
    memcpy(p[163], &view.dome.control, sizeof(Vec4));
    memcpy(p[164], view.dome.diffuse, sizeof(view.dome.diffuse));
    const Texture baked = view.baked.layout;
    memcpy(p[173], &view.baked.origin, sizeof(Vec4));
    memcpy(p[174], &view.baked.inverse, sizeof(Vec4));
    p[174][3] = baked.offset / 2048;
    put(p[175], vec(baked.offset % 2048, baked.width, baked.height), baked.flags);
    put(p[0], view.eye, view.ortho);
    put(p[1], view.forward, view.focal);
    put(p[2], view.right, screen.width);
    put(p[3], view.up, screen.height);
    put(p[4], scale(view.top, 1 / 255.0f), view.mode);
    put(p[5], scale(view.horizon, 1 / 255.0f), view.fog);
    put(p[6], scale(view.ground, 1 / 255.0f), view.flash);
    put(p[7], view.sun, view.overcast);
    put(p[8], vec(view.time, view.wind, view.lights), view.trails);
    put(p[9], vec(world.nodes_used, port_channel, phase), pitch);
    int limit = grid.passes * (aa == 2 ? 8 : 1);
    bool cached = phase >= limit && trace_idle >= limit;
    // Share one permutation with the CPU. Bits 16..19 give the active
    // pixel, the low 16 describe coverage. Binary32 holds both exactly.
    for (int j = 1; j <= 4; j++)
        for (int i = 1; i <= 4; i++) {
            int slot = tracking ? moving_slot(i, j, tracking) : trace_slot(i, j, phase);
            p[179 + j][i - 1] = (slot << 16) | trace_mask(i, j, phase, tracking);
        }
    const ShadowKernel kernel = shadow_kernel(grid, phase, aa);
    // A lens, bloom or warped sampling reads other pixels. Filter visibility
    // once before any cross-pixel lookups, leaving raw TAA history untouched.
    bool lens = view.aperture > 0 || ((view.filmic || view.graded) && view.grade.bloom > 0);
    bool warp = tenon_port_option(FILTER) == 1 && tenon_port_option(FILTER_GAIN) > 0;
    bool fixed = tracking && previous_view.fixed;
    put(p[184], vec(kernel.step, kernel.neighbors, kernel.center),
        shadows && (lens || warp || (fixed && grid.passes == 1)));
    p[185][1] = fixed;
    p[185][2] = view.fog_start;
    phase = 1 + phase % 1048576;
    put(p[10], vec(w, h, grid.columns), grid.rows);
    put(p[11], vec(aa, tenon_port_option(FILTER), tenon_port_option(FILTER_GAIN) * .01f), 0);
#ifdef __wasm__
    p[11][3] = 1;
#endif
    put(p[14], vec(view.aperture * view.focal, view.focus > 0 ? 1 / view.focus : 0, view.daylight),
        view.beams);
    put(p[15], scale(view.solar, 1 / 255.0f), view.stars);
    put(p[12], vec(tenon_port_option(EFFECTS), tenon_port_option(ANISOTROPY), view.materials), 0);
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
    unsigned features = shadows ? 64u : 0;
    for (int i = 0; i < view.materials; ++i) {
        const Paint* m = view.paint + i;
        const Texture* t = m->texture;
        put(packet.table[i][0], m->base, m->metal);
        put(packet.table[i][1], m->emission, m->rough);
        const Pattern pattern = m->pattern ? *m->pattern : (Pattern){0};
        put(packet.table[i][18], vec(m->transmit, m->ior, m->f0), pattern.kind);
        put(packet.table[i][19], m->absorption, m->scale);
        put(packet.table[i][20], pattern.tint, pattern.amount);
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
            if (image.flags & MAP_TILED)
                flags |= 512u;
            float strength = image.flags & 32u ? ((image.flags >> 8) & 65535u) / 1024.0f : 1.0f;
            float(*row)[4] = packet.table[i] + 2 + slot * 3;
            put(row[0], vec(image.offset % 8192, image.offset / 8192, image.width), image.height);
            put(row[1], vec(flags, strength, op.rotation_mask.x), op.rotation_mask.y);
            put(row[2], vec(op.uv.x, op.uv.y, op.uv.z), op.uv.w);
        }
        bool masked = t && (t->flags & MAP_ALPHA);
        bool blended = t && (t->flags & MAP_BLEND);
        features |= maps | (masked ? 32 : 0) | (blended ? 128 : 0);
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
    put(p[176], previous_view.eye, tracking);
    put(p[177], previous_view.forward, previous_view.focal);
    TraceOffset shift = trace_shift(tracking);
    put(p[178], previous_view.right, shift.x);
    put(p[179], previous_view.up, shift.y);
    put(p[160], vec(g->gain, g->slope, g->saturation), g->vignette);
    put(p[161], vec(g->red, g->blue, g->bloom), view.filmic ? 2 : view.graded);
    // Each final table row packs up to four visible particles.
    _Static_assert(MAX_MATERIALS + 128 + (MAX_VOLUMES + 3) / 4 <= 512, "particle rows");
    _Static_assert(sizeof(Volume) == 12 * sizeof(float), "particle packing");
    put(p[13], vec(particle_count, materials, cached), grid.passes);
    for (int i = 0; i < particle_count; i++) {
        float(*out)[4] = packet.table[materials + i / 4] + 4 * (i % 4);
        memcpy(out, &particles[i].volume, sizeof(Volume));
        memcpy(out + 3, &particles[i].bounds, sizeof(Vec4));
    }
    materials += (particle_count + 3) / 4;
    packet.bytes[0] = sizeof(packet.data) + materials * sizeof(packet.table[0]);
    if (!port_schedule_pages(&packet, port_pressure.binding))
        return -1;
    hold_gpu(&packet);
    velocity_packet(&packet, port_remap());
#ifndef __wasm__
    port_metrics_grid((int)p[9][2], grid.passes, cached, p[176][3] != 0);
#endif
    return port_gpu_frame(&packet);
}
