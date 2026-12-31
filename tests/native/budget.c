#include "budget.h"
#include <stdio.h>
#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s\n", __LINE__, #expr);                                          \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

int main(void) {
    for (int gpu = 0; gpu <= 1; gpu++) {
        RayBudget b = ray_budget(2560, gpu);
        const int initial = b.width;
        const double target = gpu ? 27 : 50;
        CHECK(initial == (gpu ? 1280 : 336));
        CHECK(b.floor == (gpu ? 640 : 320));
        frame_cost(&b, 1, true); /** warmup */
        for (int i = 0; i < 4; i++)
            frame_cost(&b, 1, true);
        frame_cost(&b, 1, false);
        CHECK(!b.count);
        frame_cost(&b, 0, true);
        frame_cost(&b, NAN, true);
        frame_cost(&b, INFINITY, true);
        CHECK(!b.count);
        for (int i = 0; i < 15; i++)
            frame_cost(&b, i % 4 == 0 ? 500 : target, true);
        CHECK(b.width == initial);
        for (int i = 0; i < 5 && b.width == initial; i++)
            frame_cost(&b, target * 4, true);
        CHECK(b.width < initial && b.width >= b.floor && b.delay == 8);
        int lower = b.width;
        for (int i = 0; i < 12; i++)
            frame_cost(&b, 1, true);
        CHECK(b.width == lower);
        frame_cost(&b, 1, true);
        CHECK(b.width > lower);
        for (int i = 0; i < 256; i++)
            frame_cost(&b, 1, true);
        CHECK(b.width == b.ceiling && b.width == (gpu ? 1920 : 640));
        for (int i = 0; i < 256; i++)
            frame_cost(&b, 250, true);
        CHECK(b.width == b.floor);
        b = ray_budget(160, gpu);
        CHECK(b.width == 160 && b.ceiling == 160 && b.floor == 160);
    }
    return 0;
}
