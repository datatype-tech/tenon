#include "clip_stream.h"
#include "source.h"
#include <stdlib.h>

enum { MAX_PAGES = 2 * 1024 / AUDIO_PAGE_KIB, OUTPUT_RATE = 48000 };
typedef struct {
    int block;
    uint64_t used;
    bool failed;
} Slot;

struct ClipStream {
    AudioSource src;
    Slot page[MAX_PAGES];
    float* pcm;
    int capacity, count, last, stride;
    uint64_t clock;
    int64_t reads, errors;
};

void audio_stream_close(Clip* c) {
    ClipStream* t = c->stream;
    if (t) {
        audio_source_close(&t->src);
        free(t->pcm);
        free(t);
        c->stream = NULL;
    }
}

bool audio_stream_open(Clip* c, const char* path, int kib) {
    if (!path || kib < 64 || kib > 1024 || kib % AUDIO_PAGE_KIB)
        return false;
    ClipStream* t = c->stream = calloc(1, sizeof(ClipStream));
    if (!t || !audio_source_open(&t->src, path))
        goto fail;
    t->stride = t->src.channels * PAGE_FRAMES;
    t->capacity = kib * 1024 / (int)sizeof(float) / t->stride;
    t->pcm = malloc((size_t)kib * 1024);
    c->frames = (int)(((int64_t)t->src.frames * OUTPUT_RATE + t->src.rate / 2) / t->src.rate);
    if (t->pcm && c->frames > 0)
        return true;
fail:
    audio_stream_close(c);
    return false;
}

static const float* page(ClipStream* t, int block) {
    int i = t->last;
    if (!t->count || t->page[i].block != block) {
        int cold = 0;
        for (i = 0; i < t->count; ++i) {
            if (t->page[i].block == block)
                break;
            if (t->page[i].used < t->page[cold].used)
                cold = i;
        }
        if (i == t->count) {
            if (i == t->capacity)
                i = cold;
            else
                ++t->count;
            int first = block * PAGE_FRAMES;
            int n = t->src.frames - first;
            t->page[i].block = block;
            t->page[i].failed = !audio_read_frames(
                &t->src, first, n < PAGE_FRAMES ? n : PAGE_FRAMES, t->pcm + i * t->stride);
            ++t->reads;
            if (t->page[i].failed)
                ++t->errors;
        }
        t->last = i;
    }
    /** Cache failure too, so a damaged page cannot trigger I/O per sample. */
    t->page[i].used = ++t->clock;
    return t->page[i].failed ? NULL : t->pcm + i * t->stride;
}

static float source(ClipStream* t, int at, int side) {
    const float* p = page(t, at / PAGE_FRAMES);
    return p ? p[(at % PAGE_FRAMES) * t->src.channels + side] : 0.0f;
}

float audio_stream_value(Clip* c, int sample, int side) {
    ClipStream* t = c->stream;
    if (t->src.channels == 1)
        side = 0;
    if (t->src.rate == OUTPUT_RATE)
        return source(t, sample, side);
    int64_t pos = (int64_t)sample * t->src.rate;
    int a = (int)(pos / OUTPUT_RATE), f = (int)(pos % OUTPUT_RATE);
    float v = source(t, a, side);
    if (f && a + 1 < t->src.frames)
        v += (source(t, a + 1, side) - v) * ((float)f / OUTPUT_RATE);
    return v;
}

int audio_stream_prefetch(Clip* c, int sample) {
    ClipStream* t = c->stream;
    if (!t || (unsigned)sample >= (unsigned)c->frames)
        return 0;
    int block = (int)((int64_t)sample * t->src.rate / OUTPUT_RATE) / PAGE_FRAMES;
    return page(t, block) && ((block + 1) * PAGE_FRAMES >= t->src.frames || page(t, block + 1));
}

int64_t audio_stream_info(Clip* c, int metric) {
    if (!c || (unsigned)metric > 4)
        return -1;
    ClipStream* t = c->stream;
    if (!t)
        return 0;
    switch (metric) {
    case 0:
        return (int64_t)t->capacity * t->stride * sizeof(float);
    case 1:
        return (int64_t)t->count * t->stride * sizeof(float);
    case 2:
        return t->reads;
    case 3:
        return t->src.seeks;
    default:
        return t->errors;
    }
}
