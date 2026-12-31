#include "audio.h"
#include "audio/dsp.h"
#include <math.h>
#include <stdio.h>
#include <time.h>

#define CHECK(x)                                                                                   \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "Failed line %d: %s\n", __LINE__, #x);                                 \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

static bool frame(int64_t id, int index, double x) {
    return tenon_audio_put(id, index, x, 0, x, x * 0.5, 0, x, x, 0) == 1;
}

/** Front, rear and side pairs fold independently. Center and LFE remain unchanged. */
static int folding(int64_t id) {
    CHECK(tenon_audio_graph(id, DSP_BEGIN));
    CHECK(tenon_audio_effect(id, DSP_WIDTH, 0, 0, 0, 0, 0, 0));
    CHECK(tenon_audio_effect(id, DSP_PAN, 1, 0, -0.5, 0, 0, 0));
    CHECK(tenon_audio_graph(id, DSP_COMMIT));
    CHECK(frame(id, 0, 1));
    const double expected[] = {0.5, 0.25, 1, 0.5, 0.5, 0.25, 0.5, 0.25};
    for (int k = 0; k < DSP_CHANNELS; k++)
        CHECK(tenon_audio_peak(id, k, 0, 1) == expected[k]);
    CHECK(tenon_audio_peak(id, 8, 0, 1) == -1);
    CHECK(tenon_audio_peak(id, 0, -1, 0) == -1);
    CHECK(tenon_audio_peak(id, 0, 0, INT32_MAX) == -1);
    CHECK(!frame(id, 0, NAN));
    return 0;
}

/** Exercise both endpoints of the delay pool and replace a partially built graph. */
static int limits(int64_t id) {
    CHECK(tenon_audio_graph(id, DSP_BEGIN));
    CHECK(tenon_audio_effect(id, DSP_DELAY_LINE, 0, 0, 1000, 0.95, 1, 0));
    CHECK(tenon_audio_effect(id, DSP_DELAY_LINE, 1, 0, 1000, -0.95, 1, 0));
    CHECK(!tenon_audio_effect(id, DSP_DELAY_LINE, 2, 0, 1, 0, 1, 0));
    CHECK(tenon_audio_graph(id, DSP_COMMIT));
    for (int i = 0; i <= 96000; ++i) {
        CHECK(frame(id, 0, i == 0));
        CHECK(tenon_audio_peak(id, 6, 0, 1) == (double)(i == 96000));
    }
    CHECK(tenon_audio_graph(id, DSP_BEGIN));
    CHECK(!tenon_audio_effect(id, DSP_BLEND, 0, 1, 0.5, 0, 0, 0));
    CHECK(!tenon_audio_effect(id, DSP_GAIN, 0, 0, INFINITY, 0, 0, 0));
    CHECK(tenon_audio_effect(id, DSP_DELAY_LINE, 0, 0, 1, 0, 1, 0));
    CHECK(tenon_audio_graph(id, DSP_BEGIN));
    for (int i = 0; i < DSP_ROWS; ++i)
        CHECK(tenon_audio_effect(id, DSP_GAIN, i, 0, 0, 0, 0, 0));
    CHECK(!tenon_audio_effect(id, DSP_GAIN, DSP_ROWS, 0, 0, 0, 0, 0));
    CHECK(tenon_audio_graph(id, DSP_ABORT));
    CHECK(!tenon_audio_graph(id, DSP_COMMIT));
    return 0;
}

/** Time a dense graph without imposing a hardware-specific threshold on the test runner. */
static int stress(int64_t id) {
    CHECK(tenon_audio_graph(id, DSP_BEGIN));
    for (int i = 0; i < 10; ++i)
        CHECK(tenon_audio_effect(id, DSP_PEAK, i, 0, 20 + i * 2220, 8, 18, 0));
    CHECK(tenon_audio_effect(id, DSP_LOW, 10, 0, 20000, 0.2, 0, 0));
    CHECK(tenon_audio_effect(id, DSP_HIGH, 11, 0, 20, 0.2, 0, 0));
    CHECK(tenon_audio_effect(id, DSP_COMPRESS, 12, 0, -12, 20, 0.1, 2000));
    CHECK(tenon_audio_effect(id, DSP_DRIVE, 13, 0, 24, 0, 0, 0));
    CHECK(tenon_audio_effect(id, DSP_BLEND, 14, 0, 0.5, 0, 0, 0));
    CHECK(tenon_audio_effect(id, DSP_CEILING, 15, 0, -6, 0, 0, 0));
    CHECK(tenon_audio_graph(id, DSP_COMMIT));
    const clock_t start = clock();
    for (int i = 0; i < DSP_HZ; ++i)
        CHECK(frame(id, i % 256, (i & 1) ? 1 : -0.5));
    double elapsed = (double)(clock() - start) / CLOCKS_PER_SEC;
    printf("16 inserts, 8 channels, 48000 frames in %.3f CPU ms\n", elapsed * 1000);
    CHECK(tenon_audio_peak(id, 0, 0, 256) <= 0.502);
    CHECK(tenon_audio_peak(id, 0, 0, 256) > 0.1);
    return 0;
}

static bool submit(int64_t id, int bus, double v) {
    return tenon_audio_bus_step(id, bus, v, v, v, v, v, v, v, v);
}

/** Independent taps, preserved headroom, and rejected staging on a running mix. */
static int inserts(int64_t id) {
    CHECK(!tenon_audio_bus_graph(id, -1, DSP_BEGIN));
    CHECK(!tenon_audio_bus_graph(id, 5, DSP_BEGIN));
    CHECK(!submit(id, 0, 1) && !submit(id, 5, 1));
    for (int bus = 1; bus <= DSP_BUSES; ++bus) {
        CHECK(tenon_audio_bus_graph(id, bus, DSP_BEGIN));
        CHECK(tenon_audio_bus_effect(id, bus, DSP_DELAY_LINE, 0, 0, bus, 0.5, 1, 0));
        CHECK(tenon_audio_bus_graph(id, bus, DSP_COMMIT));
        CHECK(submit(id, bus, 3));
        CHECK(tenon_audio_bus_read(id, bus, 0) == 0);
        CHECK(tenon_audio_bus_graph(id, bus, DSP_BEGIN));
        CHECK(!tenon_audio_bus_effect(id, bus, DSP_DELAY_LINE, 0, 0, 0, 0, 0, 0));
        CHECK(tenon_audio_bus_graph(id, bus, DSP_ABORT));
    }
    for (int i = 1; i <= 192; ++i) {
        for (int bus = 1; bus <= DSP_BUSES; ++bus) {
            CHECK(submit(id, bus, 0));
            double expected = i % (48 * bus) == 0 ? ldexp(3, 1 - i / (48 * bus)) : 0;
            for (int ch = 0; ch < 8; ++ch)
                CHECK(tenon_audio_bus_read(id, bus, ch) == expected);
        }
    }
    CHECK(tenon_audio_bus_graph(id, 1, DSP_PAUSE));
    CHECK(!submit(id, 1, 0) && submit(id, 3, 0));
    CHECK(tenon_audio_bus_graph(id, 1, DSP_RESUME));
    CHECK(tenon_audio_bus_graph(id, 1, DSP_FLUSH));
    CHECK(tenon_audio_bus_read(id, 1, 0) == 0);
    CHECK(tenon_audio_bus_read(id, 4, -1) == 0 && tenon_audio_bus_read(id, 4, 8) == 0);
    CHECK(!submit(id, 1, NAN));
    CHECK(tenon_audio_bus_graph(id, 1, DSP_CLEAR));
    CHECK(!submit(id, 1, 1));
    return 0;
}

static bool collect(int64_t id, int mask, double gain) {
    return tenon_audio_bus_mix(id, 0, mask, gain, 0, 0, 0, 0, 0, 0, 0, 0);
}

/** Last-channel dialogue drives both sides of a music bed even when its own
 * insert silences it. Compare every sample with an analytic detector. */
static int sidechain(int64_t id) {
    CHECK(tenon_audio_graph(id, DSP_BEGIN));
    CHECK(!tenon_audio_effect(id, DSP_DUCK, 0, 4, -20, 4, 2, 60));
    CHECK(tenon_audio_graph(id, DSP_ABORT));
    CHECK(tenon_audio_bus_graph(id, 1, DSP_BEGIN));
    for (int side = 0; side <= 5; ++side) {
        if (side < 2 || side > 4)
            CHECK(!tenon_audio_bus_effect(id, 1, DSP_DUCK, 0, side, -20, 4, 2, 60));
    }
    CHECK(tenon_audio_bus_effect(id, 1, DSP_DUCK, 0, 4, -20, 4, 2, 60));
    CHECK(tenon_audio_bus_graph(id, 1, DSP_COMMIT));
    CHECK(!submit(id, 1, 0.5));
    CHECK(tenon_audio_bus_graph(id, 4, DSP_BEGIN));
    CHECK(tenon_audio_bus_effect(id, 4, DSP_GAIN, 0, 0, -60, 0, 0, 0));
    CHECK(tenon_audio_bus_graph(id, 4, DSP_COMMIT));
    CHECK(!tenon_audio_bus_store(id, 1, 256, 0, 0, 0, 0, 0, 0, 0, 0));
    CHECK(!tenon_audio_bus_store(id, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
    CHECK(!tenon_audio_bus_store(id, 4, 0, 0, 0, 0, 0, 0, 0, 0, NAN));
    double level = 0;
    for (int i = 0; i < 12000; i++) {
        const double v = i < 512 ? -0.8 : 0;
        CHECK(tenon_audio_bus_store(id, 1, 0, 0.4, -0.2, 0, 0, 0, 0, 0, 0));
        CHECK(!collect(id, 1, 0.5) && !collect(id, 9, 0.5));
        CHECK(tenon_audio_bus_store(id, 4, 0, 0, 0, 0, 0, 0, 0, 0, v));
        CHECK(!collect(id, 9, NAN) && collect(id, 9, 0.5) && !collect(id, 9, 0.5));
        level += (fabs(v) - level) * (1 - exp(-1.0 / (i < 512 ? 96 : 2880)));
        double scale = level <= 0.1 ? 1 : pow(level / 0.1, -0.75);
        CHECK(fabs(tenon_audio_bus_value(id, 0) - 0.2 * scale) < 1e-12);
        CHECK(fabs(tenon_audio_bus_value(id, 1) + 0.1 * scale) < 1e-12);
        CHECK(fabs(tenon_audio_bus_value(id, 7) - 0.0005 * v) < 1e-12);
    }
    CHECK(tenon_audio_bus_value(id, 0) == 0.2 && tenon_audio_bus_value(id, 8) == 0);
    return 0;
}

int main(void) {
    int64_t id = tenon_audio_open(8, 0);
    CHECK(id > 0);
    CHECK(!folding(id));
    CHECK(!limits(id));
    CHECK(!stress(id));
    CHECK(!inserts(id));
    CHECK(!sidechain(id));
    tenon_audio_close(id);
    CHECK(!tenon_audio_graph(id, DSP_BEGIN));
    return 0;
}
