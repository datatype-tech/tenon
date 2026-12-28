#ifndef TENON_CHECK_H
#define TENON_CHECK_H
#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#include <windows.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

#ifdef TENON_FULL_HD
#define CHECK_WIDTH 1920
#define CHECK_HEIGHT 1080
#define CHECK_PROFILE "full-hd"
#define CHECK_RESOLUTION "1920x1080"
#define CHECK_TRACING L" --width 1920 --height 1080 --fx 2 --rays native --aa taa --lod 2"
#define CHECK_RAYS "\"rays\":1920,\"rows\":1080,\"filmWidth\":1920,\"filmHeight\":1080,"
#define CHECK_EFFECTS "\"aa\":\"taa\",\"fx\":2,\"anisotropy\":4,\"filter\":\"off\""
#else
#define CHECK_WIDTH 320
#define CHECK_HEIGHT 180
#define CHECK_PROFILE "quick"
#define CHECK_RESOLUTION "320x180"
#define CHECK_TRACING L" --width 320 --height 180 --fx 1 --rays 160 --aa off"
#define CHECK_RAYS "\"rays\":160,\"rows\":90,\"filmWidth\":320,\"filmHeight\":180,"
#define CHECK_EFFECTS "\"aa\":\"off\",\"fx\":1,\"anisotropy\":4,\"filter\":\"off\""
#endif

typedef struct {
    char image[65], tape[65], gpu[65], adapter[320];
    int frames, audio, type;
    bool cpu, computed, blocked, wine;
    const char* detail;
} Evidence;
bool digest(const wchar_t* path, char hex[65]);
bool screenshot(const wchar_t* name, char hex[65]);
bool sound(int* frames);
char* text(const wchar_t* path, int limit);
int count_frames(const wchar_t* path, bool gpu);
void inspect(Evidence* e);
bool write_results(const Evidence* e, const char* client, const SYSTEMTIME* now);
#endif
