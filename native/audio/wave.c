#define _POSIX_C_SOURCE 200809L
#include "pcm.h"
#ifdef TENON_PORTABLE
#include "sound.h"
#define audio_lock port_audio
#define audio_unlock(m) ((void)(m))
#else
#include "mixer.h"
#endif
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#include <process.h>
#endif
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/stat.h>

static bool header(Recording* r, int n) {
    unsigned char h[68];
    int size = pcm_header(h, n, r->bytes, RATE);
    return fwrite(h, 1, size, r->file) == (size_t)size;
}

void record_abort(Recording* r) {
    if (r->file)
        fclose(r->file);
    if (r->temp)
        unlink(r->temp);
    free(r->path);
    free(r->temp);
    *r = (Recording){0};
}

bool record_samples(Recording* r, const float* samples, int count) {
    int16_t pcm[BLOCK * CHANNELS];
    if (r->failed || count < 0 || count > BLOCK * CHANNELS ||
        r->bytes > UINT32_MAX - 68u - 2u * count) {
        r->failed = true;
        return false;
    }
    for (int i = 0; i < count; ++i)
        pcm[i] = (int16_t)lrintf(samples[i] * 32767.0f);
    if (fwrite(pcm, 2, count, r->file) != (size_t)count)
        r->failed = true;
    r->bytes += count * 2;
    return !r->failed;
}

int32_t tenon_audio_record(int64_t id, const char* path) {
#ifdef TENON_PORTABLE
    extern const char* audio_file;
    if (audio_file && path && !strcmp(path, "record.wav"))
        path = audio_file;
#endif
    Mixer* m = audio_lock(id);
    if (!m || m->online || m->wav.file || !path || !*path) {
        audio_unlock(m);
        return 0;
    }
#ifdef _WIN32
    DWORD attr = GetFileAttributesA(path);
    if (attr != INVALID_FILE_ATTRIBUTES &&
        (attr & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT))) {
        audio_unlock(m);
        return 0;
    }
#else
    struct stat st;
    if (!lstat(path, &st) && !S_ISREG(st.st_mode)) {
        audio_unlock(m);
        return 0;
    }
#endif
    size_t length = strlen(path) + 32;
    Recording* r = &m->wav;
    r->path = strdup(path);
    char* temp = malloc(length);
    if (r->path && temp) {
#ifdef _WIN32
        snprintf(temp, length, "%s.part-%lu", path, (unsigned long)_getpid());
        int fd = _open(temp, _O_WRONLY | _O_CREAT | _O_EXCL | _O_BINARY, _S_IREAD | _S_IWRITE);
#else
        snprintf(temp, length, "%s.XXXXXX", path);
        int fd = mkstemp(temp);
#endif
        if (fd >= 0) {
            r->temp = temp;
            r->file = fdopen(fd, "wb");
            if (!r->file)
                close(fd);
            else if (header(r, m->channels)) {
                audio_unlock(m);
                return 1;
            }
        }
    }
    if (!r->temp)
        free(temp);
    record_abort(r);
    audio_unlock(m);
    return 0;
}

int32_t tenon_audio_finish(int64_t id) {
    Mixer* m = audio_lock(id);
    if (!m || m->online || !m->wav.file) {
        audio_unlock(m);
        return 0;
    }
    Recording* r = &m->wav;
    bool ok = !r->failed && !fseek(r->file, 0, SEEK_SET) && header(r, m->channels);
    if (fclose(r->file))
        ok = false;
    r->file = NULL;
    if (ok) {
#ifdef _WIN32
        ok = MoveFileExA(r->temp, r->path, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
#else
        ok = rename(r->temp, r->path) == 0;
#endif
    }
    if (ok) {
        free(r->temp);
        r->temp = NULL;
    }
    record_abort(r);
    audio_unlock(m);
    return ok;
}
