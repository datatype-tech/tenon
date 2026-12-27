#ifndef TENON_ENCODER_H
#define TENON_ENCODER_H
#include <stdbool.h>
#include <stddef.h>
#include <sys/types.h>

typedef struct {
    pid_t child;
    int input;
} Encoder;

bool encoder_start(Encoder* encoder, char* output, int width, int height, double fps, bool webm);
bool encoder_send(Encoder* encoder, const void* pixels, size_t bytes);
bool encoder_done(Encoder* encoder);
bool encoder_mux(char* output, char* movie, const char* wave, bool webm, long long samples);
#endif
