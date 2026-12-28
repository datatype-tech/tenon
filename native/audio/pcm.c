#include "source.h"
#include <math.h>
#include <string.h>

static uint32_t little(const unsigned char* p, int bytes) {
    uint32_t value = 0;
    for (int i = 0; i < bytes; ++i)
        value |= (uint32_t)p[i] << (8 * i);
    return value;
}

bool audio_wave_parse(AudioSource* s) {
    unsigned char buf[16];
    if (!audio_read_bytes(s, 0, buf, 12) || memcmp(buf, "RIFF", 4) || memcmp(buf + 8, "WAVE", 4))
        return false;
    uint32_t total = little(buf + 4, 4);
    if (total < 36 || total > (unsigned)(s->length - 8))
        return false;
    int end = (int)total + 8, stride = 0, offset = 12;
    for (int chunks = 0; offset <= end - 8 && chunks < 4096; ++chunks) {
        if (!audio_read_bytes(s, offset, buf, 8))
            return false;
        offset += 8;
        uint32_t length = little(buf + 4, 4);
        if (length > (unsigned)(end - offset))
            return false;
        if (!memcmp(buf, "fmt ", 4)) {
            if (stride || length < 16 || !audio_read_bytes(s, offset, buf, 16))
                return false;
            s->format = (int)little(buf, 2);
            s->channels = (int)little(buf + 2, 2);
            s->rate = (int)little(buf + 4, 4);
            stride = (int)little(buf + 12, 2);
            int bits = (int)little(buf + 14, 2);
            s->bytes = bits / 8;
            if ((s->format != 1 && !(s->format == 3 && bits == 32)) || bits % 8 || bits < 8 ||
                bits > 32 || s->channels < 1 || s->channels > 2 || s->rate < 8000 ||
                s->rate > 192000 || stride != s->bytes * s->channels)
                return false;
        } else if (!memcmp(buf, "data", 4)) {
            if (!stride || !length || length % stride)
                return false;
            s->offset = offset;
            s->frames = (int)length / stride;
            return s->frames <= 7200 * s->rate;
        }
        offset += (int)length + (length & 1);
    }
    return false;
}

bool audio_wave_read(AudioSource* s, int start, int count, float* dst) {
    unsigned char raw[PAGE_FRAMES * 8];
    int bytes = s->bytes, n = count * s->channels;
    if (!audio_read_bytes(s, s->offset + start * bytes * s->channels, raw, n * bytes))
        return false;
    for (int i = 0; i < n; ++i) {
        uint32_t word = little(raw + i * bytes, bytes);
        if (s->format == 3) {
            float v;
            memcpy(&v, &word, 4);
            dst[i] = isfinite(v) ? fmaxf(-1, fminf(1, v)) : 0;
        } else if (bytes == 1) {
            dst[i] = ((int)word - 128) / 128.0f;
        } else {
            dst[i] = (int32_t)(word << (32 - 8 * bytes)) * (1.0f / 2147483648.0f);
        }
    }
    return true;
}
