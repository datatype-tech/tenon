#ifndef __wasm__
#include "panel.h"
#include "storage.h"
#include <stdio.h>

const char* const port_aa[5] = {"off", "fxaa", "taa", "ssaa2", "ssaa4"};
const char* const port_looks[8] = {"off",    "convex", "vignette", "mono",
                                   "cinema", "warm",   "cool",     "sepia"};

/** Desktop preferences share the user's explicit save directory. The extension
 * is reserved for the player and cannot collide with a game-owned JSON slot. */
static const char path[] = "saves/tenon-graphics.v1";
static const int indices[CHANNEL] = {RAY_WIDTH, ANTIALIAS, ANISOTROPY,
                                     EFFECTS,   FILTER,    FILTER_GAIN};
static bool explicit_choice[CHANNEL], explicit_tuning;

void panel_override(const char* key) {
    static const char* const arguments[CHANNEL] = {"--rays", "--aa",     "--anisotropy",
                                                   "--fx",   "--filter", "--filter-strength"};
    if (!strncmp(key, "--dlss", 6) || !strcmp(key, "--rr-model") ||
        !strcmp(key, "--frame-generation") || !strcmp(key, "--frame-target") ||
        !strcmp(key, "--reflex") || !strcmp(key, "--present"))
        explicit_tuning = true;
    for (int i = 0; i < CHANNEL; ++i)
        if (!strcmp(key, arguments[i]))
            explicit_choice[i] = true;
}

static bool enabled(void) {
    return save_dir && !headless && !limit && !config[REPLAY] && !config[RESUME];
}

bool panel_load_tuning(void) {
    return enabled() && !explicit_tuning && !explicit_choice[RESOLUTION] &&
           !explicit_choice[SAMPLING];
}

void panel_save(const GraphicsPanel* panel) {
    if (!enabled())
        return;
    if (panel->edited)
        panel_save_tuning();
    char bytes[64];
    const int* v = panel->value;
    int size = snprintf(bytes, sizeof bytes, "%d %d %d %d %d %d\n", v[RESOLUTION], v[SAMPLING],
                        v[TEXTURE], v[QUALITY], v[LOOK], v[AMOUNT]);
    if (size <= 0 || size >= (int)sizeof bytes || !port_store(path, bytes, size))
        fputs("Tenon: graphics applied for this session only, cannot write preferences\n", stderr);
}

void panel_restore(void) {
    if (!enabled())
        return;
    char bytes[64], *next = bytes;
    int size = port_fetch(path, bytes, sizeof bytes - 1);
    if (size < 1)
        return;
    bytes[size] = '\0';
    int values[CHANNEL];
    const int upper[CHANNEL] = {3840, 4, 16, 2, 7, 100};
    for (int i = 0; i < CHANNEL; ++i) {
        char* end;
        long n = strtol(next, &end, 10);
        char separator = i + 1 == CHANNEL ? '\n' : ' ';
        if (next == end || *end != separator || n < (i == RESOLUTION ? -1 : 0) || n > upper[i])
            return;
        if ((i == RESOLUTION && n > 0 && n < 96) || (i == TEXTURE && (!n || (n & (n - 1)))))
            return;
        values[i] = (int)n;
        next = end + 1;
    }
    if (next != bytes + size)
        return;
    /** Apply a validated set in one pass, preserving per-option CLI overrides. */
    for (int i = 0; i < CHANNEL; ++i)
        if (!explicit_choice[i])
            config[indices[i]] = values[i];
}
#endif
