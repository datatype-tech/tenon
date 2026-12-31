#define _GNU_SOURCE
#include "encoder.h"
#include <errno.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

extern char** environ;

static char* binary(void) {
    char* value = getenv("TENON_FFMPEG");
    return value && *value ? value : "ffmpeg";
}

static bool wait_for(pid_t child) {
    int status;
    pid_t result;
    do {
        result = waitpid(child, &status, 0);
    } while (result < 0 && errno == EINTR);
    return result == child && WIFEXITED(status) && WEXITSTATUS(status) == 0;
}

static bool launch(pid_t* child, char* argv[], posix_spawn_file_actions_t* actions) {
    int rc = posix_spawnp(child, argv[0], actions, NULL, argv, environ);
    if (rc)
        fprintf(stderr, "Tenon: cannot start FFmpeg (%s). Install ffmpeg or set TENON_FFMPEG.\n",
                strerror(rc));
    return rc == 0;
}

bool encoder_start(Encoder* enc, char* output, int width, int height, double fps, bool webm) {
    /** Pipe only display-ready frames. No intermediate sequence, shell or
     * process-wide SIGPIPE handler. A slow encoder applies backpressure. */
    int fd[2];
    if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, fd))
        return false;
    char size[32], rate[48];
    snprintf(size, sizeof size, "%dx%d", width, height);
    snprintf(rate, sizeof rate, "%.9f", fps);
    char* args[] = {binary(),
                    "-nostdin",
                    "-hide_banner",
                    "-v",
                    "error",
                    "-n",
                    "-f",
                    "rawvideo",
                    "-pixel_format",
                    "rgb24",
                    "-video_size",
                    size,
                    "-framerate",
                    rate,
                    "-i",
                    "pipe:0",
                    "-an",
                    "-vf",
                    "pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=out_color_matrix=bt709,format=yuv420p",
                    "-color_primaries",
                    "bt709",
                    "-colorspace",
                    "bt709",
                    "-color_trc",
                    "bt709",
                    "-threads",
                    "4",
                    "-c:v",
                    webm ? "libvpx-vp9" : "libx264",
                    "-crf",
                    webm ? "22" : "17",
                    webm ? "-deadline" : "-preset",
                    webm ? "good" : "fast",
                    webm ? "-cpu-used" : "-movflags",
                    webm ? "4" : "+faststart",
                    output,
                    NULL};
    posix_spawn_file_actions_t actions;
    bool ok = posix_spawn_file_actions_init(&actions) == 0;
    if (ok) {
        ok = !posix_spawn_file_actions_addclose(&actions, fd[0]) &&
             !posix_spawn_file_actions_adddup2(&actions, fd[1], STDIN_FILENO) &&
             launch(&enc->child, args, &actions);
        posix_spawn_file_actions_destroy(&actions);
    }
    close(fd[1]);
    if (!ok) {
        close(fd[0]);
        return false;
    }
    enc->input = fd[0];
    return true;
}

bool encoder_send(Encoder* enc, const void* pixels, size_t bytes) {
    const uint8_t* src = pixels;
    while (bytes) {
        ssize_t n = send(enc->input, src, bytes, MSG_NOSIGNAL);
        if (n < 0 && errno == EINTR)
            continue;
        if (n <= 0)
            return false;
        bytes -= (size_t)n;
        src += n;
    }
    return true;
}

bool encoder_done(Encoder* enc) {
    close(enc->input);
    return wait_for(enc->child);
}

bool encoder_mux(char* output, char* movie, const char* wave, bool webm, long long samples) {
    /** The mixed track is finalized by game.end. Pad a fractional final tick
     * with silence. Limit the filter itself even on a stream-copy muxer. */
    char filter[96];
    snprintf(filter, sizeof filter, "apad=whole_len=%lld,atrim=end_sample=%lld", samples, samples);
    char* args[] = {binary(),
                    "-nostdin",
                    "-hide_banner",
                    "-v",
                    "error",
                    "-n",
                    "-i",
                    movie,
                    "-i",
                    (char*)wave,
                    "-map",
                    "0:v:0",
                    "-map",
                    "1:a:0",
                    "-c:v",
                    "copy",
                    "-c:a",
                    webm ? "libopus" : "aac",
                    "-b:a",
                    "192k",
                    "-af",
                    filter,
                    webm ? "-ar" : "-movflags",
                    webm ? "48000" : "+faststart",
                    output,
                    NULL};
    pid_t child;
    return launch(&child, args, NULL) && wait_for(child);
}
