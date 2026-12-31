#ifndef __wasm__
#include "review.h"
#include "../../native/render/dlss_resolution.h"
#include "desktop.h"
#include "inspect.h"
#include "neural.h"
#include "pace.h"
#include "photo.h"
#include "sampling.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

bool port_review_sample;

static struct {
    int frames, width, height, interval, index, recorded;
    unsigned inserts, slots, total, pictures, length;
    bool interpolation, active, hardware, failed;
    char items[8192];
} take;

bool port_review_ready(void) {
    if (!review_grid_valid())
        return false;
    if (!port_review_path)
        return true;
    if (!photo_samples && !neural.info && !port_realtime && limit > 0 && stride > 0) {
        take.frames = review_clock.count ? review_clock.count : 1 + (limit - 1) / stride;
        if (take.frames >= 2 && take.frames <= 120)
            return true;
    }
    fputs(
        "Tenon: --frames-zip needs --ticks and --stride for 2..120 draws without photo or realtime\n",
        stderr);
    return false;
}

/** Reserve the worst case for each sampled interval. The reset frame has no preceding slots. */
static bool plan(bool active) {
    take.width = screen.width;
    take.height = screen.height;
    take.hardware = screen.hardware;
    take.active = active;
    take.interpolation = active && neural.generation != 0;
    if (take.width < 1 || take.width > 1920 || take.height < 1 || take.height > 1080)
        return false;
    int budget = (8 * 1024 * 1024) / (take.width * take.height);
    if (review_clock.count) {
        take.interval = 1;
        return !active && (size_t)take.width * take.height * take.frames <= 16 * 1024 * 1024;
    }
    int room = budget < 16 ? budget : 16;
    if (take.interpolation) {
        int factor = neural.generation < 0 ? 6 : neural.generation;
        int capacity = 1 + (room * 2 - 1) / factor;
        if (capacity < room)
            room = capacity;
    }
    if (room < 2)
        return false;
    take.interval = take.interpolation && neural.target ? dlss_review_stride(take.frames, room)
                                                        : 1 + (take.frames - 2) / (room - 1);
    return true;
}

bool port_review_begin(int index, int ticks) {
    bool active = neural.active && !port_channel;
    if ((!index && !plan(active)) || index != take.recorded || index >= take.frames ||
        screen.width != take.width || screen.height != take.height ||
        screen.hardware != take.hardware || active != take.active ||
        (active && neural.generation != 0) != take.interpolation) {
        take.failed = true;
        fputs("Tenon: frame review needs a fixed backend and dimensions up to 1920x1080\n", stderr);
        return false;
    }
    take.index = review_clock.count ? review_clock.offset[index] : index;
    int expected = review_clock.count ? stride + take.index : (index + 1) * stride;
    if (review_demo() && ticks != expected) {
        take.failed = true;
        return false;
    }
    take.inserts = take.slots = 0;
    port_review_sample = index % take.interval == 0 || index + 1 == take.frames;
    return true;
}

/** A generated frame shares its following real frame's index and has no per-frame timing. */
static bool record(const uint32_t* pixels, unsigned slot) {
    char name[32], fields[128];
    if (slot) {
        snprintf(name, sizeof name, "frame_%06d.g%u.png", take.index, slot);
        snprintf(fields, sizeof fields,
                 "\"source\":\"generated\",\"slot\":%u,\"slots\":%u,"
                 "\"input\":null",
                 slot, take.slots);
    } else {
        TraceGrid grid = trace_grid();
        unsigned w = take.active ? neural.width : (unsigned)grid.width;
        unsigned h = take.active ? neural.height : (unsigned)grid.height;
        snprintf(name, sizeof name, "frame_%06d.png", take.index);
        snprintf(fields, sizeof fields, "\"source\":\"rendered\",\"input\":\"%ux%u\"", w, h);
    }
    size_t available = sizeof take.items - take.length;
    int length = snprintf(take.items + take.length, available,
                          "%s{\"file\":\"%s\",\"index\":%d,\"ms\":null,%s}",
                          take.pictures ? "," : "", name, take.index, fields);
    if (length <= 0 || (size_t)length >= available || take.pictures >= 32)
        return false;
    int size = 0;
    unsigned char* data = port_encode_frame(pixels, slot != 0, &size);
    if (!review_add(name, data, size))
        return false;
    take.length += length;
    ++take.pictures;
    return true;
}

bool port_review_insert(unsigned slot, unsigned count, const uint32_t* rgba) {
    if (!take.interpolation || !take.index || !slot || slot != take.inserts + 1 || slot > count ||
        count > 5 || (take.inserts && count != take.slots))
        return false;
    take.slots = count;
    if (!record(rgba, slot))
        return false;
    ++take.inserts;
    if (getenv("TENON_NGX_TRACE"))
        fprintf(stderr, "Tenon NGX: archived serial=%llu slot=%u\n",
                (unsigned long long)neural.evaluations, slot);
    return true;
}

bool port_review_rendered(void) {
    unsigned generated = take.interpolation ? neural.generated : 0;
    if (port_review_sample &&
        (take.inserts != generated || take.slots != generated || !record(screen.pixels, 0))) {
        take.failed = true;
        return false;
    }
    ++take.recorded;
    take.total += generated;
    return true;
}

static bool manifest(void) {
    unsigned char* data = malloc(9000);
    if (!data)
        return false;
    char extra[256] = {0};
    int frames = review_header(extra, sizeof extra, take.frames);
    int length = snprintf((char*)data, 9000,
                          "{\"version\":%d,%s\"width\":%d,\"height\":%d,\"backend\":\"%s\","
                          "\"orbit\":false,\"rendered\":%d,\"generated\":%u,\"stride\":%d,"
                          "\"images\":\"%s\",\"items\":[%s]}",
                          review_clock.count ? 2 : 1, extra, take.width, take.height,
                          take.active     ? "dlss"
                          : take.hardware ? "compute"
                                          : "cpu",
                          frames, take.total, take.interval,
                          take.interpolation ? "rendered-and-generated" : "rendered", take.items);
    return review_add("review.json", data, length < 9000 ? length : 0);
}

bool port_review_close(int frames) {
    bool complete = !take.failed && take.frames == frames && frames == take.recorded && manifest();
    bool ok = review_finish(complete ? port_review_path : NULL);
    if (!ok)
        fprintf(stderr, "Tenon: cannot finish frame archive %s\n", port_review_path);
    return ok;
}
#endif
