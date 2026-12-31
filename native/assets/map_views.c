#include "mipstream.h"
#include <string.h>

/** Select an authored static or streamed map in this atlas. Resolve one hop, so two materials can
 * exchange a slot without feeding either rendered descriptor back into the other.
 * The image remains in the original atlas. No file I/O or pixel copies are needed.
 * @return 0 on invalid input, 1 when changed, 2 when already selected.
 */
int32_t tenon_texture_route(int64_t id, int32_t target, int32_t slot, int32_t source) {
    Atlas* a = get_atlas(id);
    if (!a || a->pending || (unsigned)target >= MAX_MATERIALS || (unsigned)slot >= MAP_COUNT ||
        source < -1 || source >= MAX_MATERIALS)
        return 0;
    if (source == -1)
        source = (int32_t)a->defaults[target][slot] - 1;
    else if (source == target)
        source = -1;
    if (source >= 0 && !a->maps[source][slot].width && !(a->pool && a->pool->links[source][slot]))
        return 0;
    if (a->sources[target][slot] == source + 1)
        return 2;
    a->sources[target][slot] = (uint16_t)(source + 1);
    if (source < 0)
        a->routed[target] &= (uint8_t) ~(1u << slot);
    else
        a->routed[target] |= (uint8_t)(1u << slot);
    return 1;
}

/** Set the level's initial binding, so a rule can always restore that exact slot. */
int32_t tenon_texture_define(int64_t id, int32_t target, int32_t slot, int32_t source) {
    if (source < 0 || source == target || !tenon_texture_route(id, target, slot, source))
        return 0;
    Atlas* a = get_atlas(id);
    a->defaults[target][slot] = (uint16_t)(source + 1);
    return 1;
}

/** Resolve descriptors at submission, after all mip updates. Image coordinates, sampler
 * and gain travel with the image. Coverage mode and cutout controls belong to the target.
 * @param target Valid material index in the atlas.
 * @param maps Destination texture descriptors for one material.
 * @param uv Destination mapping descriptors for one material.
 */
void atlas_views(const Atlas* a, unsigned target, Texture* maps, Mapping* uv) {
    memcpy(maps, a->maps[target], sizeof(a->maps[target]));
    memcpy(uv, a->mapping[target], sizeof(a->mapping[target]));
    if (!a->routed[target])
        return;
    for (unsigned k = 0; k < MAP_COUNT; ++k) {
        unsigned index = a->sources[target][k];
        if (!index)
            continue;
        maps[k] = a->maps[index - 1][k];
        uv[k] = a->mapping[index - 1][k];
        if (k == 0) {
            maps[k].flags = (maps[k].flags & ~MAP_ALPHA) | (a->maps[target][0].flags & MAP_ALPHA);
            uv[k].rotation_mask.z = a->mapping[target][0].rotation_mask.z;
            uv[k].rotation_mask.w = a->mapping[target][0].rotation_mask.w;
        }
    }
}
