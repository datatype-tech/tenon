#ifndef TENON_INSPECTOR_H
#define TENON_INSPECTOR_H
#include "../render/scene.h"
#include <stdio.h>

unsigned char* inspector_png(const Frame* f, int* size);
bool inspector_start(FILE* out);
bool inspector_frame(FILE* out, const Frame* f);
bool inspector_json(FILE* out, const char* data);
#endif
