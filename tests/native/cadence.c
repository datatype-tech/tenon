#include "render/vulkan/cadence.h"
#include <stdio.h>

#define VERIFY(test)                                                                               \
    do {                                                                                           \
        if (!(test)) {                                                                             \
            fprintf(stderr, "Rejected %s\n", #test);                                               \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

int main(void) {
    for (unsigned fixed = 0; fixed <= 6; fixed += 3) {
        FrameCadence plan = {0};
        for (unsigned i = 0; i < 9; ++i) {
            bool reset = !i || i == 3;
            bool pause = i == 5 || i == 6;
            unsigned factor = cadence_plan(&plan, fixed, 6, 144, 14500000, pause, &reset);
            VERIFY(pause ? factor == 1 : factor >= 2);
            if (!pause)
                VERIFY(reset == (i == 0 || i == 3 || i == 7));
        }
    }
    FrameCadence fast = {0};
    for (unsigned i = 0; i < 32; ++i) {
        bool reset = false;
        VERIFY(cadence_plan(&fast, 0, 6, 120, 4000000, false, &reset) == 1);
    }
    bool restart = false;
    VERIFY(cadence_plan(&fast, 4, 6, 120, 4000000, false, &restart) == 4 && restart);
    FrameCadence c = {0};
    VERIFY(cadence_select(&c, 4, 120, 0, true) == 2);
    VERIFY(cadence_select(&c, 4, 120, 19000000, false) == 3);
    for (unsigned i = 0; i < 64; ++i)
        VERIFY(cadence_select(&c, 4, 120, 19000000, false) == 3);
    for (unsigned i = 0; i < 64; ++i)
        cadence_select(&c, 4, 120, 58000000, false);
    VERIFY(c.factor == 4);
    for (unsigned i = 0; i < 64; ++i)
        cadence_select(&c, 6, 120, 58000000, false);
    VERIFY(c.factor == 6);
    VERIFY(cadence_select(&c, 3, 120, 58000000, false) == 3);
    for (unsigned i = 0; i < 80; ++i)
        cadence_select(&c, 6, 120, 5000000, false);
    VERIFY(c.factor == 1);
    VERIFY(cadence_select(&c, 6, 120, 55000000, false) == 1);
    VERIFY(cadence_select(&c, 6, 120, 950000000, false) == 2);
    VERIFY(cadence_select(&c, 6, 100, 20000000, false) == 2);
    for (unsigned i = 0; i < 200; i++)
        VERIFY(cadence_select(&c, 6, 100, i % 2 ? 20300000 : 19700000, false) == 2);
    VERIFY(cadence_slot(3, 100, 24000000) == 3000000);
    VERIFY(cadence_slot(2, 100, 26000000) == 0);
    VERIFY(cadence_slot(2, 100, 1) == 10000000);
    VERIFY(cadence_slot(6, 0, 60000000) == 10000000);
    VERIFY(cadence_slot(1, 100, 13000000) == 0);
    VERIFY(cadence_slot(2, 60, 500000000) == 0);
    return 0;
}
