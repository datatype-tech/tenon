#include "sound.h"

static Mixer* devices[4];
static int64_t next = 4;
static bool connected;
Mixer* port_audio(int64_t id) {
    Mixer* m = id > 0 ? devices[id % 4] : NULL;
    return m && m->id == id ? m : NULL;
}

int64_t tenon_audio_open(int32_t layout, int32_t realtime) {
    if ((layout && layout != 2 && layout != 6 && layout != 8) || (realtime && connected) ||
        next > INT64_MAX - 4)
        return -1;
    int i = 0;
    while (i < 4 && devices[i])
        i++;
    if (i == 4)
        return -1;
    Mixer* m = calloc(1, sizeof(Mixer));
    if (!m || (realtime && !port_sound_start())) {
        free(m);
        return -1;
    }
    m->channels = layout ? layout : 2;
    m->headphones = layout == 0;
    m->online = realtime != 0;
    if (realtime)
        connected = true;
    m->id = next + i;
    next += 4;
    devices[i] = m;
    return m->id;
}

void tenon_audio_close(int64_t id) {
    Mixer* m = port_audio(id);
    if (!m)
        return;
    if (m->online) {
        port_sound_end();
        connected = false;
    }
    record_abort(&m->wav);
    dsp_close(&m->effects);
    for (int i = 0; i < DSP_BUSES; ++i)
        dsp_close(&m->buses[i]);
    for (int i = 0; i < CLIPS; i++)
        audio_clip_clear(m->clips + i);
    devices[id % 4] = NULL;
    free(m);
}

int32_t tenon_audio_queued(int64_t id) {
    Mixer* m = port_audio(id);
    return m && m->online ? port_sound_queued() : -1;
}

int32_t tenon_audio_put(int64_t id, int32_t i, double a, double b, double c, double d, double e,
                        double f, double g, double h) {
    Mixer* m = port_audio(id);
    if (!m || (unsigned)i >= BLOCK)
        return 0;
    if (m->effects.live && !m->effects.paused) {
        const double input[] = {a, b, c, d, e, f, g, h};
        return dsp_sample(m->effects.live, m->channels, input, m->out + i * m->channels);
    }
    const float v[] = {a, b, c, d, e, f, g, h};
    for (int k = 0; k < m->channels; ++k) {
        if (!(fabsf(v[k]) <= 1))
            return 0;
        m->out[i * m->channels + k] = v[k];
    }
    return 1;
}

int32_t tenon_audio_send(int64_t id, int32_t start, int32_t count) {
    Mixer* m = port_audio(id);
    if (!m || start < 0 || count < 0 || start > BLOCK - count)
        return 0;
    const float* samples = m->out + start * m->channels;
    if (!m->online)
        return !m->wav.file || record_samples(&m->wav, samples, count * m->channels);
    if (m->channels == 2)
        return port_sound_push(samples, count);
    float stereo[BLOCK * 2];
    for (int i = 0; i < count; i++) {
        const float* v = samples + i * m->channels;
        for (int side = 0; side < 2; side++) {
            float sum = v[side] + 0.7071f * (v[2] + v[side + 4]) + 0.29f * v[3];
            if (m->channels > 6)
                sum += 0.7071f * v[side + 6];
            stereo[2 * i + side] = fminf(1, fmaxf(-1, 0.58f * sum));
        }
    }
    return port_sound_push(stereo, count);
}
