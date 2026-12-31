#include "neural.h"
#include "portable.h"
#include "../../native/render/dlss_plan.h"
#include <string.h>

NeuralOptions neural = {.preset = 1, .allowed = true};

static bool model(const char* text, bool rr, unsigned* hint) {
    if (!text || !text[0])
        return false;
    if (!strcmp(text, "default"))
        *hint = 0;
    else if (text[1] || !dlss_hint(rr, text[0]))
        return false;
    else
        *hint = text[0];
    return true;
}

int32_t tenon_port_dlss(int32_t policy, int32_t preset, int32_t target, int32_t rr,
                        const char* sr_model, const char* rr_model) {
    if ((unsigned)policy > 3 || preset < 1 || preset > 5 || (unsigned)rr > 1 ||
        (target && (target < 30 || target > 1000)))
        return 0;
    NeuralOptions cfg = {.preset = preset,
                         .target = target,
                         .allowed = policy > 0,
                         .rr = rr != 0,
                         .required = policy == 3};
    if (!model(sr_model, false, &cfg.sr_model) || !model(rr_model, true, &cfg.rr_model))
        return 0;
#ifndef __wasm__
    cfg.active = policy >= 2;
#endif
    neural = cfg;
    return 1;
}

#ifndef __wasm__
#include "desktop.h"
#include "gpu.h"
#include "inspect.h"
#include "photo.h"
#include <stdio.h>

void port_neural_override(const char* key, const char* arg) {
    if (!strcmp(key, "--aa"))
        neural.explicit_aa = strcmp(arg, "off") != 0;
    if (!strcmp(key, "--rays"))
        neural.explicit_rays = strcmp(arg, "auto") != 0;
}

bool port_neural_option(const char* key, const char* arg) {
    if (!strcmp(key, "--dlss")) {
        neural.explicit_mode = true;
        neural.required = neural.active = strcmp(arg, "off") != 0;
        if (!neural.active || !strcmp(arg, "on"))
            return true;
        static const char* const names[] = {"quality", "balanced", "performance",
                                            "ultra-performance", "dlaa"};
        for (unsigned i = 0; i < 5; ++i)
            if (!strcmp(arg, names[i])) {
                neural.preset = i + 1;
                return true;
            }
        return false;
    }
    if (!strcmp(key, "--dlss-rr")) {
        neural.rr = !strcmp(arg, "on");
        neural.explicit_rr = neural.rr;
        return neural.rr || !strcmp(arg, "off");
    }
    if (!strcmp(key, "--dlss-target")) {
        if (!*arg)
            return false;
        unsigned value = 0;
        for (; *arg; ++arg) {
            if (*arg < '0' || *arg > '9' || value > 100)
                return false;
            value = value * 10u + (*arg - '0');
        }
        neural.explicit_target = value > 0;
        neural.target = value;
        return value == 0 || (value >= 30 && value <= 1000);
    }
    if (!strcmp(key, "--dlss-model") || !strcmp(key, "--rr-model")) {
        bool ray = !strcmp(key, "--rr-model");
        if (ray)
            neural.explicit_ray = true;
        else
            neural.explicit_sr = true;
        return model(arg, ray, ray ? &neural.rr_model : &neural.sr_model);
    }
    return port_generation_option(key, arg);
}

/** Return -77 for a valid strict request on an unsupported system. A project
 * preference can fall back to the ordinary renderer before drawing any frame. */
int port_start_renderer(const char* title) {
    if (neural.info && !neural.explicit_mode)
        neural.active = true;
    if (neural.info || neural.explicit_rr || neural.explicit_target || neural.explicit_sr ||
        neural.explicit_ray)
        neural.required = true;
    if (!port_generation_ready()) {
        fputs("Tenon: invalid presentation or frame generation request, see --help\n", stderr);
        return -2;
    }
    const bool unused_hint = neural.rr ? neural.explicit_sr : neural.explicit_ray;
    const bool clash = unused_hint || renderer == 1 || port_channel || photo_samples ||
                       neural.explicit_aa || neural.explicit_rays || !neural.allowed;
    if (neural.required &&
        (!neural.active || clash || (neural.preset == 5 && neural.explicit_target))) {
        fputs("Tenon: conflicting DLSS settings, see --help\n", stderr);
        return -2;
    }
    if (neural.preset == 5)
        neural.target = 0;
    neural.active = neural.active && !clash;
    if (neural.active) {
        screen.hardware = port_gpu_window(title, true);
        if (screen.hardware)
            return neural.info ? 2 : 1;
        if (neural.required) {
            fputs("Tenon: requested DLSS configuration unavailable\n", stderr);
            return -77;
        }
        fputs("Tenon: preferred DLSS unavailable, using the project AA setting\n", stderr);
        neural.active = false;
    }
    bool must_present = port_presentation_strict();
    if (renderer == 2 || (!renderer && !headless))
        screen.hardware = port_gpu_window(title, renderer == 2 || must_present);
    if (must_present && !screen.hardware)
        return -77;
    if (renderer == 2 && !screen.hardware) {
        fputs("Tenon: Vulkan 1.1 compute unavailable for GPU ray tracing\n", stderr);
        return 0;
    }
    return 1;
}
#endif
