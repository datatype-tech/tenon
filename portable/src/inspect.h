#ifndef TENON_PORT_INSPECT_H
#define TENON_PORT_INSPECT_H
#include "photo_scene.h"

enum {
    VIEW_BEAUTY,
    VIEW_ALBEDO,
    VIEW_NORMAL,
    VIEW_DEPTH,
    VIEW_ROUGHNESS,
    VIEW_METALLIC,
    VIEW_AO,
    VIEW_TRIANGLES,
    VIEW_COUNT
};
extern int port_channel;
int port_set_channel(int mode);
void port_probe_lens(void);
const float* port_probe(int x, int y);
V3 port_attribute(PhotoSurface h, int face, float z);
PhotoRay port_camera_ray(float x, float y, float* forward);
#ifndef __wasm__
extern const char* const port_channels[VIEW_COUNT];
bool port_view_option(const char* key, const char* value);
bool port_probe_valid(int width, int height);
void port_sample_probe(void);
void port_report_probe(void);
#endif
#endif
