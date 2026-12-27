#include "mixer.h"
#include <limits.h>
#define STB_VORBIS_NO_PUSHDATA_API
#include <stb_vorbis.c>

static int64_t next_clip = CLIPS;

Clip* audio_clip(Mixer* m, int64_t id) {
    Clip* c = id > 0 && m ? m->clips + id % CLIPS : NULL;
    return c && id == c->id ? c : NULL;
}

static bool decode_vorbis(const char* path, SDL_AudioSpec* src, Uint8** data, int* bytes) {
    stb_vorbis* v = stb_vorbis_open_filename(path, NULL, NULL);
    if (!v)
        return false;
    stb_vorbis_info info = stb_vorbis_get_info(v);
    unsigned count = stb_vorbis_stream_length_in_samples(v);
    bool ok = false;
    if ((info.channels == 1 || info.channels == 2) && info.sample_rate >= 8000 &&
        info.sample_rate <= 192000 && count > 0 && count <= info.sample_rate * 600u) {
        *src = (SDL_AudioSpec){SDL_AUDIO_F32, info.channels, (int)info.sample_rate};
        *bytes = (int)count * info.channels * (int)sizeof(float);
        *data = SDL_malloc(*bytes);
        if (*data)
            ok = stb_vorbis_get_samples_float_interleaved(v, info.channels, (float*)*data,
                                                          count * info.channels) == (int)count;
    }
    stb_vorbis_close(v);
    return ok;
}

static float* decode(const char* path, int* frames) {
    SDL_AudioSpec src = {0}, dst = {SDL_AUDIO_F32, 2, RATE};
    Uint8 *input = NULL, *output = NULL;
    int length = 0, bytes = 0;
    SDL_PathInfo info;
    if (!path || !SDL_GetPathInfo(path, &info) || info.type != SDL_PATHTYPE_FILE || !info.size ||
        info.size > 256u * 1024 * 1024)
        return NULL;
    const char* ext = SDL_strrchr(path, '.');
    bool ok = false;
    if (ext && !SDL_strcasecmp(ext, ".ogg")) {
        ok = decode_vorbis(path, &src, &input, &length);
    } else {
        Uint32 size = 0;
        ok = SDL_LoadWAV(path, &src, &input, &size) && size <= INT_MAX;
        length = (int)size;
    }
    if (ok && length > 0 && src.freq >= 8000 && src.freq <= 192000 && src.channels > 0 &&
        src.channels <= 8 && SDL_AUDIO_FRAMESIZE(src) != 0 &&
        (Uint32)length / SDL_AUDIO_FRAMESIZE(src) <= (Uint32)src.freq * 600u)
        ok = SDL_ConvertAudioSamples(&src, input, length, &dst, &output, &bytes);
    SDL_free(input);
    if (!ok || !output || bytes < 8 || bytes % 8) {
        SDL_free(output);
        return NULL;
    }
    *frames = bytes / 8;
    float* samples = (float*)output;
    for (int i = 0; i < *frames * 2; ++i)
        samples[i] = isfinite(samples[i]) ? SDL_clamp(samples[i], -1, 1) : 0;
    return samples;
}

int64_t tenon_audio_load(int64_t id, const char* path) {
    if (next_clip > INT64_MAX - CLIPS)
        return -1;
    int frames;
    float* data = decode(path, &frames);
    if (!data)
        return -1;
    Mixer* m = audio_lock(id);
    if (m)
        for (int i = 0; i < CLIPS; ++i)
            if (!m->clips[i].id) {
                int64_t key = next_clip + i;
                next_clip += CLIPS;
                m->clips[i] = (Clip){key, frames, data};
                audio_unlock(m);
                return key;
            }
    audio_unlock(m);
    SDL_free(data);
    return -1;
}

double tenon_audio_duration(int64_t id, int64_t clip) {
    Mixer* m = audio_lock(id);
    Clip* c = audio_clip(m, clip);
    double seconds = c ? (double)c->frames / RATE : -1;
    audio_unlock(m);
    return seconds;
}

int32_t tenon_audio_unload(int64_t id, int64_t clip) {
    Mixer* m = audio_lock(id);
    Clip* c = audio_clip(m, clip);
    if (!c) {
        audio_unlock(m);
        return 0;
    }
    float* data = c->data;
    *c = (Clip){0};
    audio_unlock(m);
    SDL_free(data);
    return 1;
}

double tenon_audio_pcm(int64_t id, int64_t clip, int32_t sample, int32_t side) {
    Mixer* m = audio_device(id);
    Clip* c = audio_clip(m, clip);
    if (!c || (unsigned)sample >= (unsigned)c->frames || (unsigned)side > 1)
        return 0;
    return c->data[sample * 2 + side];
}
