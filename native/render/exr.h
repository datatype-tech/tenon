#ifndef TENON_EXR_H
#define TENON_EXR_H
#include "scene.h"
#include <stdio.h>
#include <string.h>
#include <math.h>

/** Canonical single-part OpenEXR v2, increasing Y, uncompressed FLOAT scanlines.
 * Reader and writer walk the same layout. File-supplied names, types, lengths,
 * offsets and channel counts are compared to constants, never followed. */
typedef struct {
    FILE* file;
    bool writing;
} Scanlines;

static bool transfer(Scanlines s, void* data, size_t n) {
    return s.writing ? fwrite(data, 1, n, s.file) == n : fread(data, 1, n, s.file) == n;
}

static bool exact(Scanlines s, const void* data, size_t n) {
    unsigned char check[64];
    if (s.writing)
        return fwrite(data, 1, n, s.file) == n;
    return n <= sizeof(check) && transfer(s, check, n) && !memcmp(data, check, n);
}

static bool label(Scanlines s, const char* name) {
    return exact(s, name, strlen(name) + 1);
}

static bool attribute(Scanlines s, const char* key, const char* type, uint32_t size) {
    return label(s, key) && label(s, type) && exact(s, &size, 4);
}

static const char* const planes[] = {"B",        "G",         "R",         "Z",
                                     "albedo.B", "albedo.G",  "albedo.R",  "id",
                                     "motion.X", "motion.Y",  "normal.X",  "normal.Y",
                                     "normal.Z", "previousZ", "roughness", "specularDistance",
                                     "variance"};
enum { EXR_PIXEL = 17 * sizeof(float) };
static const uint8_t field[] = {2, 1, 0, 3, 10, 9, 8, 14, 12, 13, 4, 5, 6, 15, 7, 11};

static bool channels(Scanlines s) {
    const uint32_t prefix[] = {20000630, 2};
    const uint32_t description[] = {2, 0, 1, 1};
    uint32_t n = 1;
    for (int k = 0; k < 17; ++k)
        n += strlen(planes[k]) + 1 + sizeof(description);
    if (!exact(s, prefix, 8) || !attribute(s, "channels", "chlist", n))
        return false;
    for (int k = 0; k < 17; ++k)
        if (!label(s, planes[k]) || !exact(s, description, sizeof(description)))
            return false;
    return label(s, "") && attribute(s, "compression", "compression", 1) && label(s, "");
}

static bool window(Scanlines s, Scene* scene) {
    uint32_t min[2] = {0}, max[2] = {scene->width - 1, scene->height - 1};
    if (!attribute(s, "dataWindow", "box2i", 16) || !exact(s, min, 8) || !transfer(s, max, 8) ||
        max[0] >= 8192 || max[1] >= 8192 || (max[0] + 1) * (max[1] + 1) > 33177600)
        return false;
    scene->width = max[0] + 1;
    scene->height = max[1] + 1;
    float one = 1;
    return attribute(s, "displayWindow", "box2i", 16) && exact(s, min, 8) && exact(s, max, 8) &&
           attribute(s, "lineOrder", "lineOrder", 1) && label(s, "") &&
           attribute(s, "pixelAspectRatio", "float", 4) && exact(s, &one, 4) &&
           attribute(s, "screenWindowCenter", "v2f", 8) && exact(s, min, 8) &&
           attribute(s, "screenWindowWidth", "float", 4) && exact(s, &one, 4);
}

static bool integer(Scanlines s, const char* name, uint32_t* value, uint32_t low, uint32_t high) {
    return attribute(s, name, "int", 4) && transfer(s, value, 4) && *value >= low && *value <= high;
}

static bool camera(Scanlines s, Scene* scene) {
    Camera* c = &scene->current;
    uint32_t photo = (scene->options >> 4) & 1;
    uint32_t ortho = c->origin.w != 0;
    if (!integer(s, "tenonSamples", &scene->samples, 1, 4096) ||
        !integer(s, "tenonStrata", &scene->aa, 1, 4) ||
        scene->samples * scene->aa * scene->aa > 4096 ||
        !integer(s, "tenonHistory", &scene->history, 0, 2) ||
        !integer(s, "tenonBounces", &scene->bounces, 0, 12) ||
        !integer(s, "tenonSeed", &scene->seed, 0, UINT32_MAX) ||
        !integer(s, "tenonPhoto", &photo, 0, 1) || !integer(s, "tenonOrtho", &ortho, 0, 1) ||
        !attribute(s, "tenonUp", "v3f", 12) || !transfer(s, &c->up, 12) ||
        !attribute(s, "tenonAperture", "float", 4) || !transfer(s, &c->lens.x, 4) ||
        !attribute(s, "tenonFocus", "float", 4) || !transfer(s, &c->lens.y, 4))
        return false;
    if (!s.writing) {
        scene->options = photo << 4;
        c->origin.w = ortho;
    }
    double up = (double)c->up.x * c->up.x + (double)c->up.y * c->up.y + (double)c->up.z * c->up.z;
    return up > 1e-13 && up <= 3e10 && c->lens.x >= 0 && c->lens.x <= 1e4 && c->lens.y > 0 &&
           c->lens.y <= 1e6;
}

static bool header(Scanlines s, Frame* f) {
    static const char* const names[] = {
        "tenonExposure", "tenonContrast",  "tenonSaturation", "tenonTemperature", "tenonVignette",
        "tenonBloom",    "tenonDisplayEV", "tenonTone",       "tenonDenoiser",    "tenonShutter",
        "tenonFxaa",     "tenonFilter",    "tenonStrength"};
    static const double low[] = {-12, .25, 0, -1, 0, 0, -30, 0, 0, 0, 0, 0, 0};
    static const double high[] = {12, 2, 3, 1, 1, 2, 30, 3, 2, 360, 1, 7, 100};
    const uint32_t version = 1;
    if (*(const uint8_t*)&version != 1 || !channels(s) || !window(s, &f->scene) ||
        !attribute(s, "tenonFilm", "int", 4) || !exact(s, &version, 4) || !camera(s, &f->scene))
        return false;
    for (int i = 0; i < 13; ++i) {
        double* p = &f->film[i];
        if (!attribute(s, names[i], "double", 8) || !transfer(s, p, 8) ||
            !(*p >= low[i] && *p <= high[i]) || (i >= 7 && i != 9 && *p != (int)*p))
            return false;
    }
    return label(s, "");
}
#endif
