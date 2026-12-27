#ifndef TENON_PORTABLE_GPU_H
#define TENON_PORTABLE_GPU_H
#include <stdint.h>

enum { PARAMS = 176, TABLE_WIDTH = 18, VERTEX_SIZE = 48, SHADOW_SIZE = 1024 };
typedef struct {
  const void *points;
  const void *faces;
  int vertices, indices;
  int materials;
  const uint32_t *texels;
  int texel_count;
  int atlas;
  float data[PARAMS][4];
  float table[512][TABLE_WIDTH][4];
  int32_t runs[32]; // signed index counts, positive for textured faces
} PortPacket;

enum {
  SCREEN_VERTEX,
  SKY_FRAGMENT,
  DEPTH_VERTEX,
  DEPTH_FRAGMENT,
  WORLD_VERTEX,
  WORLD_FRAGMENT,
  OVERLAY_FRAGMENT,
  COMPOSE_FRAGMENT,
  FINISH_FRAGMENT,
  PUFF_VERTEX,
  PUFF_FRAGMENT,
  PROGRAM_SOURCES
};
extern const char *const port_shaders[PROGRAM_SOURCES];
int port_accelerate(const void *points, int vertices, const void *faces,
                    int count);
int port_gpu_frame(const PortPacket *packet);
#endif
