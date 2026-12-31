#include "assets/atlas.h"
#include "assets/regions.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s\n", __LINE__, #expr);                                          \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

extern const uint32_t* tenon_texture_chain(int64_t id, uint32_t dims[2]);

int main(int argc, char** argv) {
    CHECK(argc == 4);
    const char *png = argv[1], *hdr = argv[2];
    const int64_t world = tenon_regions_open(2048, 128);
    CHECK(world > 0 && tenon_regions_add(world, 0, png) && tenon_regions_add(world, 0, hdr));
    CHECK(tenon_regions_add(world, 1, argv[3]) && tenon_regions_tick(world, 0, -1) == 1);
    CHECK(tenon_regions_select(world));
    const uint64_t serial = region_serial(png);
    CHECK(serial && serial != region_serial(hdr));

    const int64_t donor = tenon_texture_create();
    CHECK(tenon_texture_load(donor, 2, 0, png));
    const int64_t probe = tenon_texture_create();
    /** A partially written chain must be invisible to the next scene. */
    CHECK(tenon_texture_load(probe, 3, 0, png) && tenon_texture_pending(probe, 0) > 0);
    tenon_texture_release(probe);
    uint32_t dims[2];
    CHECK(tenon_texture_chain(donor, dims) && tenon_texture_dome(donor, hdr, 0, 0));
    const Atlas* old = get_atlas(donor);
    const uint32_t pixels = (uint32_t)mip_size(dims[0], dims[1]);
    const uint32_t dome = old->count - pixels;

    const int64_t linear = tenon_texture_create();
    CHECK(tenon_texture_load(linear, 1, 3, png) && tenon_texture_pending(linear, 0) > 0);
    tenon_texture_release(linear);
    CHECK(tenon_regions_metric(world, 16) == 0);
    const int64_t next = tenon_texture_create();
    CHECK(tenon_texture_dome(next, hdr, 90, 1) && tenon_texture_load(next, 5, 2, png));
    CHECK(!tenon_texture_pending(next, 0));
    CHECK(tenon_texture_load(next, 6, 0, png));
    const Atlas* now = get_atlas(next);
    CHECK(now->count == old->count && now->maps[5][2].offset == dome &&
          now->maps[6][0].offset == dome);
    CHECK(now->dome.image.offset == 0 && now->dome.image.flags == old->dome.image.flags - pixels);
    CHECK(now->dome.control.z == 2 && fabs(now->dome.control.x) < 1e-6 && now->dome.control.y == 1);
    CHECK(!memcmp(old->pixels, now->pixels + dome, pixels * 4));
    CHECK(!memcmp(old->pixels + pixels, now->pixels, dome * 4));
    CHECK(!memcmp(old->dome.diffuse, now->dome.diffuse, sizeof(now->dome.diffuse)));
    CHECK(tenon_regions_metric(world, 16) == 2 && tenon_regions_total(17) == old->count * 4u);
    TexDelta plan = atlas_delta(now);
    CHECK(plan.count == 2 && tex_matches(plan, old->revision, old->count * 4));
    CHECK(plan.ranges[0].src == pixels * 4 && !plan.ranges[0].dst &&
          plan.ranges[0].bytes == dome * 4);
    CHECK(!plan.ranges[1].src && plan.ranges[1].dst == dome * 4 &&
          plan.ranges[1].bytes == pixels * 4);
    CHECK(!tex_matches(plan, now->revision, old->count * 4));
    const uint32_t* storage = old->pixels;
    uint32_t revision = old->revision, table = old->dome.image.flags;
    tenon_texture_retire(donor, next);
    CHECK(!get_atlas(donor) && get_atlas(next) == now && now->pixels == storage);
    CHECK(now->revision == revision && !atlas_delta(now).count);
    CHECK(now->maps[5][2].offset == 0 && now->maps[6][0].offset == 0);
    CHECK(now->dome.image.offset == pixels && now->dome.image.flags == table);
    CHECK(now->dome.control.z == 2 && now->dome.control.y == 1);
    CHECK(tenon_texture_load(next, 7, 0, png) && now->maps[7][0].offset == 0);

    /** A same-size successor with an independently decoded prefix has a gap
     * in its transfer plan. Keep every descriptor and its own backing store. */
    const int64_t source = tenon_texture_create(), mixed = tenon_texture_create();
    CHECK(tenon_texture_dome(source, hdr, 0, 0) && tenon_texture_load(source, 0, 0, png));
    CHECK(tenon_regions_select(0));
    CHECK(tenon_texture_load(mixed, 0, 0, png) && tenon_texture_chain(mixed, dims));
    CHECK(tenon_regions_select(world) && tenon_texture_dome(mixed, hdr, 0, 0));
    const Atlas* part = get_atlas(mixed);
    storage = part->pixels;
    CHECK(part->count == get_atlas(source)->count && part->inherited.count == 1);
    CHECK(part->inherited.previous == get_atlas(source)->revision);
    tenon_texture_retire(source, mixed);
    CHECK(part->pixels == storage && part->maps[0][0].offset == 0 &&
          part->dome.image.offset == pixels);
    tenon_texture_release(mixed);
    const int64_t hits = tenon_regions_metric(world, 16);
    CHECK(hits == 5);

    /** A combined base+opacity chain has its own identity. A second mask
     * on top is another multiplication and cannot reuse the first result. */
    CHECK(tenon_texture_opacity(next, 6, png) == 1);
    CHECK(now->maps[5][2].offset != now->maps[6][0].offset);
    int filtered = tenon_texture_filter(next);
    if (filtered == 2) {
        /** Reference builds let the Bid caller write the reduced levels. */
        for (uint32_t i = dims[0] * dims[1]; i < pixels; i++)
            CHECK(tenon_texture_write(next, (int)i, i));
        CHECK(tenon_texture_commit(next));
    } else
        CHECK(filtered == 1);
    const int64_t peer = tenon_texture_create();
    CHECK(tenon_texture_load(peer, 0, 0, png) && tenon_texture_load(peer, 1, 0, png));
    CHECK(tenon_texture_opacity(peer, 0, png) && !tenon_texture_pending(peer, 0));
    CHECK(tenon_texture_opacity(peer, 1, png) && !tenon_texture_pending(peer, 0));
    const Atlas* combined = get_atlas(peer);
    CHECK(combined->maps[1][0].offset == pixels && combined->maps[0][0].offset == pixels);
    CHECK(combined->count == 2 * pixels && tenon_regions_metric(world, 16) == hits + 2);
    CHECK(!memcmp(combined->pixels + pixels, now->pixels + now->maps[6][0].offset, pixels * 4));
    CHECK(tenon_texture_opacity(peer, 1, png) && tenon_texture_pending(peer, 0) > 0);
    tenon_texture_release(peer);

    /** Force eviction and reuse the source path. The next cache generation
     * must never inherit stale content, even if its donor is still live. */
    CHECK(tenon_regions_select(0) && !region_serial(png));
    CHECK(tenon_regions_tick(world, 1, -1) == 1 && tenon_regions_metric(world, 3) == 2);
    CHECK(tenon_regions_tick(world, 0, -1) == 1 && tenon_regions_select(world));
    CHECK(region_serial(png) && serial != region_serial(png));
    const int64_t cold = tenon_texture_create();
    CHECK(tenon_texture_load(cold, 0, 0, png) && tenon_texture_pending(cold, 0) > 0);
    CHECK(tenon_regions_metric(world, 16) == hits + 2);
    tenon_texture_release(cold);
    tenon_regions_close(world);
    CHECK(!region_serial(png) && !tenon_regions_total(17));
    tenon_texture_release(next);
    return 0;
}
