#include "snapshot.h"
#include <math.h>

static bool write_image(const Frame* frame, const Texture* tex, const char* dir, int index) {
    if ((uint64_t)tex->offset + (uint64_t)tex->width * tex->height > frame->texel_count)
        return false;
    char name[40];
    snprintf(name, sizeof(name), "map_%d.png", index);
    FILE* file = snapshot_file(dir, name);
    if (!file)
        return false;
    bool ok = snapshot_png(file, tex->width, tex->height, frame->texels + tex->offset);
    return fclose(file) == 0 && ok;
}

static void texture(FILE* out, const char* name, int index, const Texture* map, const Mapping* op,
                    int slot) {
    if (!map->width)
        return;
    fprintf(out, ",\"%s\":{\"index\":%d", name, index);
    if (map->flags & MAP_UV1)
        fputs(",\"texCoord\":1", out);
    if (map->flags & MAP_TRANSFORM) {
        Vec4 v = op[slot].uv, r = op[slot].rotation_mask;
        fprintf(out,
                ",\"extensions\":{\"KHR_texture_transform\":{\"offset\":[%.9g,%.9g],"
                "\"scale\":[%.9g,%.9g],\"rotation\":%.9g}}",
                v.x, v.y, v.z, v.w, atan2f(r.y, r.x));
    }
    if (slot >= 3 && (map->flags & 32))
        fprintf(out, ",\"%s\":%.9g", slot == 3 ? "scale" : "strength",
                ((map->flags >> 8) & 65535u) / 1024.0);
    fputc('}', out);
}

static void material(FILE* out, const Material* m, const Mapping* op, int* maps) {
    Vec4 a = m->color, e = m->emission, s = m->surface;
    Vec4 medium = m->absorption;
    bool masked = (m->maps->flags & MAP_MASK) != 0;
    bool blended = (m->maps->flags & MAP_BLEND) != 0;
    float alpha = masked || blended ? op->rotation_mask.w : 1;
    float strength = fmaxf(1, fmaxf(e.x, fmaxf(e.y, e.z)));
    fprintf(out,
            "{\"doubleSided\":%s,\"pbrMetallicRoughness\":{"
            "\"baseColorFactor\":[%.9g,%.9g,%.9g,%.9g],"
            "\"metallicFactor\":%.9g,\"roughnessFactor\":%.9g",
            medium.w > 0 ? "false" : "true", a.x, a.y, a.z, alpha, a.w, e.w);
    texture(out, "baseColorTexture", maps[0], m->maps, op, 0);
    texture(out, "metallicRoughnessTexture", maps[1], m->maps + 1, op, 1);
    fprintf(out, "},\"emissiveFactor\":[%.9g,%.9g,%.9g]", e.x / strength, e.y / strength,
            e.z / strength);
    if (blended)
        fprintf(out, ",\"alphaMode\":\"BLEND\"");
    if (masked)
        fprintf(out, ",\"alphaMode\":\"MASK\",\"alphaCutoff\":%.9g", op->rotation_mask.z);
    texture(out, "emissiveTexture", maps[2], m->maps + 2, op, 2);
    texture(out, "normalTexture", maps[3], m->maps + 3, op, 3);
    texture(out, "occlusionTexture", maps[4], m->maps + 4, op, 4);
    fprintf(out,
            ",\"extensions\":{\"KHR_materials_emissive_strength\":{\"emissiveStrength\":%.9g},"
            "\"KHR_materials_transmission\":{\"transmissionFactor\":%.9g},"
            "\"KHR_materials_ior\":{\"ior\":%.9g}",
            strength, s.x, s.y);
    if (medium.w > 0) {
        double d = medium.w;
        fprintf(out,
                ",\"KHR_materials_volume\":{\"thicknessFactor\":1,"
                "\"attenuationColor\":[%.9g,%.9g,%.9g],\"attenuationDistance\":%.9g}",
                exp(-d * medium.x), exp(-d * medium.y), exp(-d * medium.z), d);
    }
    fputs("}}", out);
}

static unsigned wrap(unsigned f) {
    return (f & 3) == 2 ? 33648 : (f & 3) == 1 ? 33071 : 10497;
}

bool snapshot_materials(FILE* out, const Frame* f, const char* dir) {
    Texture unique[MAX_MATERIALS * MAP_COUNT];
    int count = 0;
    fputs("\"extensionsUsed\":[\"KHR_materials_emissive_strength\",\"KHR_materials_transmission\","
          "\"KHR_materials_ior\"",
          out);
    for (unsigned i = 0; i < f->material_count; ++i) {
        if (f->scene.materials[i].absorption.w > 0) {
            fputs(",\"KHR_materials_volume\"", out);
            break;
        }
    }
    bool transforms = false;
    for (unsigned i = 0; i < f->material_count; ++i)
        for (unsigned k = 0; k < MAP_COUNT; ++k)
            transforms |= (f->scene.materials[i].maps[k].flags & MAP_TRANSFORM) != 0;
    if (transforms)
        fputs(",\"KHR_texture_transform\"", out);
    if (f->scene.light_count)
        fputs(",\"KHR_lights_punctual\"", out);
    fputs("],\n\"materials\":[", out);
    for (uint32_t i = 0; i < f->material_count; i++) {
        const Material* m = f->scene.materials + i;
        int indices[MAP_COUNT] = {0};
        for (int slot = 0; slot < MAP_COUNT; slot++) {
            Texture t = m->maps[slot];
            if (!t.width)
                continue;
            int k = 0;
            while (k < count &&
                   (unique[k].offset != t.offset || (unique[k].flags & 31) != (t.flags & 31)))
                ++k;
            if (k == count) {
                if (!write_image(f, &t, dir, k))
                    return false;
                unique[count++] = t;
            }
            indices[slot] = k;
        }
        if (i)
            fputc(',', out);
        material(out, m, f->scene.mapping[i], indices);
    }
    fputs("],\n", out);
    if (count) {
        fputs("\"images\":[", out);
        for (int i = 0; i < count; i++)
            fprintf(out, "%s{\"uri\":\"map_%d.png\"}", i ? "," : "", i);
        fputs("],\n\"textures\":[", out);
        for (int i = 0; i < count; i++)
            fprintf(out, "%s{\"source\":%d,\"sampler\":%d}", i ? "," : "", i, i);
        fputs("],\n\"samplers\":[", out);
        for (int i = 0; i < count; i++) {
            unsigned flags = unique[i].flags;
            fprintf(out, "%s{\"magFilter\":%u,\"wrapS\":%u,\"wrapT\":%u}", i ? "," : "",
                    flags & 16 ? 9728 : 9729, wrap(flags), wrap(flags >> 2));
        }
        fputs("],\n", out);
    }
    return !ferror(out);
}
