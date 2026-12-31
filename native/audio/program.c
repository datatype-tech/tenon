#ifdef TENON_PORTABLE
#include "sound.h"
#define audio_device port_audio
#else
#include "mixer.h"
#endif
#include <stdlib.h>
#include <string.h>

static void release(DspGraph* g) {
    if (!g)
        return;
    for (int i = 0; i < g->count; ++i)
        free(g->nodes[i].delay);
    free(g);
}

void dsp_close(AudioEffects* fx) {
    release(fx->live);
    release(fx->staged);
    *fx = (AudioEffects){0};
}

static void flush(DspGraph* g) {
    memset(g->stage, 0, sizeof(g->stage));
    for (int i = 0; i < g->count; ++i) {
        DspNode* n = &g->nodes[i];
        n->pos = 0;
        n->envelope = 0;
        memset(n->memory, 0, sizeof(n->memory));
        if (n->delay)
            memset(n->delay, 0, sizeof(double) * (size_t)n->frames * DSP_CHANNELS);
    }
}

static AudioEffects* rack(int64_t id, int bus) {
    Mixer* m = audio_device(id);
    if (!m || bus < 0 || bus > DSP_BUSES)
        return NULL;
    return bus ? m->buses + bus - 1 : &m->effects;
}

int32_t tenon_audio_graph(int64_t id, int32_t action) {
    return tenon_audio_bus_graph(id, 0, action);
}

int32_t tenon_audio_bus_graph(int64_t id, int32_t bus, int32_t action) {
    AudioEffects* fx = rack(id, bus);
    if (!fx)
        return 0;
    if (action == DSP_FLUSH || action == DSP_CLEAR ||
        (action == DSP_COMMIT && fx->staged && fx->staged->count)) {
        Mixer* m = audio_device(id);
        for (int i = 0; i < BLOCK; ++i)
            m->inputs[i].ready = 0;
    }
    switch (action) {
    case DSP_CLEAR:
        dsp_close(fx);
        break;
    case DSP_BEGIN:
        release(fx->staged);
        fx->staged = calloc(1, sizeof(DspGraph));
        return fx->staged != NULL;
    case DSP_COMMIT:
        if (!fx->staged || !fx->staged->count)
            return 0;
        release(fx->live);
        fx->live = fx->staged;
        fx->staged = NULL;
        break;
    case DSP_ABORT:
        release(fx->staged);
        fx->staged = NULL;
        break;
    case DSP_PAUSE:
    case DSP_RESUME:
        fx->paused = action == DSP_PAUSE;
        break;
    case DSP_FLUSH:
        if (fx->live)
            flush(fx->live);
        break;
    default:
        return 0;
    }
    return 1;
}

static bool within(double v, double low, double high) {
    return v >= low && v <= high;
}

/** Normalize the biquad coefficients once. Frequency is in Hz and Q is dimensionless. */
static void design(DspNode* n, double frequency, double q, double gain) {
    double w = 6.283185307179586 * frequency / DSP_HZ, c = cos(w), alpha = sin(w) / (2 * q);
    double a = n->op == DSP_PEAK ? pow(10, gain / 40) : 1;
    double scale = 1 / (1 + alpha / a);
    double sign = n->op == DSP_HIGH ? -1 : 1;
    double tap = (1 - sign * c) / 2;
    n->b[0] = (n->op == DSP_PEAK ? 1 + alpha * a : tap) * scale;
    n->b[1] = (n->op == DSP_PEAK ? -2 * c : 2 * sign * tap) * scale;
    n->b[2] = (n->op == DSP_PEAK ? 1 - alpha * a : tap) * scale;
    n->b[3] = -2 * c * scale;
    n->b[4] = (1 - alpha / a) * scale;
}

static bool setup(DspGraph* g, DspNode* n, double x, double y, double z, double w) {
    switch (n->op) {
    case DSP_GAIN:
    case DSP_CEILING:
    case DSP_DRIVE:
        if (!within(x, n->op == DSP_DRIVE ? 0 : -60,
                    n->op == DSP_CEILING ? 0 : (n->op == DSP_GAIN ? 18 : 24)))
            return false;
        n->x = pow(10, x / 20);
        break;
    case DSP_LOW:
    case DSP_HIGH:
    case DSP_PEAK:
        if (!within(x, 20, 20000) || !within(y, 0.2, 8) || !within(z, -18, 18))
            return false;
        design(n, x, y, z);
        break;
    case DSP_DELAY_LINE:
        if (!within(x, 1, 1000) || !within(y, -0.95, 0.95) || !within(z, 0, 1))
            return false;
        n->frames = (int)floor(x * 48 + 0.5);
        if (n->frames + g->samples > DSP_DELAY)
            return false;
        n->delay = calloc((size_t)n->frames * DSP_CHANNELS, sizeof(double));
        if (!n->delay)
            return false;
        g->samples += n->frames;
        n->y = y;
        n->z = z;
        break;
    case DSP_COMPRESS:
    case DSP_DUCK:
        if (!within(x, -60, 0) || !within(y, 1, 20) || !within(z, 0.1, 200) || !within(w, 5, 2000))
            return false;
        n->x = pow(10, x / 20);
        n->y = 1 / y - 1;
        n->z = 1 - exp(-1 / (48 * z));
        n->w = 1 - exp(-1 / (48 * w));
        break;
    case DSP_WIDTH:
    case DSP_BLEND:
        n->x = x;
        return within(x, 0, n->op == DSP_BLEND ? 1 : 2);
    case DSP_PAN:
        n->x = 1 - fmax(0, x);
        n->y = 1 + fmin(0, x);
        return within(x, -1, 1);
    default:
        return false;
    }
    return true;
}

int32_t tenon_audio_effect(int64_t id, int32_t op, int32_t src, int32_t side, double x, double y,
                           double z, double w) {
    return tenon_audio_bus_effect(id, 0, op, src, side, x, y, z, w);
}

int32_t tenon_audio_bus_effect(int64_t id, int32_t bus, int32_t op, int32_t src, int32_t side,
                               double x, double y, double z, double w) {
    AudioEffects* fx = rack(id, bus);
    DspGraph* g = fx ? fx->staged : NULL;
    if (!g || g->count >= DSP_ROWS || src < 0 || src > g->count || !isfinite(x) || !isfinite(y) ||
        !isfinite(z) || !isfinite(w))
        return 0;
    if (op == DSP_DUCK) {
        if (bus == 0 || side < 1 || side > DSP_BUSES || side == bus)
            return 0;
    } else if (side < 0 || side > g->count || (op != DSP_BLEND && side != 0))
        return 0;
    DspNode node = {.op = op, .input = src, .side = side};
    if (!setup(g, &node, x, y, z, w))
        return 0;
    if (op == DSP_DUCK)
        g->keys |= 1 << (side - 1);
    g->nodes[g->count++] = node;
    return 1;
}

double tenon_audio_peak(int64_t id, int32_t channel, int32_t start, int32_t count) {
    Mixer* m = audio_device(id);
    if (!m || channel < 0 || channel >= m->channels || start < 0 || count < 0 ||
        start > BLOCK - count)
        return -1;
    double peak = 0;
    for (int i = start; i < start + count; i++)
        peak = fmax(peak, fabs(m->out[i * m->channels + channel]));
    return peak;
}
