#include "sony.h"
#include <stdio.h>

#define CHECK(expr)                                                                                \
    do {                                                                                           \
        if (!(expr)) {                                                                             \
            fprintf(stderr, "%d: %s\n", __LINE__, #expr);                                          \
            return 1;                                                                              \
        }                                                                                          \
    } while (0)

int main(void) {
    CHECK(sony_family(0x54c, 0x09cc) == 4);
    CHECK(sony_family(0x54c, 0x0ce6) == 5);
    CHECK(sony_family(0x54c, 0x0df2) == 5);
    CHECK(!sony_family(0x45e, 0x0ce6));
    SonyPad out = {0};
    for (int i = 0; i < 6; i++) {
        int family = i < 2 ? 4 : 5;
        bool full = i == 2 || i == 3;
        uint8_t data[78] = {0};
        int header = i == 1 ? 3 : i == 3 ? 2 : 1;
        data[0] = i == 1 ? 0x11 : i == 3 ? 0x31 : 1;
        int size = i == 4 ? 10 : (i == 0 || i == 2 ? 64 : 78);
        uint8_t* p = data + header;
        p[0] = p[1] = p[2] = p[3] = 128;
        int face = full ? 7 : 4;
        p[face] = 8;
        CHECK(sony_decode(&out, family, data, size, true) && out.keys == 0);
        p[0] = 0;
        p[3] = 255;
        p[face] = 0x21;     // Cross and north-east on the D-pad
        p[face + 1] = 0x22; // Options, R1
        p[full ? 4 : 7] = 90;
        CHECK(sony_decode(&out, family, data, size, true));
        CHECK(out.move == -32768 && out.aim == -32768);
        CHECK(out.keys ==
              (JUMP | AIM_UP | RIGHT_KEY | UP_KEY | SLIDE_LEFT | ACCEPT | DASH | GUARD));
        p[face + 1] = 0x21; // L1 and Options
        CHECK(sony_decode(&out, family, data, size, true));
        CHECK((out.keys & (PICTURE_KEY | ACCEPT)) == PICTURE_KEY);
        p[face] = 0xc8;
        p[face + 1] = 0x10;
        p[full ? 5 : 8] = 255;
        CHECK(sony_decode(&out, family, data, size, false));
        CHECK(out.keys == (PAUSE_KEY | GUARD | BACK_KEY | FIRE | SLIDE_LEFT | SETTINGS));
        for (int n = 0; n < 10; n++)
            CHECK(!sony_decode(&out, family, data, n, false));
    }
    uint8_t wrong[78] = {0x31};
    CHECK(!sony_decode(&out, 4, wrong, sizeof(wrong), false));
    CHECK(!sony_decode(&out, 5, wrong, 11, false));
    return 0;
}
