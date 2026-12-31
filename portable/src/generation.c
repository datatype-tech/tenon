#include "neural.h"
#include "portable.h"
#include <string.h>

static bool latency(const char* name) {
    static const char* const values[] = {"auto", "off", "on", "boost"};
    for (unsigned i = 0; name && i < 4; ++i) {
        if (!strcmp(values[i], name)) {
            neural.latency = i;
            return true;
        }
    }
    return false;
}

int32_t tenon_port_presentation(int32_t generation, int32_t target, const char* reflex) {
    if (generation < -1 || generation == 1 || generation > 6 ||
        (target && (target < 30 || target > 1000)) || !latency(reflex))
        return 0;
    neural.generation = generation;
    neural.frame_target = target;
    return 1;
}

#ifndef __wasm__
#include "desktop.h"
#include "monitor.h"
#include "inspect.h"
#ifdef TENON_COMPUTE
#include "../vk/live.h"
#endif

bool port_generation_option(const char* key, const char* arg) {
    if (!strcmp(key, "--present")) {
        if (!strcmp(arg, "auto"))
            neural.presentation = 0;
        else if (!strcmp(arg, "surface"))
            neural.presentation = 1;
        else if (!strcmp(arg, "vulkan"))
            neural.presentation = 2;
        else
            return false;
        return true;
    }
    if (!strcmp(key, "--reflex")) {
        if (!latency(arg))
            return false;
        neural.explicit_latency = neural.latency > 1;
        return true;
    }
    if (!strcmp(key, "--frame-generation")) {
        neural.explicit_generation = strcmp(arg, "off") != 0;
        if (!neural.explicit_generation)
            neural.generation = 0;
        else if (!strcmp(arg, "auto"))
            neural.generation = -1;
        else if (arg[0] >= '2' && arg[0] <= '6' && arg[1] == 'x' && !arg[2])
            neural.generation = arg[0] - '0';
        else
            return false;
        return true;
    }
    if (!strcmp(key, "--frame-target")) {
        if (!*arg)
            return false;
        unsigned n = 0;
        for (; *arg; ++arg) {
            if (*arg < '0' || *arg > '9' || n > 100)
                return false;
            n = n * 10 + (*arg - '0');
        }
        neural.frame_target = n;
        neural.explicit_frame_target = true;
        return n == 0 || (n >= 30 && n <= 1000);
    }
    return false;
}

bool port_generation_ready(void) {
    if (port_presentation_strict() && (headless || renderer == 1))
        return false;
    if (neural.explicit_latency && neural.presentation == 1)
        return false;
    bool explicit_request = neural.explicit_generation || neural.explicit_frame_target;
    if (neural.explicit_frame_target && neural.generation != -1)
        return false;
    if (explicit_request && (!neural.active || (headless && !neural.info)))
        return false;
    if (explicit_request)
        neural.required = true;
    if ((headless && !neural.info) || !neural.active)
        neural.generation = 0;
    if (neural.generation != -1)
        neural.frame_target = 0;
    return true;
}

/** Finish HUD accounting before generating presentations. Neither retries nor
 * intermediate frames advance game time, replay state, capture or audio. */
bool port_generation_show(bool paused) {
    port_mark(HUD_END);
#ifdef TENON_COMPUTE
    if (neural.active && neural.generation && !port_channel)
        return live_interpolate(paused);
#else
    (void)paused;
#endif
    return true;
}
#endif
