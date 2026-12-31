#ifndef TENON_GENERATION_H
#define TENON_GENERATION_H
#include "../scene.h"
#ifdef __cplusplus
extern "C" {
#endif

bool generation_create(Gpu* g, unsigned multiplier, unsigned target, unsigned width,
                       unsigned height);
void generation_destroy(Gpu* g);
bool generation_needs_alpha(const Gpu* g);
/** Snapshot the tone-mapped color before the HUD or debug overlay modifies it. */
void generation_invalidate(const Frame* frame);
void generation_background(const Frame* frame);
/** Return the current HUD's coverage plane while drawing into a resolved frame. */
uint8_t* generation_coverage(const Frame* frame);
/** Arm capture for one serial. Reset and bypass frames never produce interpolated images. */
bool generation_request(const Frame* frame, const char* path);
bool generation_png(const char* path, const uint8_t* rgb, int width, int height);
/** Send intermediate images to the window. A direct blit also presents the real frame.
 * @param shown Set to true when this call has already displayed the final application image.
 */
bool generation_present(const Frame* frame, uint8_t* pixels, bool (*refresh)(bool), bool* shown);

#ifdef __cplusplus
}
#endif
#endif
