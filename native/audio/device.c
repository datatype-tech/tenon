#include "mixer.h"

enum { SLOTS = 4 };
static Mixer* table[SLOTS];
static int64_t next = SLOTS;

Mixer* audio_device(int64_t id) {
    Mixer* m = id > 0 ? table[id % SLOTS] : NULL;
    return m && m->id == id ? m : NULL;
}

Mixer* audio_lock(int64_t id) {
    Mixer* m = id > 0 ? table[id % SLOTS] : NULL;
    if (!m || m->id != id || (m->device && !SDL_LockAudioStream(m->device)))
        return NULL;
    return m;
}

void audio_unlock(Mixer* m) {
    if (m && m->device)
        SDL_UnlockAudioStream(m->device);
}

void tenon_audio_close(int64_t id) {
    Mixer* m = id > 0 ? table[id % SLOTS] : NULL;
    if (!m || m->id != id)
        return;
    table[id % SLOTS] = NULL;
    if (m->device)
        SDL_DestroyAudioStream(m->device);
    if (m->online)
        SDL_QuitSubSystem(SDL_INIT_AUDIO);
    record_abort(&m->wav);
    dsp_close(&m->effects);
    for (int i = 0; i < DSP_BUSES; ++i)
        dsp_close(&m->buses[i]);
    for (int i = 0; i < CLIPS; i++)
        audio_clip_clear(m->clips + i);
    for (int i = 0; i < VOICES; i++)
        spatial_clear(m->spatial + i);
    if (m->hrtf)
        iplHRTFRelease(&m->hrtf);
    if (m->context)
        iplContextRelease(&m->context);
    SDL_free(m);
}

int64_t tenon_audio_open(int32_t layout, int32_t realtime) {
    if (layout != 0 && layout != 2 && layout != 6 && layout != 8)
        return -1;
    int i = 0;
    while (i < SLOTS && table[i])
        ++i;
    if (i == SLOTS || next > INT64_MAX - SLOTS)
        return -1;
    Mixer* m = SDL_calloc(1, sizeof(*m));
    if (!m)
        return -1;
    table[i] = m;
    m->id = next + i;
    next += SLOTS;
    m->channels = layout ? layout : 2;
    IPLContextSettings context = {.version = STEAMAUDIO_VERSION, .simdLevel = IPL_SIMDLEVEL_AVX2};
    if (iplContextCreate(&context, &m->context) != IPL_STATUS_SUCCESS)
        goto fail;
    IPLAudioSettings audio = {RATE, BLOCK};
    IPLHRTFSettings hrtf = {.type = IPL_HRTFTYPE_DEFAULT, .volume = 1};
    if (!layout && iplHRTFCreate(m->context, &audio, &hrtf, &m->hrtf) != IPL_STATUS_SUCCESS)
        goto fail;
    if (realtime) {
        m->online = SDL_InitSubSystem(SDL_INIT_AUDIO);
        if (!m->online)
            goto fail;
        SDL_AudioSpec spec = {.freq = RATE, .channels = m->channels, .format = SDL_AUDIO_F32};
        m->device = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &spec, NULL, NULL);
        if (!m->device || !SDL_ResumeAudioStreamDevice(m->device))
            goto fail;
    }
    return m->id;
fail:
    tenon_audio_close(m->id);
    return -1;
}

int32_t tenon_audio_queued(int64_t id) {
    Mixer* m = audio_lock(id);
    int n = m && m->device ? SDL_GetAudioStreamQueued(m->device) : -1;
    int result = n < 0 ? -1 : n / ((int)sizeof(float) * m->channels);
    audio_unlock(m);
    return result;
}

/** Only the calling Bid thread writes these arrays. SDL reads its own stream copy. */
int32_t tenon_audio_put(int64_t id, int32_t sample, double a, double b, double c, double d,
                        double e, double f, double g, double h) {
    Mixer* m = id > 0 ? table[id % SLOTS] : NULL;
    if (!m || m->id != id || (unsigned)sample >= BLOCK)
        return 0;
    if (m->effects.live && !m->effects.paused) {
        const double input[] = {a, b, c, d, e, f, g, h};
        return dsp_sample(m->effects.live, m->channels, input, m->out + sample * m->channels);
    }
    const float row[] = {a, b, c, d, e, f, g, h};
    for (int i = 0; i < m->channels; ++i) {
        if (!(fabsf(row[i]) <= 1))
            return 0;
        m->out[sample * m->channels + i] = row[i];
    }
    return 1;
}

int32_t tenon_audio_send(int64_t id, int32_t start, int32_t count) {
    Mixer* m = id > 0 ? table[id % SLOTS] : NULL;
    if (!m || m->id != id || start < 0 || count < 0 || start > BLOCK - count)
        return 0;
    const float* data = m->out + start * m->channels;
    if (m->device)
        return SDL_PutAudioStreamData(m->device, data, count * m->channels * (int)sizeof(float));
    return !m->wav.file || record_samples(&m->wav, data, count * m->channels);
}
