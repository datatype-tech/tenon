#ifndef TENON_GAME_USAGE_H
#define TENON_GAME_USAGE_H
#include <stdio.h>

static inline void port_usage(void) {
    puts("Tenon game player\n"
         "  --demo --intro --settings --lang zh|en --no-hud --fullscreen\n"
         "  --renderer auto|gpu|software --width W --height H --lod 0..2 --fx 0..2 "
         "--detail-px 0..64 --rays auto|native|96..3840\n"
         "  --view "
         "beauty|albedo|normal|depth|roughness|metallic|ao|triangles|objects|materials|uv0|uv1|"
         "emission|opacity\n"
         "  --probe X,Y\n"
         "  --anisotropy 1|2|4|8|16\n"
         "  --aa off|fxaa|taa|ssaa2|ssaa4 --filter-strength 0..100\n"
         "  --filter off|convex|vignette|mono|cinema|warm|cool|sepia\n"
         "  --weather auto|off|clear|sunset|cloudy|rain|storm|snow|fog --wind 0..85\n"
         "  --record FILE.tnr | --replay FILE.tnr --save-dir DIR\n"
         "  --resume FILE.tnr [--resume-tick N] [--record NEW.tnr]\n"
         "  [--headless [--realtime]] --ticks N [--stride 1..120] --capture FILE.png\n"
         "  --no-audio --mute --layout headphones|stereo|5.1|7.1\n"
         "  --photo SPP (1..256, with --ticks and --capture) or F8 for a ray-traced PNG\n"
         "  --photo-width 160..3840 --photo-bounces 1..8 (GPU, retains camera aspect)\n"
         "  --photo-ev -6..6 --photo-focus Z --photo-aperture R\n"
         "  --audio-out FILE.wav (headless, requires a game with audio)\n"
         "  F1 graphics (L1 + Options on PlayStation), Enter to apply, Esc to cancel\n"
         "  --trace NEW.json --profile   Record host frame times, print mean stage times\n"
         "  --watch POINT[:field>=value] | --break POINT[:field>=value]   Game script checkpoints\n"
         "  --debug   F3 statistics, F4 AA, F5 filter, F6 freeze, F7 step, F9 view, F11 "
         "fullscreen, "
         "Esc quit, P pause, Enter confirm, F2 settings");
}
#endif
