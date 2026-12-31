#define _GNU_SOURCE
#include "../movie.h"
#include "../render/scene.h"
#include "encoder.h"
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

typedef struct Movie {
    Encoder encoder;
    char file[PATH_MAX], folder[PATH_MAX], silent[PATH_MAX], mix[PATH_MAX], combined[PATH_MAX];
    unsigned width, height, frames;
    bool webm, failed, progress;
    double fps;
} Movie;

static void discard(Movie* m) {
    unlink(m->silent);
    unlink(m->combined);
    unlink(m->mix);
    rmdir(m->folder);
    free(m);
}

int32_t tenon_movie_open(int64_t id, const char* folder, const char* file, int32_t width,
                         int32_t height, double fps) {
    Frame* f = rt_frame(id);
    if (!f || f->movie || !folder || *folder != '/' || !file || *file != '/' ||
        strlen(folder) > PATH_MAX - 32 || strlen(file) >= PATH_MAX || width < 1 || height < 1 ||
        width > 8192 || height > 8192 || width * height > 33177600 || !(fps >= 1 && fps <= 480))
        return 0;
    const char* suffix = strrchr(file, '.');
    if (!suffix || (strcmp(suffix, ".mp4") && strcmp(suffix, ".webm")))
        return 0;
    struct stat st;
    if (!lstat(file, &st) || errno != ENOENT) {
        fprintf(stderr, "Tenon: choose a new video output path: %s\n", file);
        return 0;
    }
    Movie* m = calloc(1, sizeof(*m));
    if (!m || mkdir(folder, 0700)) {
        free(m);
        return 0;
    }
    strcpy(m->file, file);
    strcpy(m->folder, folder);
    snprintf(m->silent, sizeof m->silent, "%s/color%s", folder, suffix);
    snprintf(m->combined, sizeof m->combined, "%s/result%s", folder, suffix);
    snprintf(m->mix, sizeof m->mix, "%s/mix.wav", folder);
    const char* progress = getenv("TENON_VIDEO_PROGRESS");
    m->progress = progress && !strcmp(progress, "1");
    m->width = width;
    m->fps = fps;
    m->height = height;
    m->webm = !strcmp(suffix, ".webm");
    if (!encoder_start(&m->encoder, m->silent, width, height, fps, m->webm)) {
        discard(m);
        return 0;
    }
    f->movie = m;
    return 1;
}

int32_t tenon_movie_push(int64_t id) {
    Frame* f = rt_frame(id);
    Movie* m = f ? f->movie : NULL;
    if (!m || m->failed)
        return 0;
    if (!f->completed || !f->display_ready || f->display_pass != 0 ||
        m->width != image_width(f, 0) || m->height != image_height(f, 0) ||
        f->display_count != m->width * m->height || !screen_host(f) ||
        !encoder_send(&m->encoder, f->display, f->display_count * 3)) {
        m->failed = true;
        return 0;
    }
    m->frames++;
    if (m->progress)
        fprintf(stderr, "Tenon video frame %u\n", m->frames);
    return 1;
}

int32_t tenon_movie_close(int64_t id, int32_t publish, const char* audio) {
    Frame* f = rt_frame(id);
    Movie* m = f ? f->movie : NULL;
    if (!m)
        return 0;
    f->movie = NULL;
    bool ok = encoder_done(&m->encoder) && publish && m->frames && !m->failed;
    char* product = m->silent;
    struct stat st;
    if (ok && audio && *audio) {
        /** Some games do not implement a mixer. A missing private mix means
         * silent video. Never silently omit a malformed or unreadable track. */
        if (*audio != '/')
            ok = false;
        else if (lstat(audio, &st))
            ok = errno == ENOENT && !strcmp(audio, m->mix);
        else {
            ok =
                S_ISREG(st.st_mode) && encoder_mux(m->combined, m->silent, audio, m->webm,
                                                   (long long)(48000.0 * m->frames / m->fps + 0.5));
            product = m->combined;
        }
    }
    if (ok)
        ok = !lstat(product, &st) && S_ISREG(st.st_mode) && st.st_size > 0 &&
             !renameat2(AT_FDCWD, product, AT_FDCWD, m->file, RENAME_NOREPLACE);
    if (ok)
        printf("Tenon video | %u frames | %s | %s\n", m->frames,
               product == m->combined ? "audio" : "silent", m->file);
    discard(m);
    return ok;
}
