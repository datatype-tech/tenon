#ifdef TENON_PORTABLE
#include "sound.h"
#define audio_device port_audio
#else
#include "mixer.h"
#endif

/** Insert buses are independent of the master and the device's output block. */
int32_t tenon_audio_bus_step(int64_t id, int32_t bus, double a, double b, double c, double d,
                             double e, double f, double g, double h) {
    Mixer* m = audio_device(id);
    if (!m || bus < 1 || bus > DSP_BUSES)
        return 0;
    AudioEffects* fx = m->buses + bus - 1;
    const double values[] = {a, b, c, d, e, f, g, h};
    return !fx->paused && dsp_run(fx->live, m->channels, values);
}

double tenon_audio_bus_read(int64_t id, int32_t bus, int32_t channel) {
    Mixer* m = audio_device(id);
    if (!m || bus < 1 || bus > DSP_BUSES || channel < 0 || channel >= m->channels)
        return 0;
    DspGraph* g = m->buses[bus - 1].live;
    return g ? g->stage[g->count][channel] : 0;
}

/** Capture a post-fader, pre-insert frame. Detectors see dry samples even when the
 * source has its own processing, so reciprocal sends have no evaluation cycle. */
int32_t tenon_audio_bus_store(int64_t id, int32_t bus, int32_t frame, double a, double b, double c,
                              double d, double e, double f, double g, double h) {
    Mixer* m = audio_device(id);
    if (!m || bus < 1 || bus > DSP_BUSES || frame < 0 || frame >= BLOCK)
        return 0;
    DspInputs* input = &m->inputs[frame];
    int bit = 1 << (bus - 1);
    input->ready &= ~bit;
    const double values[] = {a, b, c, d, e, f, g, h};
    for (int ch = 0; ch < m->channels; ++ch) {
        if (!(fabs(values[ch]) <= 1.0e6))
            return 0;
        input->dry[bus - 1][ch] = values[ch];
    }
    input->ready |= bit;
    return 1;
}

/** Validate every dependency before advancing a filter or delay on any bus.
 * @param mask Bits 0..3 identify the participating buses, including dry detectors.
 * @param gain Timeline master gain, applied once after each insert.
 */
int32_t tenon_audio_bus_mix(int64_t id, int32_t frame, int32_t mask, double gain, double a,
                            double b, double c, double d, double e, double f, double g, double h) {
    Mixer* m = audio_device(id);
    if (!m || frame < 0 || frame >= BLOCK || mask < 1 || mask >= (1 << DSP_BUSES) ||
        !(gain >= 0 && gain <= 1))
        return 0;
    DspInputs* input = &m->inputs[frame];
    if (input->ready != mask)
        return 0;
    for (int bus = 0; bus < DSP_BUSES; ++bus) {
        AudioEffects* fx = m->buses + bus;
        if ((mask & (1 << bus)) && (fx->paused || (fx->live && (fx->live->keys & ~mask))))
            return 0;
    }
    double out[] = {a, b, c, d, e, f, g, h};
    for (int ch = 0; ch < m->channels; ++ch)
        if (!(fabs(out[ch]) <= 1.0e6))
            return 0;
    for (int bus = 0; bus < DSP_BUSES; ++bus) {
        if (!(mask & (1 << bus)))
            continue;
        DspGraph* graph = m->buses[bus].live;
        const double* signal = input->dry[bus];
        if (graph) {
            if (!dsp_keyed(graph, m->channels, signal, input))
                return 0;
            signal = graph->stage[graph->count];
        }
        for (int ch = 0; ch < m->channels; ++ch)
            out[ch] += signal[ch] * gain;
    }
    input->ready = 0;
    for (int ch = 0; ch < m->channels; ++ch)
        m->sum[ch] = out[ch];
    return 1;
}

double tenon_audio_bus_value(int64_t id, int32_t channel) {
    Mixer* m = audio_device(id);
    return m && channel >= 0 && channel < m->channels ? m->sum[channel] : 0;
}
