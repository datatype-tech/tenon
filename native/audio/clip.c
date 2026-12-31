#include "clip_stream.h"
#ifdef TENON_PORTABLE
#include "sound.h"
#define audio_device port_audio
#define audio_lock port_audio
#define audio_unlock(m) ((void)(m))
#define clip_free free
#define clip_alloc malloc
#else
#include "mixer.h"
#define clip_free SDL_free
#define clip_alloc SDL_malloc
#endif
#include <limits.h>

static int64_t next_clip = CLIPS;

static Clip* audio_clip(Mixer* m, int64_t id) {
    Clip* c = id > 0 && m ? m->clips + id % CLIPS : NULL;
    return c && id == c->id ? c : NULL;
}

void audio_clip_clear(Clip* clip) {
    clip_free(clip->data);
    audio_stream_close(clip);
    *clip = (Clip){0};
}

#ifndef TENON_PORTABLE
/** Retain SDL's native support for additional short WAV formats. */
static bool other_wave(Clip* c, const char* path) {
    SDL_PathInfo info;
    const char* ext = SDL_strrchr(path, '.');
    if (!ext || SDL_strcasecmp(ext, ".wav") || !SDL_GetPathInfo(path, &info) ||
        info.type != SDL_PATHTYPE_FILE || !info.size || info.size > 32u * 1024 * 1024)
        return false;
    SDL_AudioSpec src = {0}, dst = {SDL_AUDIO_F32, 2, RATE};
    Uint8 *input = NULL, *output = NULL;
    Uint32 length = 0;
    int bytes = 0;
    bool ok = SDL_LoadWAV(path, &src, &input, &length) && length && length <= INT_MAX &&
              src.freq >= 8000 && src.freq <= 192000 && src.channels > 0 && src.channels <= 8 &&
              SDL_AUDIO_FRAMESIZE(src) &&
              length / SDL_AUDIO_FRAMESIZE(src) <= (Uint32)src.freq * 600u &&
              SDL_ConvertAudioSamples(&src, input, (int)length, &dst, &output, &bytes);
    SDL_free(input);
    if (!ok || !output || bytes < 8 || bytes % 8) {
        SDL_free(output);
        return false;
    }
    c->frames = bytes / 8;
    c->data = (float*)output;
    for (int i = 0; i < c->frames * 2; ++i)
        c->data[i] = isfinite(c->data[i]) ? SDL_clamp(c->data[i], -1, 1) : 0;
    return true;
}
#endif

static bool prepare(Clip* c, const char* path, int kib) {
    if (!audio_stream_open(c, path, kib ? kib : 256)) {
#ifndef TENON_PORTABLE
        return !kib && other_wave(c, path);
#else
        return false;
#endif
    }
    if (kib || c->frames > RATE * 30)
        return true;
    c->data = clip_alloc((size_t)c->frames * 2 * sizeof(float));
    if (!c->data)
        return false;
    for (int i = 0; i < c->frames; i++) {
        c->data[2 * i] = audio_stream_value(c, i, 0);
        c->data[2 * i + 1] = audio_stream_value(c, i, 1);
    }
    if (audio_stream_info(c, 4))
        return false;
    audio_stream_close(c);
    return true;
}

static int64_t load_clip(int64_t id, const char* path, int kib) {
    Clip clip = {0};
    if (!path || !audio_device(id) || next_clip > INT64_MAX - CLIPS || !prepare(&clip, path, kib)) {
        audio_clip_clear(&clip);
        return -1;
    }
    Mixer* m = audio_lock(id);
#ifdef TENON_PORTABLE
    int frames = clip.stream ? (int)(audio_stream_info(&clip, 0) / 8) : clip.frames;
    if (m && frames > RATE * 300 - m->frames)
        m = NULL;
#endif
    if (m)
        for (int i = 0; i < CLIPS; ++i)
            if (!m->clips[i].id) {
                clip.id = next_clip + i;
                next_clip += CLIPS;
                m->clips[i] = clip;
#ifdef TENON_PORTABLE
                m->frames += frames;
#endif
                audio_unlock(m);
                return clip.id;
            }
    audio_unlock(m);
    audio_clip_clear(&clip);
    return -1;
}

int64_t tenon_audio_load(int64_t id, const char* path) {
    return load_clip(id, path, 0);
}

int64_t tenon_audio_stream(int64_t id, const char* path, int32_t kib) {
    return kib == 0 ? -1 : load_clip(id, path, kib);
}

int64_t tenon_audio_stream_info(int64_t id, int64_t clip, int32_t metric) {
    return audio_stream_info(audio_clip(audio_device(id), clip), metric);
}

int32_t tenon_audio_prefetch(int64_t id, int64_t clip, int32_t sample) {
    Clip* c = audio_clip(audio_device(id), clip);
    return c && audio_stream_prefetch(c, sample);
}

double tenon_audio_duration(int64_t id, int64_t clip) {
    Clip* c = audio_clip(audio_device(id), clip);
    return c ? (double)c->frames / RATE : -1;
}

int32_t tenon_audio_unload(int64_t id, int64_t clip) {
    Mixer* m = audio_lock(id);
    Clip* c = audio_clip(m, clip);
    if (!c) {
        audio_unlock(m);
        return 0;
    }
    Clip old = *c;
#ifdef TENON_PORTABLE
    m->frames -= c->stream ? (int)(audio_stream_info(c, 0) / 8) : c->frames;
#endif
    *c = (Clip){0};
    audio_unlock(m);
    audio_clip_clear(&old);
    return 1;
}

double tenon_audio_pcm(int64_t id, int64_t clip, int32_t sample, int32_t side) {
    Clip* c = audio_clip(audio_device(id), clip);
    if (!c || (unsigned)sample >= (unsigned)c->frames || (unsigned)side > 1)
        return 0;
    return c->stream ? audio_stream_value(c, sample, side) : c->data[sample * 2 + side];
}
