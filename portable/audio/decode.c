#include "sound.h"
#define STB_VORBIS_NO_STDIO
#define STB_VORBIS_NO_PUSHDATA_API
#include <stb_vorbis.c>

static int64_t next = CLIPS;
enum { MAX_SAMPLES = RATE * 300 };
static Clip* find(Mixer* m, int64_t key) {
    Clip* c = m && key > 0 ? m->clips + key % CLIPS : NULL;
    return c && c->id == key ? c : NULL;
}
static uint32_t read32(const unsigned char* p) {
    return p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24);
}

typedef struct {
    int channels, frames, rate;
    float* values;
} Decoded;

// mono/stereo PCM 8/16/24/32 or IEEE float32 WAV
static bool wave(Decoded* sound, const unsigned char* p, int n) {
    if (n < 44 || memcmp(p, "RIFF", 4) || memcmp(p + 8, "WAVE", 4))
        return false;
    unsigned stride = 0, bytes = 0, type = 0;
    for (int i = 12; i <= n - 8;) {
        uint32_t len = read32(p + i + 4);
        if (len > (unsigned)(n - i - 8))
            return false;
        const unsigned char* data = p + i + 8;
        if (!memcmp(p + i, "fmt ", 4) && len >= 16) {
            type = read32(data) & 65535;
            sound->channels = read32(data) >> 16;
            sound->rate = read32(data + 4);
            stride = read32(data + 12) & 65535;
            unsigned bits = read32(data + 12) >> 16;
            bytes = bits / 8;
            if ((type != 1 && !(type == 3 && bits == 32)) || bytes < 1 || bytes > 4 || bits % 8 ||
                sound->channels < 1 || sound->channels > 2 || sound->rate < 8000 ||
                sound->rate > 192000 || stride != bytes * sound->channels)
                return false;
        } else if (!memcmp(p + i, "data", 4) && stride > 0) {
            if (len == 0 || len % stride || len / stride > MAX_SAMPLES)
                return false;
            sound->frames = len / stride;
            sound->values = malloc((size_t)len / bytes * sizeof(float));
            if (!sound->values)
                return false;
            for (unsigned k = 0; k < len / bytes; k++, data += bytes) {
                float v = 0;
                if (type == 3)
                    memcpy(&v, data, 4);
                else if (bytes == 1)
                    v = (data[0] - 128) / 128.0f;
                else {
                    uint32_t word = 0;
                    for (unsigned j = 0; j < bytes; j++)
                        word |= (uint32_t)data[j] << (8 * j);
                    v = (int32_t)(word << (32 - 8 * bytes)) * (1.0f / 2147483648.0f);
                }
                sound->values[k] = isfinite(v) ? fmaxf(-1, fminf(1, v)) : 0;
            }
            return true;
        }
        i += 8 + len + (len & 1);
    }
    return false;
}

static bool vorbis(Decoded* s, const unsigned char* p, int n) {
    stb_vorbis* f = stb_vorbis_open_memory(p, n, NULL, NULL);
    if (!f)
        return false;
    stb_vorbis_info info = stb_vorbis_get_info(f);
    unsigned frames = stb_vorbis_stream_length_in_samples(f);
    bool ok = false;
    if (info.channels >= 1 && info.channels <= 2 && info.sample_rate >= 8000 &&
        info.sample_rate <= 192000 && frames > 0 && frames <= MAX_SAMPLES) {
        s->channels = info.channels;
        s->frames = frames;
        s->rate = info.sample_rate;
        int length = s->frames * s->channels;
        s->values = malloc(sizeof(float) * (size_t)length);
        ok = s->values && stb_vorbis_get_samples_float_interleaved(f, s->channels, s->values,
                                                                   length) == s->frames;
    }
    stb_vorbis_close(f);
    return ok;
}
static bool decode(Clip* clip, const char* path, int limit) {
    int n;
    const unsigned char* p = port_asset(path, &n);
    if (!p || n < 12 || n > 256 * 1024 * 1024)
        return false;
    Decoded s = {0};
    bool ok = !memcmp(p, "OggS", 4) ? vorbis(&s, p, n) : wave(&s, p, n);
    if (!ok) {
        free(s.values);
        return false;
    }
    int count = (int)(((int64_t)s.frames * RATE + s.rate / 2) / s.rate);
    if (count <= 0 || count > limit) {
        free(s.values);
        return false;
    }
    float* out = malloc((size_t)count * 2 * sizeof(float));
    if (!out) {
        free(s.values);
        return false;
    }
    for (int i = 0; i < count; ++i) {
        double pos = (double)i * s.rate / RATE;
        int a = (int)pos, b = a + 1 < s.frames ? a + 1 : a;
        float t = (float)(pos - a);
        for (int side = 0; side < 2; side++) {
            int k = side % s.channels;
            float u = s.values[a * s.channels + k], v = s.values[b * s.channels + k];
            float val = u + (v - u) * t;
            out[2 * i + side] = isfinite(val) ? fmaxf(-1, fminf(1, val)) : 0;
        }
    }
    free(s.values);
    clip->data = out;
    clip->frames = count;
    return true;
}

int64_t tenon_audio_load(int64_t id, const char* path) {
    Mixer* m = port_audio(id);
    if (!m || !path || next > INT64_MAX - CLIPS)
        return -1;
    for (int i = 0; i < CLIPS; i++)
        if (!m->clips[i].id) {
            Clip* clip = m->clips + i;
            if (!decode(clip, path, MAX_SAMPLES - m->frames))
                return -1;
            m->frames += clip->frames;
            clip->id = next + i;
            next += CLIPS;
            return clip->id;
        }
    return -1;
}
double tenon_audio_duration(int64_t id, int64_t clip) {
    Clip* c = find(port_audio(id), clip);
    return c ? (double)c->frames / RATE : -1;
}
double tenon_audio_pcm(int64_t id, int64_t clip, int32_t sample, int32_t side) {
    Clip* c = find(port_audio(id), clip);
    return c && (unsigned)sample < (unsigned)c->frames && (unsigned)side < 2
               ? c->data[2 * sample + side]
               : 0;
}
int32_t tenon_audio_unload(int64_t id, int64_t clip) {
    Mixer* m = port_audio(id);
    Clip* c = find(m, clip);
    if (!c)
        return 0;
    m->frames -= c->frames;
    free(c->data);
    *c = (Clip){0};
    return 1;
}
