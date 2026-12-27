#include "inspect.h"
#include "desktop.h"
#include "photo.h"
#include <runtime.h>
#include <stdio.h>

const char* const port_aa[5] = {"off", "fxaa", "taa", "ssaa2", "ssaa4"};
const char* const port_looks[8] = {"off",    "convex", "vignette", "mono",
                                   "cinema", "warm",   "cool",     "sepia"};

static bool number(const char* text, int* out, int min, int max) {
    char* end;
    long value = strtol(text, &end, 10);
    if (!text[0] || *end || value < min || value > max)
        return false;
    *out = value;
    return true;
}
static bool option(const char* key, const char* arg) {
    if (!strcmp(key, "--record") || !strcmp(key, "--replay") || !strcmp(key, "--resume")) {
        size_t n = strlen(arg);
        int mode = !strcmp(key, "--record") ? RECORD : !strcmp(key, "--resume") ? RESUME : REPLAY;
        const char** file = mode == RECORD ? &record_file : &input_file;
        if (n <= 4 || strcmp(arg + n - 4, ".tnr") || *file)
            return false;
        *file = arg;
        config[mode] = 1;
        return true;
    }
    if (!strcmp(key, "--resume-tick") && !config[RESUME_TICK])
        return number(arg, config + RESUME_TICK, 1, 21600000);
    if (!strcmp(key, "--save-dir") && *arg) {
        save_dir = arg;
        config[SAVES] = 1;
        return true;
    }
    if (!strcmp(key, "--view") || !strcmp(key, "--probe"))
        return port_view_option(key, arg);
    if (!strcmp(key, "--renderer")) {
        renderer = (!strcmp(arg, "gpu") || !strcmp(arg, "vulkan"))     ? 2
                   : (!strcmp(arg, "software") || !strcmp(arg, "cpu")) ? 1
                                                                       : 0;
        return renderer || !strcmp(arg, "auto");
    }
    if (!strcmp(key, "--aa") || !strcmp(key, "--filter")) {
        bool aa = !strcmp(key, "--aa");
        for (int i = 0; i < (aa ? 5 : 8); ++i)
            if (!strcmp(arg, aa ? port_aa[i] : port_looks[i])) {
                config[aa ? ANTIALIAS : FILTER] = i;
                return true;
            }
        return false;
    }
    if (!strcmp(key, "--filter-strength"))
        return number(arg, config + FILTER_GAIN, 0, 100);
    if (!strcmp(key, "--dlss")) {
        if (!strcmp(arg, "off"))
            return true;
        if (!strcmp(arg, "on"))
            fputs("Tenon: DLSS requires a full NGX client. Use --aa taa here.\n", stderr);
        return false;
    }
    if (!strcmp(key, "--rays"))
        return number(arg, config + RAY_WIDTH, 96, 3840);
    if (!strcmp(key, "--capture") || !strcmp(key, "--out")) {
        size_t n = strlen(arg);
        if (n <= 4 || strcmp(arg + n - 4, ".png"))
            return false;
        capture = arg;
        return true;
    }
    if (!strcmp(key, "--audio-out")) {
        size_t n = strlen(arg);
        if (n <= 4 || strcmp(arg + n - 4, ".wav") || audio_file)
            return false;
        audio_file = arg;
        config[WAVE_OUT] = 1;
        return true;
    }
    if (!strcmp(key, "--layout")) {
        const char* layouts[] = {"headphones", "stereo", "5.1", "7.1"};
        const int channel[] = {0, 2, 6, 8};
        for (int i = 0; i < 4; i++)
            if (!strcmp(layouts[i], arg)) {
                config[SPEAKERS] = channel[i];
                return true;
            }
        return false;
    }
    if (!strcmp(key, "--lang")) {
        config[ENGLISH] = !strcmp(arg, "en");
        return config[ENGLISH] || !strcmp(arg, "zh");
    }
    if (!strcmp(key, "--weather")) {
        const char* styles[] = {"auto", "off",   "clear", "sunset", "cloudy",
                                "rain", "storm", "snow",  "fog"};
        for (int i = 0; i < 9; ++i)
            if (!strcmp(arg, styles[i])) {
                config[WEATHER] = i - 1;
                return true;
            }
    }
    if (!strcmp(key, "--photo") && !photo_samples)
        return number(arg, &photo_samples, 1, 64);
    if (!strcmp(key, "--ticks"))
        return number(arg, &limit, 1, 1296000);
    if (!strcmp(key, "--stride"))
        return number(arg, &stride, 1, 120);
    if (!strcmp(key, "--width"))
        return number(arg, config + WIDTH, 160, 3840);
    if (!strcmp(key, "--height"))
        return number(arg, config + HEIGHT, 90, 2160);
    if (!strcmp(key, "--wind") || !strcmp(key, "--detail-px")) {
        bool detail = !strcmp(key, "--detail-px");
        char* end;
        double speed = strtod(arg, &end);
        if (!*arg || *end || !(speed >= 0.0 && speed <= (detail ? 64.0 : 85.0)))
            return false;
        config[detail ? DETAIL_PX : WIND] = (int)(speed * 1000000.0 + 0.5);
        return true;
    }
    if (!strcmp(key, "--fx"))
        return number(arg, config + EFFECTS, 0, 2);
    if (!strcmp(key, "--lod"))
        return number(arg, config + LOD, 0, 2);
    return false;
}
bool port_options(void) {
    for (int i = 1; i < bid_argc; ++i) {
        const char* arg = bid_argv[i];
        if (!strcmp(arg, "--help") || !strcmp(arg, "-h")) {
            puts("Tenon game player\n"
                 "  --demo --intro --settings --lang zh|en --no-hud --fullscreen\n"
                 "  --renderer auto|gpu|software --width W --height H --lod 0..2 --fx 0..2 "
                 "--detail-px 0..64 --rays 96..3840\n"
                 "  --view beauty|albedo|normal|depth|roughness|metallic|ao|triangles --probe X,Y\n"
                 "  --aa off|fxaa|taa|ssaa2|ssaa4 --filter-strength 0..100\n"
                 "  --filter off|convex|vignette|mono|cinema|warm|cool|sepia\n"
                 "  --weather auto|off|clear|sunset|cloudy|rain|storm|snow|fog --wind 0..85\n"
                 "  --record FILE.tnr | --replay FILE.tnr --save-dir DIR\n"
                 "  --resume FILE.tnr [--resume-tick N] [--record NEW.tnr]\n"
                 "  [--headless] --ticks N [--stride 1..120] --capture FILE.png\n"
                 "  --no-audio --mute --layout headphones|stereo|5.1|7.1\n"
                 "  --photo SPP (1..64, with --ticks and --capture) or F8 for a ray-traced PNG\n"
                 "  --audio-out FILE.wav (headless, requires a game with audio)\n"
                 "  --debug   F3 statistics, F4 AA, F5 filter, F6 freeze, F7 step, F9 view, F11 "
                 "fullscreen, "
                 "Esc quit, P pause, Enter confirm, F2 settings");
            exit(0);
        }
        if (!strcmp(arg, "--window"))
            headless = false;
        else if (!strcmp(arg, "--headless"))
            headless = true;
        else if (!strcmp(arg, "--debug"))
            port_debug = true;
        else if (!strcmp(arg, "--fullscreen"))
            input.fullscreen = true;
        else if (!strcmp(arg, "--demo"))
            config[DEMO] = 1;
        else if (!strcmp(arg, "--intro"))
            config[INTRO] = 1;
        else if (!strcmp(arg, "--settings"))
            config[OPEN_SETTINGS] = 1;
        else if (!strcmp(arg, "--no-hud"))
            config[HIDE_UI] = 1;
        else if (!strcmp(arg, "--no-audio"))
            config[NO_AUDIO] = 1;
        else if (!strcmp(arg, "--mute"))
            config[MUTE] = 1;
        else if (i + 1 >= bid_argc || !option(arg, bid_argv[++i])) {
            fprintf(stderr, "Tenon: invalid option or value for %s\n", arg);
            return false;
        }
    }
    if (photo_samples && (!capture || !limit)) {
        fputs("Tenon: --photo requires --ticks and --capture\n", stderr);
        return false;
    }
    if (!port_probe_valid(config[WIDTH], config[HEIGHT]) || (photo_samples && port_channel)) {
        fputs("Tenon: probe outside output or attribute view with --photo\n", stderr);
        return false;
    }
    config[OFFLINE] = headless;
    if (audio_file && (!headless || config[NO_AUDIO])) {
        fputs("Tenon: --audio-out requires --headless and audio enabled\n", stderr);
        return false;
    }
    if (config[REPLAY] && (config[DEMO] || config[RECORD]))
        return false;
    if (headless && !limit && !config[REPLAY])
        limit = config[DEMO] ? 840 + (config[INTRO] ? 600 : 0) : 1;
    if (!stride && headless)
        stride = 30;
    return !config[OPEN_SETTINGS] || (!config[DEMO] && !config[INTRO] && !config[HIDE_UI]);
}
