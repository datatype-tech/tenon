#ifndef TENON_MIXER_H
#define TENON_MIXER_H
#include "../audio.h"
#include <SDL3/SDL.h>
#include <phonon.h>
#include <stdio.h>
#include <math.h>
#include <stdbool.h>

enum { RATE = 48000, BLOCK = 256, CHANNELS = 8, CLIPS = 128, VOICES = 48 };
#include "audio/clip_stream.h"
#include "audio/dsp.h"

typedef struct {
    IPLBinauralEffect hrtf;
    IPLPanningEffect pan;
} Spatial;

typedef struct {
    FILE* file;
    char *path, *temp;
    uint32_t bytes;
    bool failed;
} Recording;

typedef struct {
    int64_t id;
    int channels;
    bool online;
    SDL_AudioStream* device;
    IPLContext context;
    IPLHRTF hrtf;
    Clip clips[CLIPS];
    Spatial spatial[VOICES];
    float signal[CHANNELS][BLOCK], dry[BLOCK], out[BLOCK * CHANNELS];
    Recording wav;
    AudioEffects effects, buses[DSP_BUSES];
    DspInputs inputs[BLOCK];
    double sum[CHANNELS];
} Mixer;

Mixer* audio_device(int64_t id);
Mixer* audio_lock(int64_t id);
void audio_unlock(Mixer* mixer);
bool spatial_init(Mixer* mixer, int index);
void spatial_clear(Spatial* effect);
void record_abort(Recording* wav);
bool record_samples(Recording* wav, const float* samples, int count);
#endif
