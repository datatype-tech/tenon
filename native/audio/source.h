#ifndef TENON_AUDIO_SOURCE_H
#define TENON_AUDIO_SOURCE_H
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

enum { PAGE_FRAMES = 4096, AUDIO_PAGE_KIB = PAGE_FRAMES * 2 * sizeof(float) / 1024 };

typedef struct {
    FILE* file;
    const unsigned char* memory;
    struct stb_vorbis* vorbis;
    int length, rate, frames, channels, cursor;
    int offset, format, bytes;
    int64_t seeks;
} AudioSource;

bool audio_source_open(AudioSource* src, const char* path);
void audio_source_close(AudioSource* src);
bool audio_read_bytes(AudioSource* src, int offset, void* dst, int bytes);
bool audio_read_frames(AudioSource* src, int start, int count, float* dst);
bool audio_wave_parse(AudioSource* src);
bool audio_wave_read(AudioSource* src, int start, int count, float* dst);
#endif
