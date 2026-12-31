#ifndef __wasm__
#include "review.h"
#include "desktop.h"
#include <stdio.h>
#include <string.h>

const char* port_review_path;
ReviewClock review_clock;

/** Parse a source digest and a strictly increasing list of integral offsets on the 60 Hz game clock. */
static bool parse(const char* text) {
    if (review_clock.count || strspn(text, "0123456789abcdef") != 64 || text[64] != ':')
        return false;
    ReviewClock plan = {0};
    memcpy(plan.source, text, 64);
    text += 65;
    int previous = -1;
    do {
        if (plan.count == 32 || *text < '0' || *text > '9')
            return false;
        int tick = 0;
        const char* start = text;
        while (*text >= '0' && *text <= '9') {
            tick = tick * 10 + *text++ - '0';
            if (tick > 119 || (text - start > 1 && *start == '0'))
                return false;
        }
        if (tick <= previous || (*text && *text != ','))
            return false;
        plan.offset[plan.count++] = tick;
        previous = tick;
    } while (*text++);
    if (plan.count < 2 || plan.offset[0])
        return false;
    review_clock = plan;
    return true;
}

bool port_review_option(const char* key, const char* arg) {
    if (!strcmp(key, "--frame-grid"))
        return parse(arg);
    size_t n = strlen(arg);
    if (port_review_path || n <= 4 || strcmp(arg + n - 4, ".zip"))
        return false;
    port_review_path = arg;
    return true;
}

/** Offsets are relative to the first image after one full step. Both end poses must be present. */
bool review_demo(void) {
    return config[DEMO] && stride >= 4 && stride <= 6 && limit == 16 * stride;
}

bool review_grid_valid(void) {
    int count = review_clock.count;
    return !count ||
           (port_review_path && review_demo() && review_clock.offset[count - 1] == limit - stride);
}

int review_steps(int frame) {
    if (!frame || frame >= review_clock.count)
        return stride;
    return review_clock.offset[frame] - review_clock.offset[frame - 1];
}

/** Preserve ordinary sequence metadata outside the library's fixed demo protocol. */
int review_header(char* data, size_t capacity, int frames) {
    if (!review_demo())
        return frames;
    if (review_clock.count) {
        snprintf(data, capacity,
                 "\"samplingHz\":60,\"demoStep\":%d,\"grid\":{\"channel\":\"game\","
                 "\"scale\":%d,\"source\":\"%s\",\"spp\":1},",
                 stride, stride, review_clock.source);
        return limit - stride + 1;
    }
    snprintf(data, capacity, "\"samplingHz\":%d,\"demoStep\":%d,", 60 / stride, stride);
    return frames;
}
#endif
