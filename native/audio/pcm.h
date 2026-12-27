#ifndef TENON_PCM_H
#define TENON_PCM_H
#include <stdint.h>
#include <string.h>
static inline void pcm_put(unsigned char* data, uint32_t value, int size) {
    for (int i = 0; i < size; ++i)
        data[i] = (unsigned char)(value >> (8 * i));
}

static inline int pcm_header(unsigned char* h, int n, uint32_t bytes, int rate) {
    memset(h, 0, 68);
    int size = n == 2 ? 44 : 68;
    memcpy(h, "RIFF", 4);
    pcm_put(h + 4, bytes + size - 8, 4);
    memcpy(h + 8, "WAVEfmt ", 8);
    pcm_put(h + 16, size - 28, 4);
    pcm_put(h + 20, n == 2 ? 1 : 65534, 2);
    pcm_put(h + 22, n, 2);
    pcm_put(h + 24, rate, 4);
    pcm_put(h + 28, rate * 2 * n, 4);
    pcm_put(h + 32, n * 2, 2);
    pcm_put(h + 34, 16, 2);
    if (n > 2) {
        pcm_put(h + 36, 22, 2);
        pcm_put(h + 38, 16, 2);
        pcm_put(h + 40, n == 6 ? 0x3f : 0x63f, 4);
        const uint8_t pcm[] = {1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113};
        memcpy(h + 44, pcm, sizeof(pcm));
    }
    memcpy(h + size - 8, "data", 4);
    pcm_put(h + size - 4, bytes, 4);
    return size;
}
#endif
