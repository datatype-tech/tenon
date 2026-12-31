#ifndef TENON_PORTABLE_GPU_H
#define TENON_PORTABLE_GPU_H
#include "../../native/assets/textransfer.h"
#include "../../native/assets/page_feedback.h"
#include <stdint.h>
#include <stdbool.h>

enum { PARAMS = 188, TABLE_WIDTH = 21, VERTEX_SIZE = 48, GPU_BUFFERS = 8 };
typedef struct {
    uint32_t start, bytes;
} PageSpan;
typedef struct {
    const PageSpan* writes;
    uint32_t count, active, resident, capacity, budget, hits, evictions;
} PagePlan;
/** A refit preserves primitive order. With the exact previous revision
 * resident, upload only the listed vertex, face and node byte ranges. */
typedef struct {
    const PageSpan* writes;
    uint32_t count;
} MeshWrites;
typedef struct {
    MeshWrites buffer[3];
    uint32_t previous;
} MeshDelta;
/** The first six views supply scene data. Binding four has a writable bitmap prefix.
 * The device owns the final two buffers
 * (linear history and a row-aligned, display-referred RGBA/BGRA image). */
typedef struct {
    const void* input[6];
    uint32_t bytes[GPU_BUFFERS];
    uint32_t width, height, pitch, geometry, atlas;
    PagePlan pool;
    TexDelta updates;
    MeshDelta motion;
    uint32_t feedback_id, feedback_bytes;
    PageFeedback* feedback;
    float data[PARAMS][4];
    float table[512][TABLE_WIDTH][4];
} PortPacket;
#ifdef __wasm__
extern const char port_kernel[];
#else
extern const uint32_t port_kernel[];
extern const uint32_t port_kernel_bytes;
extern const uint32_t port_neural_kernel[];
extern const uint32_t port_neural_bytes;
bool live_prepare(PortPacket* packet);
bool port_compute_start(bool require);
void port_compute_stop(void);
#endif
void port_gpu_materials(PortPacket* packet, bool shadows);
bool port_schedule_pages(PortPacket* packet, uint64_t binding);
int port_accelerate(const void* points, int vertices, const void* faces, int count);
int port_gpu_frame(const PortPacket* packet);
#endif
