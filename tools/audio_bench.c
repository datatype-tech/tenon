#include "sound.h"
#include <stdint.h>
#include <string.h>
#define REQUIRE(x)                                                                                 \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "Audio benchmark failed at line %d\n", __LINE__);                      \
            exit(EXIT_FAILURE);                                                                    \
        }                                                                                          \
    } while (0)
#include <time.h>

/** Standalone 48 kHz graph with no platform audio, file decoding or speaker dependencies. */
static Mixer mixer;
Mixer* port_audio(int64_t id) {
    return id == 1 ? &mixer : 0;
}
/** Exercise both branches of a wet/dry graph using stable, repeatable source values. */
static void build(int channels) {
    mixer.channels = channels;
    REQUIRE(tenon_audio_graph(1, DSP_BEGIN));
    for (int i = 0; i < 7; i++)
        REQUIRE(tenon_audio_effect(1, DSP_PEAK, i, 0, 68 + 1910 * i, 0.65 + i * .17,
                                   i % 2 ? 2.5 : -1, 0));
    REQUIRE(tenon_audio_effect(1, DSP_LOW, 7, 0, 14000, 1.1, 0, 0));
    REQUIRE(tenon_audio_effect(1, DSP_HIGH, 8, 0, 65, .707, 0, 0));
    REQUIRE(tenon_audio_effect(1, DSP_DELAY_LINE, 9, 0, 3.4, -.45, .8, 0));
    REQUIRE(tenon_audio_effect(1, DSP_PAN, 10, 0, -.21, 0, 0, 0));
    REQUIRE(tenon_audio_effect(1, DSP_WIDTH, 11, 0, 1.2, 0, 0, 0));
    REQUIRE(tenon_audio_effect(1, DSP_COMPRESS, 12, 0, -8, 3, 6, 145));
    REQUIRE(tenon_audio_effect(1, DSP_BLEND, 13, 0, .84, 0, 0, 0));
    REQUIRE(tenon_audio_effect(1, DSP_DRIVE, 14, 0, 12, 0, 0, 0));
    REQUIRE(tenon_audio_effect(1, DSP_CEILING, 15, 0, -3, 0, 0, 0));
    REQUIRE(tenon_audio_graph(1, DSP_COMMIT));
}
int main(int argc, char** argv) {
    if (argc != 2) {
        fprintf(stderr, "Usage: %s NEW-FILE.pcm\n", argv[0]);
        return 2;
    }
    FILE* out = fopen(argv[1], "wbx");
    REQUIRE(out);
    static float result[48000 * 8];
    for (int c = 2; c <= 8; c += 2) {
        if (c == 4)
            continue;
        build(c);
        for (int r = 0; r < 8; r++) {
            REQUIRE(tenon_audio_graph(1, DSP_FLUSH));
            double input[8];
            double start = (double)clock() / CLOCKS_PER_SEC;
            for (int i = 0; i < 48000; i++) {
                for (int k = 0; k < c; k++)
                    input[k] = (double)((i * 31337 + k * 137) % 12551 - 6275) / 6200.;
                REQUIRE(dsp_sample(mixer.effects.live, c, input, result + i * c));
            }
            printf("%d %.4f\n", c, ((double)clock() / CLOCKS_PER_SEC - start) * 1000);
            if (r == 0)
                REQUIRE(fwrite(result, sizeof(float), 48000 * c, out) == (size_t)48000 * c);
        }
        dsp_close(&mixer.effects);
    }
    REQUIRE(fclose(out) == 0);
    return 0;
}
