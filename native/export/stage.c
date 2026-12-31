#include "snapshot.h"
#include <math.h>

static double length(Vec4 v) {
    return sqrt((double)v.x * v.x + (double)v.y * v.y + (double)v.z * v.z);
}

static void vector(FILE* out, Vec4 v, double scale) {
    fprintf(out, "%.9g,%.9g,%.9g", v.x * scale, v.y * scale, v.z * scale);
}

static Vec4 cross(Vec4 u, Vec4 v) {
    return (Vec4){u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x, 0};
}

static void light_node(FILE* out, Light l, unsigned i) {
    Vec4 z = {-l.direction.x, -l.direction.y, -l.direction.z, 0};
    Vec4 axis = fabs(z.y) > 0.9 ? (Vec4){1, 0, 0, 0} : (Vec4){0, 1, 0, 0};
    Vec4 x = cross(axis, z);
    Vec4 y = cross(z, x);
    fprintf(out,
            "{\"name\":\"Light_%u\",\"extensions\":{\"KHR_lights_punctual\":"
            "{\"light\":%u}},\"matrix\":[",
            i, i);
    vector(out, x, 1 / length(x));
    fputs(",0,", out);
    vector(out, y, 1 / length(y));
    fputs(",0,", out);
    vector(out, z, 1 / length(z));
    fputs(",0,", out);
    vector(out, l.position, 1);
    fputs(",1]},", out);
}

static void punctual(FILE* out, const Scene* s) {
    if (!s->light_count)
        return;
    fputs("\"extensions\":{\"KHR_lights_punctual\":{\"lights\":[", out);
    for (unsigned i = 0; i < s->light_count; i++) {
        Light l = s->lights[i];
        int kind = (int)l.position.w;
        /** glTF has no rectangle. Other readers see a point, Tenon metadata keeps both sides below. */
        const char* type = kind == 0 ? "directional" : kind == 2 ? "spot" : "point";
        double power = fmax(l.energy.x, fmax(l.energy.y, l.energy.z));
        fprintf(out, "%s{\"type\":\"%s\",\"intensity\":%.9g,\"color\":[", i ? "," : "", type,
                power);
        vector(out, l.energy, power > 0 ? 1.0 / power : 0);
        fputc(']', out);
        if (kind)
            fprintf(out, ",\"range\":%.9g", l.energy.w);
        if (kind == 2) {
            double outer = fmin(1.57079632, acos(l.cone.y));
            double inner = fmax(0, fmin(outer - 1e-6, acos(l.cone.x)));
            fprintf(out, ",\"spot\":{\"innerConeAngle\":%.9g,\"outerConeAngle\":%.9g}", inner,
                    outer);
        }
        fputc('}', out);
    }
    fputs("]}},\n", out);
}

void snapshot_stage(FILE* out, const Scene* scene, unsigned count) {
    for (unsigned i = 0; i < scene->light_count; i++)
        light_node(out, scene->lights[i], i);
    count += scene->light_count;
    Camera c = scene->current;
    double width = length(c.right), height = length(c.up);
    fputs("{\"name\":\"Shot\",\"camera\":0,\"matrix\":[", out);
    vector(out, c.right, 1.0 / width);
    fputs(",0,", out);
    vector(out, c.up, 1.0 / height);
    fputs(",0,", out);
    vector(out, c.forward, -1);
    fputs(",0,", out);
    vector(out, c.origin, 1);
    fputs(",1]}],\n\"cameras\":[{", out);
    if (c.origin.w)
        fprintf(out, "\"type\":\"orthographic\",\"orthographic\":{\"xmag\":%.9g,\"ymag\":%.9g,",
                width, height);
    else
        fprintf(out,
                "\"type\":\"perspective\",\"perspective\":{\"aspectRatio\":%.9g,\"yfov\":%.9g,",
                width / height, 2 * atan(height));
    fprintf(out, "\"znear\":%.9g,\"zfar\":%.9g}}],\n", c.lens.z, c.lens.w);
    punctual(out, scene);
    fputs("\"scene\":0,\"scenes\":[{\"nodes\":[", out);
    for (unsigned i = 0; i <= count; ++i)
        fprintf(out, "%s%u", i ? "," : "", i);
    fputs("]}],\n\"extras\":{\"tenon\":{\"zenith\":[", out);
    vector(out, scene->zenith, 1);
    fputs("],\"horizon\":[", out);
    vector(out, scene->horizon, 1);
    fputs("],\"ground\":[", out);
    vector(out, scene->ground, 1);
    fputs("],\"lights\":[", out);
    for (uint32_t i = 0; i < scene->light_count; ++i) {
        Light l = scene->lights[i];
        fprintf(out, "%s{\"kind\":%d,\"position\":[", i ? "," : "", (int)l.position.w);
        vector(out, l.position, 1);
        fputs("],\"direction\":[", out);
        vector(out, l.direction, 1);
        fputs("],\"energy\":[", out);
        vector(out, l.energy, 1);
        fprintf(out, "],\"range\":%.9g,\"spread\":%.9g,\"cone\":[%.9g,%.9g]}", l.energy.w,
                l.direction.w, l.cone.x, l.cone.y);
    }
    fputs("]}}}\n", out);
}
