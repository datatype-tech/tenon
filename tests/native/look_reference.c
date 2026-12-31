/** Compare the independent RGB24 film path against the editor's RGBA8 module. */
#include "render/looks.h"
#include <stdio.h>
int main(void) {
    enum { W = 39, H = 31, BYTES = W * H * 3 };
    uint8_t src[BYTES], dst[BYTES];
    if (fread(src, 1, BYTES, stdin) != BYTES)
        return 1;
    for (int fxaa = 0; fxaa <= 1; fxaa++) {
        for (int style = 0; style < 8; style++) {
            for (int gain = 0; gain <= 100; gain += 25) {
                DisplayPass pass = {src, dst, W, H, 3, fxaa != 0, style, gain / 100.f};
                for (int y = 0; y < H; ++y)
                    display_row(&pass, y);
                if (fwrite(dst, 1, BYTES, stdout) != BYTES)
                    return 1;
            }
        }
    }
    return 0;
}
