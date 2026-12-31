#ifndef TENON_FRAME_REVIEW_H
#define TENON_FRAME_REVIEW_H
#ifndef __wasm__
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/** A reference samples the same simulation ticks as the original real and generated images. */
typedef struct {
    int count, offset[32];
    char source[65];
} ReviewClock;
extern ReviewClock review_clock;
bool review_demo(void);
bool review_grid_valid(void);
int review_steps(int frame);
int review_header(char* data, size_t capacity, int frames);
bool port_review_option(const char* key, const char* arg);
bool port_review_ready(void);
extern const char* port_review_path;
extern bool port_review_sample;
bool port_review_begin(int index, int ticks);
bool port_review_insert(unsigned slot, unsigned count, const uint32_t* rgba);
bool port_review_rendered(void);
bool port_review_close(int frames);

unsigned char* port_encode_frame(const uint32_t* pixels, bool rgba, int* size);
uint32_t port_png_crc(unsigned char* data, int size);
bool review_add(const char* name, unsigned char* data, int length);
bool review_finish(const char* path);
#endif
#endif
