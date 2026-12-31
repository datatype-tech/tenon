#ifndef TENON_AUDIO_EFFECTS_H
#define TENON_AUDIO_EFFECTS_H
#include <stdbool.h>

enum { DSP_BUSES = 4, DSP_ROWS = 16, DSP_CHANNELS = 8, DSP_HZ = 48000, DSP_DELAY = 2 * DSP_HZ };
enum {
    DSP_GAIN = 1,
    DSP_LOW,
    DSP_HIGH,
    DSP_PEAK,
    DSP_DELAY_LINE,
    DSP_COMPRESS,
    DSP_WIDTH,
    DSP_PAN,
    DSP_BLEND,
    DSP_CEILING,
    DSP_DRIVE,
    DSP_DUCK
};
enum { DSP_CLEAR, DSP_BEGIN, DSP_COMMIT, DSP_ABORT, DSP_PAUSE, DSP_RESUME, DSP_FLUSH };

typedef struct {
    int op, input, side, frames, pos;
    double x, y, z, w, b[5], memory[2][DSP_CHANNELS], envelope;
    double* delay;
} DspNode;

typedef struct {
    DspNode nodes[DSP_ROWS];
    double stage[DSP_ROWS + 1][DSP_CHANNELS];
    int count, samples, keys;
} DspGraph;

/** One dry frame per bus, retained until every dependent processor has read it. */
typedef struct {
    double dry[DSP_BUSES][DSP_CHANNELS];
    int ready;
} DspInputs;

/** Owned by the mixing thread. A new graph is staged before replacing the current one. */
typedef struct {
    DspGraph *live, *staged;
    bool paused;
} AudioEffects;

void dsp_close(AudioEffects* effects);
/** Compute the last stage in double precision, retaining headroom before the master. */
bool dsp_run(DspGraph* graph, int channels, const double* input);
bool dsp_keyed(DspGraph* graph, int channels, const double* input, const DspInputs* inputs);
bool dsp_sample(DspGraph* graph, int channels, const double* input, float* output);
#endif
