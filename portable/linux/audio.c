#include "sound.h"
#include <SDL3/SDL.h>
static SDL_AudioStream* device;

bool port_sound_start(void) {
    if (!SDL_InitSubSystem(SDL_INIT_AUDIO))
        return false;
    const SDL_AudioSpec spec = {SDL_AUDIO_F32, 2, RATE};
    device = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &spec, NULL, NULL);
    if (device && SDL_ResumeAudioStreamDevice(device))
        return true;
    port_sound_end();
    return false;
}
void port_sound_end(void) {
    if (device)
        SDL_DestroyAudioStream(device);
    device = NULL;
    SDL_QuitSubSystem(SDL_INIT_AUDIO);
}
int port_sound_queued(void) {
    int bytes = SDL_GetAudioStreamQueued(device);
    return bytes < 0 ? -1 : bytes / (int)(2 * sizeof(float));
}
bool port_sound_push(const float* stereo, int frames) {
    return SDL_PutAudioStreamData(device, stereo, frames * 2 * sizeof(float));
}
