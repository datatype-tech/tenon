#include "api.h"

#include <SDL3/SDL.h>
#include <float.h>
#include <phonon.h>

int32_t tenon_sdl_version(void) { return SDL_GetVersion(); }

int32_t tenon_sdl_init(int32_t flags) { return SDL_Init((SDL_InitFlags)flags); }

int64_t tenon_sdl_ticks_ns(void) { return (int64_t)SDL_GetTicksNS(); }

void tenon_sdl_quit(void) { SDL_Quit(); }

static IPLContext context;

int32_t tenon_steam_audio_init(void) {
    if (context)
        return 1;
    IPLContextSettings settings = {.version = STEAMAUDIO_VERSION,
                                   .simdLevel = IPL_SIMDLEVEL_AVX2};
    return iplContextCreate(&settings, &context) == IPL_STATUS_SUCCESS;
}

double tenon_steam_audio_attenuation(double distance, double min_distance) {
    if (!context || !(distance >= 0 && distance <= FLT_MAX) ||
        !(min_distance >= FLT_MIN && min_distance <= FLT_MAX))
        return -1;
    IPLDistanceAttenuationModel model = {.type =
                                             IPL_DISTANCEATTENUATIONTYPE_INVERSEDISTANCE,
                                         .minDistance = (float)min_distance};
    return iplDistanceAttenuationCalculate(context, (IPLVector3){(float)distance, 0, 0},
                                           (IPLVector3){0}, &model);
}

void tenon_steam_audio_release(void) {
    if (context) {
        iplContextRelease(&context);
        context = NULL;
    }
}
