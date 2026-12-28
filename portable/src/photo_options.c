#ifndef __wasm__
#include "desktop.h"
#include "photo.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int photo_samples;
PhotoSettings photo_settings = {.aperture = -1};

bool port_photo_option(const char* key, const char* arg) {
    char* end;
    if (!*arg)
        return false;
    if (!strcmp(key, "--photo") || !strcmp(key, "--photo-bounces")) {
        const bool samples = !strcmp(key, "--photo");
        int* field = samples ? &photo_samples : &photo_settings.bounces;
        long value = strtol(arg, &end, 10);
        if (*end || *field || value < 1 || value > (samples ? PHOTO_SAMPLE_LIMIT : 8))
            return false;
        *field = (int)value;
        return true;
    }
    if (!strcmp(key, "--photo-width")) {
        long width = strtol(arg, &end, 10);
        if (*end || photo_settings.width || width < 160 || width > 3840)
            return false;
        photo_settings.width = (int)width;
        return true;
    }
    double x = strtod(arg, &end);
    if (*end)
        return false;
    if (!strcmp(key, "--photo-ev") && x >= -6 && x <= 6)
        photo_settings.ev = (float)x;
    else if (!strcmp(key, "--photo-focus") && x >= 0 && x <= 1e8)
        photo_settings.focus = (float)x;
    else if (!strcmp(key, "--photo-aperture") && x >= 0 && x <= 1e6)
        photo_settings.aperture = (float)x;
    else
        return false;
    return true;
}

bool port_photo_options(void) {
    if (photo_samples && (!capture || !limit)) {
        fputs("Tenon: --photo requires --ticks and --capture\n", stderr);
        return false;
    }
    if (photo_settings.bounces || photo_settings.width) {
        if (renderer == 1) {
            fputs("Tenon: --photo-bounces or --photo-width requires the GPU path tracer\n", stderr);
            return false;
        }
        renderer = 2;
    }
    return true;
}
#endif
