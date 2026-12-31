#ifndef TENON_PORT_MOTION_H
#define TENON_PORT_MOTION_H
#include "gpu.h"
#include "photo_scene.h"

/** Changed ranges are in the original, unpaged geometry stream. Never treat
 * a remapped page slot as a face or vertex in that stream. */
enum { MAX_WRITES = 96 };
typedef struct {
    PageSpan spans[MAX_WRITES];
    uint32_t count;
} Writes;

void motion_record(Writes* list, uint32_t start, uint32_t end, uint32_t gap);
void motion_forget(void);
void motion_reset_tree(void);
bool motion_update(PhotoMesh* mesh, const Writes* ranges, Writes* changed, bool* rebuild);
void motion_tree(const PhotoMesh* mesh);
bool motion_same(const Point* points, int vertices, const Face* faces, int count);
bool motion_refit(PhotoMesh* mesh, uint32_t previous, bool* rebuild);
const Writes* motion_faces(void);
MeshDelta motion_packet(void);
#endif
