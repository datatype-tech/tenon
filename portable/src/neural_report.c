#ifndef __wasm__
#include "neural.h"
#include "desktop.h"
#include "inspect.h"
#include <inttypes.h>

/** Report the active pass, including temporary switches to inspection channels. */
const char* port_aa_label(void) {
    if (port_channel)
        return "off";
    if (!neural.active)
        return port_aa[config[ANTIALIAS]];
    if (neural.preset == 5)
        return neural.rr ? "dlaa+rr" : "dlaa";
    return neural.rr ? "dlss+rr" : "dlss";
}

/** Record only submitted work. The feedback controller may already have
 * selected a smaller input for the next dispatch.
 * @param out Open per-frame JSON stream.
 */
void port_neural_report(FILE* out) {
    static const char* const presets[] = {"off",         "quality",           "balanced",
                                          "performance", "ultra-performance", "dlaa"};
    if (neural.target)
        fprintf(out, ",\"dlssMinimum\":\"%ux%u\"", neural.minimum_width, neural.minimum_height);
    if (neural.generation) {
        fprintf(out, ",\"hudAlpha\":%s,\"hudPixels\":%u", neural.hud_alpha ? "true" : "false",
                neural.hud_pixels);
        fprintf(out,
                ",\"frameLimit\":%u,\"frameMultiplier\":%u,\"generated\":%u,"
                "\"totalGenerated\":%" PRIu64 ",\"generationMs\":%.5g,\"frameTarget\":%u",
                neural.frame_limit, neural.multiplier, neural.generated, neural.total_generated,
                neural.generation_ms, neural.frame_target);
    }
    unsigned hint = neural.rr ? neural.rr_model : neural.sr_model;
    char model[] = {(char)hint, 0};
    fprintf(out,
            ",\"dlss\":\"%s\",\"rayReconstruction\":%s,\"dlssModel\":\"%s\","
            "\"dlssTarget\":%u,\"dlssFrame\":%" PRIu64 ",\"dlssResets\":%" PRIu64
            ",\"dlssReset\":%s,\"jitter\":[%.8g,%.8g],\"dlssMs\":%.8g",
            presets[neural.preset], neural.rr ? "true" : "false", hint ? model : "default",
            neural.target, neural.evaluations, neural.resets, neural.reset ? "true" : "false",
            neural.jitter_x, neural.jitter_y, neural.milliseconds);
}
#endif
