#include "dsp.h"
#include <math.h>
#include <stddef.h>

/** Inputs and coefficients are finite. Keep saturation in the vectorizable channel loop. */
static inline double bound(double x, double ceiling) {
    return x < -ceiling ? -ceiling : x > ceiling ? ceiling : x;
}

/** Transposed direct form II with independent channel state for each section. */
static double filter(DspNode* n, int k, double input) {
    double out = n->b[0] * input + n->memory[0][k];
    n->memory[0][k] = n->b[1] * input - n->b[3] * out + n->memory[1][k];
    n->memory[1][k] = n->b[2] * input - n->b[4] * out;
    return out;
}

/** Link envelope detection across all channels to preserve the stereo image. */
static double compress(DspNode* n, const double* samples, int channels) {
    double peak = 0;
    for (int k = 0; k < channels; ++k)
        peak = peak < fabs(samples[k]) ? fabs(samples[k]) : peak;
    double alpha = peak > n->envelope ? n->z : n->w;
    n->envelope += (peak - n->envelope) * alpha;
    return n->envelope <= n->x ? 1.0 : pow(n->envelope / n->x, n->y);
}

static double channel(DspNode* n, int k, const double* a, const double* b, double gain) {
    const double x = a[k];
    switch (n->op) {
    case DSP_LOW:
    case DSP_HIGH:
    case DSP_PEAK:
        return filter(n, k, x);
    case DSP_DELAY_LINE: {
        double* tap = n->delay + n->pos * DSP_CHANNELS + k;
        const double delayed = *tap;
        *tap = x + n->y * delayed;
        return x + (delayed - x) * n->z;
    }
    case DSP_COMPRESS:
    case DSP_DUCK:
        return x * gain;
    case DSP_WIDTH:
        return k == 2 || k == 3 ? x : x + (a[k ^ 1] - x) * (1 - n->x) * 0.5;
    case DSP_PAN:
        return k == 2 || k == 3 ? x : x * ((k & 1) ? n->y : n->x);
    case DSP_BLEND:
        return x + (b[k] - x) * n->x;
    case DSP_CEILING:
        return bound(x, n->x);
    case DSP_DRIVE:
        return (x * n->x) / (1 + fabs(x * n->x));
    default:
        return x * n->x;
    }
}

/** Process precisely one frame. All taps and work buffers were allocated at commit time.
 * @param input Interleaved input frame before final peak limiting.
 */
bool dsp_keyed(DspGraph* graph, int channels, const double* input, const DspInputs* inputs) {
    if (!graph || channels < 2 || channels > DSP_CHANNELS || (channels & 1))
        return false;
    if (graph->keys && (!inputs || (inputs->ready & graph->keys) != graph->keys))
        return false;
    for (int k = 0; k < channels; ++k) {
        if (!(fabs(input[k]) <= 1.0e6))
            return false;
        graph->stage[0][k] = input[k];
    }
    for (int i = 0; i < graph->count; ++i) {
        DspNode* n = graph->nodes + i;
        const double* a = graph->stage[n->input];
        const double* b = graph->stage[n->side];
        double* dst = graph->stage[i + 1];
        double gain = 1;
        if (n->op == DSP_COMPRESS)
            gain = compress(n, a, channels);
        else if (n->op == DSP_DUCK)
            gain = compress(n, inputs->dry[n->side - 1], channels);
        for (int k = 0; k < channels; ++k) {
            const double v = channel(n, k, a, b, gain);
            dst[k] = bound(v, 64.0);
        }
        if (n->frames && ++n->pos == n->frames)
            n->pos = 0;
    }
    return true;
}

bool dsp_run(DspGraph* graph, int channels, const double* input) {
    return dsp_keyed(graph, channels, input, NULL);
}

/** Limit the final device signal only after all contributing buses have been summed. */
bool dsp_sample(DspGraph* graph, int channels, const double* input, float* output) {
    if (!output || !dsp_run(graph, channels, input))
        return false;
    for (int k = 0; k < channels; ++k)
        output[k] = (float)bound(graph->stage[graph->count][k], 1.0);
    return true;
}
