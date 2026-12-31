#ifndef TENON_PIPELINE_FILE_H
#define TENON_PIPELINE_FILE_H

#include <stddef.h>
#include <stdio.h>
#include <stdbool.h>
#include <stdint.h>

#ifdef _WIN32
typedef wchar_t ProgramPathChar;
#else
typedef char ProgramPathChar;
#endif

/** One slot per device and pipeline family, independent of the working directory. */
typedef struct {
    ProgramPathChar path[4096];
    bool writable;
} PipelineFile;

bool pipeline_location(PipelineFile* target, const char* key);
FILE* pipeline_reader(const PipelineFile* target);
bool pipeline_publish(const PipelineFile* target, const void* header, size_t prefix,
                      const void* blob, size_t bytes);
#endif
