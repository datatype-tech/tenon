#define _POSIX_C_SOURCE 200809L
#include "../render.h"
#include "tangent.h"
#include <locale.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    uint32_t start, count, object, material;
    float min[3], max[3];
} Mesh;

FILE* snapshot_file(const char* directory, const char* name) {
    size_t n = strlen(directory) + strlen(name) + 2;
    char* path = malloc(n);
    if (!path)
        return NULL;
    snprintf(path, n, "%s/%s", directory, name);
    FILE* file = fopen(path, "wbx");
    free(path);
    return file;
}

/** Keep object boundaries for editing and independent LOD selection.
 * The source is the actual posed render mesh, in glTF's Y-up metre convention. */
static uint32_t vertices(FILE* bin, const Frame* f, Mesh* groups, unsigned width) {
    uint32_t n = 0;
    Mesh* mesh = NULL;
    for (uint32_t i = 0; i < f->triangles * 3; i++) {
        Vertex v = f->vertices[i];
        Vec4 p = v.position, norm = v.normal;
        Vec4 t = tangent(f->vertices + i - i % 3, norm, &f->scene);
        float data[] = {
            p.x, p.y, p.z, norm.x, norm.y,         norm.z,        v.coordinate.x, v.coordinate.y,
            t.x, t.y, t.z, t.w,    v.coordinate.z, v.coordinate.w};
        if (fwrite(data, width, 1, bin) != 1)
            return 0;
        if (!mesh || mesh->object != (uint32_t)norm.w || mesh->material != (uint32_t)p.w) {
            mesh = groups + n++;
            *mesh = (Mesh){i, 0, (uint32_t)norm.w, (uint32_t)p.w, {p.x, p.y, p.z}, {p.x, p.y, p.z}};
        }
        for (unsigned k = 0; k < 3; k++) {
            mesh->min[k] = fminf(mesh->min[k], data[k]);
            mesh->max[k] = fmaxf(mesh->max[k], data[k]);
        }
        mesh->count++;
    }
    return n;
}

static void geometry(FILE* out, Mesh* groups, unsigned n, unsigned bytes, unsigned width) {
    const unsigned attrs = width == 56 ? 5 : 4;
    fprintf(out,
            "\"buffers\":[{\"uri\":\"scene.bin\",\"byteLength\":%u}],\n"
            "\"bufferViews\":[{\"buffer\":0,\"byteStride\":%u,\"byteLength\":%u,"
            "\"target\":34962}],\n\"accessors\":[",
            bytes, width, bytes);
    for (unsigned i = 0; i < n; i++) {
        Mesh* m = groups + i;
        const unsigned stride[] = {0, 12, 24, 32, 48}, dims[] = {3, 3, 2, 4, 2};
        for (unsigned k = 0; k < attrs; k++) {
            fprintf(out,
                    "%s{\"bufferView\":0,\"byteOffset\":%u,\"componentType\":5126,"
                    "\"count\":%u,\"type\":\"VEC%u\"",
                    i || k ? "," : "", m->start * width + stride[k], m->count, dims[k]);
            if (k == 0)
                fprintf(out, ",\"min\":[%.9g,%.9g,%.9g],\"max\":[%.9g,%.9g,%.9g]", m->min[0],
                        m->min[1], m->min[2], m->max[0], m->max[1], m->max[2]);
            fputc('}', out);
        }
    }
    fputs("],\n\"meshes\":[", out);
    for (unsigned i = 0; i < n; i++) {
        unsigned first = i * attrs;
        fprintf(out,
                "%s{\"name\":\"T_%u_%u\",\"primitives\":[{\"material\":%u,"
                "\"attributes\":{\"POSITION\":%u,\"NORMAL\":%u,\"TEXCOORD_0\":%u,\"TANGENT\":%u",
                i ? "," : "", groups[i].object, i, groups[i].material, first, first + 1, first + 2,
                first + 3);
        if (attrs == 5)
            fprintf(out, ",\"TEXCOORD_1\":%u", first + 4);
        fputs("}}]}", out);
    }
    fputs("],\n\"nodes\":[", out);
    for (unsigned i = 0; i < n; i++)
        fprintf(out, "{\"name\":\"T_%u_%u\",\"mesh\":%u},", groups[i].object, i, i);
}

static bool write_snapshot(const Frame* f, const char* directory, Mesh* groups) {
    FILE* bin = snapshot_file(directory, "scene.bin");
    if (!bin)
        return false;
    unsigned width = 48;
    for (unsigned i = 0; i < f->material_count; ++i)
        if (f->scene.materials[i].maps[0].flags & MAP_SECONDARY)
            width = 56;
    uint32_t n = vertices(bin, f, groups, width);
    if (fclose(bin) || !n)
        return false;
    FILE* out = snapshot_file(directory, "scene.gltf");
    if (!out)
        return false;
    fputs("{\"asset\":{\"version\":\"2.0\",\"generator\":\"Tenon\"},\n", out);
    bool ok = snapshot_materials(out, f, directory);
    if (ok) {
        geometry(out, groups, n, f->triangles * 3 * width, width);
        snapshot_stage(out, &f->scene, n);
    }
    ok = ok && !ferror(out);
    return fclose(out) == 0 && ok;
}

int32_t tenon_rt_snapshot(int64_t id, const char* directory) {
    Frame* f = rt_frame(id);
    if (!f || !f->camera_set || !f->triangles || !directory || !directory[0])
        return 0;
    Mesh* groups = calloc(f->triangles, sizeof(*groups));
    locale_t locale = newlocale(LC_NUMERIC_MASK, "C", (locale_t)0);
    if (!locale || !groups) {
        if (locale)
            freelocale(locale);
        free(groups);
        return 0;
    }
    locale_t previous = uselocale(locale);
    bool ok = write_snapshot(f, directory, groups);
    uselocale(previous);
    freelocale(locale);
    free(groups);
    return ok;
}
