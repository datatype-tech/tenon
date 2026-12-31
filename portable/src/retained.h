#ifndef TENON_PORT_RETAINED_H
#define TENON_PORT_RETAINED_H
#include <stdint.h>
#include <stdbool.h>

/** The ranges are offsets into the current geometry arrays, never borrowed
 * pointers. A miss is always safe, including when allocation fails. */
void port_begin_ranges(void);
void port_drop_ranges(void);
int port_reused_faces(void);
typedef struct {
    int vertex, face, vertices, faces;
} Kept;
bool port_next_kept(int* cursor, Kept* out);
int port_vertex_count(void);
bool port_advance(int points, int faces);
bool port_model_range(int material, uint32_t tag, int start, int end, uint64_t revision,
                      const float matrices[2][12]);
#endif
