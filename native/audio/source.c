#include "source.h"
#include <string.h>
#include <math.h>
#ifdef TENON_PORTABLE
#include "resources.h"
#define STB_VORBIS_NO_STDIO
#else
#include <SDL3/SDL.h>
#endif
#define STB_VORBIS_NO_PUSHDATA_API
#include <stb_vorbis.c>

bool audio_read_bytes(AudioSource* s, int offset, void* dst, int count) {
    if (offset < 0 || count < 0 || count > s->length - offset)
        return false;
#ifdef TENON_PORTABLE
    memcpy(dst, s->memory + offset, (size_t)count);
    return true;
#else
    return !fseek(s->file, offset, SEEK_SET) && fread(dst, 1, count, s->file) == (size_t)count;
#endif
}

/** The memory archive is immutable for the lifetime of the portable player.
 * Native decoders own a seekable file. No second copy of encoded bytes. */
bool audio_source_open(AudioSource* s, const char* path) {
#ifdef TENON_PORTABLE
    s->memory = port_asset(path, &s->length);
    if (!s->memory || s->length > 256 * 1024 * 1024)
        return false;
#else
    SDL_PathInfo info;
    if (!SDL_GetPathInfo(path, &info) || info.type != SDL_PATHTYPE_FILE || info.size < 12 ||
        info.size > 1024u * 1024 * 1024)
        return false;
    s->length = (int)info.size;
    s->file = fopen(path, "rb");
    if (!s->file)
        return false;
#endif
    char tag[4];
    if (!audio_read_bytes(s, 0, tag, 4))
        return false;
    if (memcmp(tag, "OggS", 4))
        return audio_wave_parse(s);
#ifdef TENON_PORTABLE
    s->vorbis = stb_vorbis_open_memory(s->memory, s->length, NULL, NULL);
#else
    rewind(s->file);
    s->vorbis = stb_vorbis_open_file(s->file, 0, NULL, NULL);
#endif
    if (!s->vorbis)
        return false;
    stb_vorbis_info fmt = stb_vorbis_get_info(s->vorbis);
    unsigned length = stb_vorbis_stream_length_in_samples(s->vorbis);
    if (fmt.sample_rate < 8000 || fmt.sample_rate > 192000 || fmt.channels < 1 ||
        fmt.channels > 2 || !length || length > 7200 * fmt.sample_rate)
        return false;
    s->frames = (int)length;
    s->rate = (int)fmt.sample_rate;
    s->channels = fmt.channels;
    return true;
}

bool audio_read_frames(AudioSource* s, int start, int count, float* dst) {
    if (start < 0 || count <= 0 || count > PAGE_FRAMES || count > s->frames - start)
        return false;
    bool jump = start != s->cursor;
    if (jump)
        ++s->seeks;
    s->cursor = -1;
    if (s->vorbis) {
        if (jump && !stb_vorbis_seek(s->vorbis, (unsigned)start))
            return false;
        int n = count * s->channels;
        if (stb_vorbis_get_samples_float_interleaved(s->vorbis, s->channels, dst, n) != count)
            return false;
        for (int i = 0; i < n; ++i)
            dst[i] = isfinite(dst[i]) ? fmaxf(-1, fminf(1, dst[i])) : 0;
    } else if (!audio_wave_read(s, start, count, dst)) {
        return false;
    }
    s->cursor = start + count;
    return true;
}

void audio_source_close(AudioSource* s) {
    if (s->vorbis)
        stb_vorbis_close(s->vorbis);
#ifndef TENON_PORTABLE
    if (s->file)
        fclose(s->file);
#endif
}
