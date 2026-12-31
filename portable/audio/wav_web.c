#ifdef __wasm__
#include "sound.h"
#include "audio/pcm.h"
#define HOST(name) __attribute__((import_module("tenon"), import_name(#name)))
HOST(wave) extern int web_wave(const void* data, int bytes);

/** Only explicitly requested offline renders allocate this buffer. The JS
 * host keeps a local Blob until the page is closed or a new render finishes. */
enum { MAX_BYTES = 96 * 1024 * 1024 };
void record_abort(Recording* wav) {
    free(wav->pcm);
    *wav = (Recording){0};
}
int32_t tenon_audio_record(int64_t id, const char* path) {
    Mixer* m = port_audio(id);
    if (!m || m->online || m->wav.file || !path || !*path)
        return 0;
    Recording* w = &m->wav;
    w->pcm = malloc(4096);
    if (!w->pcm)
        return 0;
    w->capacity = 4096;
    w->file = true;
    return 1;
}
bool record_samples(Recording* w, const float* samples, int count) {
    if (!w->file || w->failed || (unsigned)count > BLOCK * CHANNELS)
        return false;
    int end = w->bytes + 2 * count + 68;
    if (end > MAX_BYTES) {
        w->failed = true;
        return false;
    }
    if (end > w->capacity) {
        int capacity = w->capacity > MAX_BYTES / 2 ? MAX_BYTES : w->capacity * 2;
        uint8_t* p = realloc(w->pcm, capacity);
        if (!p) {
            w->failed = true;
            return false;
        }
        w->pcm = p;
        w->capacity = capacity;
    }
    int16_t* dest = (int16_t*)(w->pcm + 68 + w->bytes);
    for (int i = 0; i < count; ++i)
        dest[i] = (int16_t)lrintf(samples[i] * 32767.0f);
    w->bytes += 2 * count;
    return true;
}
int32_t tenon_audio_finish(int64_t id) {
    Mixer* m = port_audio(id);
    if (!m || m->online || !m->wav.file)
        return 0;
    Recording* w = &m->wav;
    int size = pcm_header(w->pcm, m->channels, w->bytes, RATE);
    if (size != 68)
        memmove(w->pcm + size, w->pcm + 68, w->bytes);
    bool ok = !w->failed && web_wave(w->pcm, w->bytes + size);
    record_abort(w);
    return ok;
}
#endif
