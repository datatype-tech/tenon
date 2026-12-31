#ifndef TENON_CLIP_STREAM_H
#define TENON_CLIP_STREAM_H
#include <stdbool.h>
#include <stdint.h>

typedef struct ClipStream ClipStream;
typedef struct {
    int64_t id;
    int frames;
    float* data;
    ClipStream* stream;
} Clip;

/** Positions used by callers always count stereo sample frames at 48 kHz. */
bool audio_stream_open(Clip* clip, const char* path, int kib);
float audio_stream_value(Clip* clip, int sample, int side);
int audio_stream_prefetch(Clip* clip, int sample);
int64_t audio_stream_info(Clip* clip, int metric);
void audio_stream_close(Clip* clip);
void audio_clip_clear(Clip* clip);
#endif
