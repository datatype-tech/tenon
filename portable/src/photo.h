#ifndef TENON_PORT_PHOTO_H
#define TENON_PORT_PHOTO_H
#include <stdint.h>
#include <stdbool.h>

enum { PHOTO_SAMPLE_LIMIT = 256 };

/** The game must stay at the event pump for the lifetime of a capture.
 * Output is separate from both the 3D frame and the composited HUD. */
uint32_t* port_photo_begin(int samples, float exposure, float focus, float aperture);
int port_photo_work(int jobs);
void port_photo_end(void);
#ifndef __wasm__
enum { PHOTO_KEY = 1 << 27 };
typedef struct {
    int bounces, width, height;
    float ev, focus, aperture;
} PhotoSettings;
extern int photo_samples;
extern PhotoSettings photo_settings;
bool port_photo_option(const char* key, const char* arg);
bool port_photo_options(void);
uint32_t* vk_photo_begin(int samples, PhotoSettings lens);
int vk_photo_work(void);
void vk_photo_end(void);
int port_frame_png(const char* path);
int port_shoot(int samples, const char* path);
#endif
#endif
