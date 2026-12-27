#ifndef TENON_SNAPSHOT_H
#define TENON_SNAPSHOT_H
#include "../render/scene.h"
#include <stdio.h>

FILE* snapshot_file(const char* directory, const char* name);
bool snapshot_materials(FILE* output, const Frame* f, const char* directory);
bool snapshot_png(FILE* output, int w, int h, const uint32_t* pixels);
void snapshot_stage(FILE* output, const Scene* scene, unsigned int count);

#endif
