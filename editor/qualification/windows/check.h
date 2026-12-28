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
