#include "sound.h"

int32_t tenon_audio_reset(int64_t id, int32_t slot) {
    Mixer* m = port_audio(id);
    if (!m || (unsigned)slot >= VOICES)
        return 0;
    memset(&m->pan[slot], 0, sizeof(Panner));
    return 1;
}

int32_t tenon_audio_input(int64_t id, int32_t sample, double value) {
    Mixer* m = port_audio(id);
    if (!m || (unsigned)sample >= BLOCK || !(fabs(value) < 1e6))
        return 0;
    m->dry[sample] = (float)value;
    return 1;
}

/** Equal-power panning in listener space. Headphones also get a fractional
 * interaural delay and a low-pass filter on the far ear. */
static void gains(int channels, float x, float z, float* g) {
    if (channels == 2) {
        float pan = fmaxf(-1, fminf(1, x));
        g[0] = sqrtf(0.5f - 0.5f * pan);
        g[1] = sqrtf(0.5f + 0.5f * pan);
        return;
    }
    /** WAVE channel order FL FR FC LFE BL BR SL SR. */
    static const float sx[] = {-0.5f, 0.5f, 0, 0, -0.57f, 0.57f, -1, 1};
    static const float sz[] = {-0.866f, -0.866f, -1, 0, 0.822f, 0.822f, 0, 0};
    float floor = fmaxf(0, 1 - x * x - z * z) * 0.27f;
    float power = 0;
    for (int i = 0; i < channels; i++) {
        float d = fmaxf(0, sx[i] * x + sz[i] * z);
        g[i] = i == 3 ? 0 : floor + d * d * d;
        power += g[i] * g[i];
    }
    float scale = 1 / sqrtf(fmaxf(0.0001f, power));
    for (int i = 0; i < channels; i++)
        g[i] *= scale;
}

static float delayed(Panner* p, int ear, float lag, float target, float alpha, float back) {
    float delay = p->lag[ear] + alpha * (lag - p->lag[ear]);
    int whole = (int)delay;
    float t = delay - whole;
    int i = (p->cursor + 64 - whole) % 64;
    float x = p->delay[i] * (1 - t) + p->delay[(i + 63) % 64] * t;
    float k = 1.0f / (1.0f + 0.082f * delay + 0.53f * back);
    p->filter[ear] += k * (x - p->filter[ear]);
    float gain = p->gain[ear] + alpha * (target - p->gain[ear]);
    return gain * p->filter[ear];
}

int32_t tenon_audio_apply(int64_t id, int32_t slot, int32_t tail, double x, double y, double z) {
    Mixer* m = port_audio(id);
    if (!m || (unsigned)slot >= VOICES || !(fabs(x * x + y * y + z * z - 1) < 0.001))
        return -1;
    Panner* p = &m->pan[slot];
    float g[CHANNELS] = {0};
    gains(m->channels, x, z, g);
    float lag[2] = {30 * fmaxf(0, x), 30 * fmaxf(0, -x)};
    if (!p->ready) {
        memcpy(p->lag, lag, sizeof lag);
        memcpy(p->gain, g, sizeof g);
        p->ready = true;
    }
    for (int i = 0; i < BLOCK; i++) {
        float a = (float)(i + 1) / BLOCK;
        float input = tail ? 0 : m->dry[i];
        if (m->headphones) {
            p->delay[p->cursor] = input;
            for (int k = 0; k < 2; k++)
                m->signal[k][i] = delayed(p, k, lag[k], g[k], a, fmaxf(0, z));
            p->cursor = (p->cursor + 1) % 64;
        } else {
            for (int k = 0; k < m->channels; k++)
                m->signal[k][i] = input * (p->gain[k] + a * (g[k] - p->gain[k]));
        }
    }
    memcpy(p->lag, lag, sizeof lag);
    memcpy(p->gain, g, sizeof g);
    return m->headphones && !tail;
}

double tenon_audio_output(int64_t id, int32_t sample, int32_t channel) {
    Mixer* m = port_audio(id);
    if (!m || (unsigned)sample >= BLOCK || (unsigned)channel >= (unsigned)m->channels)
        return 0;
    return m->signal[channel][sample];
}
