#ifndef TENON_PORTABLE_SOUND_H
#define TENON_PORTABLE_SOUND_H
#include "audio.h"
#include "resources.h"
#include <math.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { RATE = 48000, BLOCK = 256, CHANNELS = 8, CLIPS = 128, VOICES = 48 };
#include "audio/clip_stream.h"
#include "audio/dsp.h"

typedef struct {
    float delay[64], filter[2], gain[CHANNELS], lag[2];
    int cursor;
    bool ready;
} Panner;
typedef struct {
#ifdef __wasm__
    bool file;
    uint8_t* pcm;
    int capacity;
#else
    FILE* file;
#endif
    char *path, *temp;
    uint32_t bytes;
    bool failed;
} Recording;
typedef struct {
    int64_t id;
    int channels;
    bool online, headphones;
    int frames;
    Clip clips[CLIPS];
    Panner pan[VOICES];
    float signal[CHANNELS][BLOCK], dry[BLOCK], out[BLOCK * CHANNELS];
    Recording wav;
    AudioEffects effects, buses[DSP_BUSES];
    DspInputs inputs[BLOCK];
    double sum[CHANNELS];
} Mixer;

/** A single-threaded BID mixer sends a private copy to the platform queue. */
Mixer* port_audio(int64_t id);
bool port_sound_start(void);
int port_sound_queued(void);
bool port_sound_push(const float* stereo, int frames);
void port_sound_end(void);
void record_abort(Recording* wav);
bool record_samples(Recording* wav, const float* samples, int count);
#endif
