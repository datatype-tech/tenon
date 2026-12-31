#include "render/dlss_resolution.h"
#include <math.h>
#include <stdio.h>

#define VERIFY(x)                                                                                  \
    do {                                                                                           \
        if (!(x)) {                                                                                \
            fprintf(stderr, "%s failed at %d\n", #x, __LINE__);                                    \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

int main(void) {
    VERIFY(dlss_review_stride(14, 4) == 6);
    VERIFY(dlss_review_stride(15, 4) == 6);
    VERIFY(dlss_review_stride(12, 4) == 4);
    for (int frames = 2; frames <= 120; ++frames)
        for (int room = 2; room <= 16; ++room) {
            int stride = dlss_review_stride(frames, room);
            int base = 1 + (frames - 2) / (room - 1);
            VERIFY(stride >= base && stride < frames);
            VERIFY(2 + (frames - 2) / stride <= room);
            VERIFY((frames - 2) / base == (frames - 2) / stride);
            VERIFY(stride == base || !(stride % DLSS_SHRINK_SAMPLES));
        }
    DlssResolution r = {0};
    DlssRange quality = {1280, 720, 960, 540, 1920, 1080};
    VERIFY(!dlss_interval(&r, quality, 1920, 1080, 29));
    VERIFY(!dlss_interval(&r, quality, 1920, 1080, 1001));
    VERIFY(!dlss_interval(&r, (DlssRange){1280,720,0,0,0,0}, 1920, 1080, 60));
    VERIFY(!dlss_interval(&r, (DlssRange){1280,720,960,720,1920,1080}, 1920, 1080, 60));
    VERIFY(!dlss_interval(&r, (DlssRange){1280,720,960,540,1152,1080}, 1920, 1080, 60));
    VERIFY(dlss_interval(&r, quality, 1920, 1080, 60));
    VERIFY(r.width == 1280 && r.height == 720 && r.min_w == 960 && r.min_h == 540);
    for (int i = 0; i < 5; ++i)
        VERIFY(!dlss_feedback(&r, .025));
    VERIFY(dlss_feedback(&r, .025));
    VERIFY(r.width == 1200 && r.height == 675);
    for (int i = 0; i < 180; ++i)
        dlss_feedback(&r, .035);
    VERIFY(r.width == r.min_w && r.height == r.min_h);
    VERIFY(!dlss_feedback(&r, NAN) && !dlss_feedback(&r, 3.0) && !dlss_feedback(&r, 0.0));
    for (int i = 0; i < 15; ++i)
        VERIFY(!dlss_feedback(&r, .009));
    VERIFY(dlss_feedback(&r, .009) && r.width == 1000);
    for (int i = 0; i < 64; ++i)
        VERIFY(!dlss_feedback(&r, .016));
    for (int i = 0; i < 256; ++i)
        dlss_feedback(&r, .008);
    VERIFY(r.width == 1280 && r.height == 720);
    unsigned tested = 0;
    for (unsigned w = 83; w <= 8192; w += 17) {
        unsigned h = (w * 9 + 8) / 16;
        DlssRange range = {(w * 2 + 1) / 3, (h * 2 + 1) / 3, w / 3, h / 2, w, h};
        VERIFY(dlss_interval(&r, range, w, h, 90));
        for (unsigned j = 0; j < 330; ++j) {
            dlss_feedback(&r, j < 120 ? .08 : .005);
            unsigned x = r.width, y = r.height;
            VERIFY(dlss_size(range, w, h, &x, &y));
            VERIFY(x <= range.w && y <= range.h && x >= r.min_w && y >= r.min_h);
            VERIFY(fabs((double)x * h / w - y) <= 1.0);
            ++tested;
        }
    }
    printf("%u bounded render rectangles\n", tested);
    return 0;
}
