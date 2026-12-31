#ifndef TENON_PORT_VELOCITY_H
#define TENON_PORT_VELOCITY_H
#include "gpu.h"
#include "photo_scene.h"

/** Previous minus current position in world units. This snapshot is immutable
 * from the first traversal through the final CPU tile or GPU upload. */
void velocity_begin(int vertices, bool track);
void velocity_capture(const Point* old, const Point* now, int first, int end);
void velocity_span(const Point* prior, const Point* current, int start, int count);
void velocity_match(const Point* prior, int before, const Point* current, int count);
void velocity_drop(void);
bool velocity_ready(void);
bool velocity_vertex(int id, V3* v);
V3 velocity_hit(const PhotoMesh* mesh, PhotoHit hit);
void velocity_packet(PortPacket* packet, const uint32_t* remap);
uint32_t velocity_pack(V3 v);
V3 velocity_unpack(uint32_t code);
#endif
