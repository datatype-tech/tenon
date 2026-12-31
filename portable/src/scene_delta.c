#include "scene_delta.h"
#include "retained.h"
#include "neural.h"
#include "velocity.h"

static Point* vertices;
static Face* faces;
static int length, count;
static Writes points, indices, nodes, affected;
static MeshDelta plan;
static bool matching;

void motion_forget(void) {
    motion_reset_tree();
    velocity_drop();
    free(vertices);
    free(faces);
    vertices = NULL;
    faces = NULL;
    length = count = 0;
    plan = (MeshDelta){0};
    matching = false;
}

const Writes* motion_faces(void) {
    return &affected;
}

MeshDelta motion_packet(void) {
    return plan;
}

/** Inputs arrive in ascending order. Merge almost adjacent writes, bounding
 * API call count even for random edits to a large skinned model. */
void motion_record(Writes* list, uint32_t start, uint32_t end, uint32_t gap) {
    if (end <= start)
        return;
    if (list->count) {
        PageSpan* last = list->spans + list->count - 1;
        if (start <= last->start + last->bytes + gap || list->count == MAX_WRITES) {
            last->bytes = end - last->start;
            return;
        }
    }
    list->spans[list->count++] = (PageSpan){start, end - start};
}

/** A drawable may have changed even when most of its vertices did not.
 * Advance the shadow by exact comparisons, never by a probabilistic hash. */
static bool compare(Writes* list, const void* now, void* old, uint32_t first, uint32_t end) {
    bool changed = false;
    for (uint32_t i = first; i < end;) {
        uint32_t n = end - i < 6144 ? end - i : 6144;
        const uint8_t* src = (const uint8_t*)now + i;
        uint8_t* dst = (uint8_t*)old + i;
        if (memcmp(src, dst, n)) {
            changed = true;
            if (list == &points)
                velocity_capture(old, now, i / sizeof(Point), (i + n) / sizeof(Point));
            memcpy(dst, src, n);
            motion_record(list, i, i + n, 256);
        }
        i += n;
    }
    return changed;
}

bool motion_same(const Point* p, int used, const Face* f, int total) {
    plan = (MeshDelta){0};
    points.count = indices.count = affected.count = nodes.count = 0;
    matching = count == total && length == used && vertices && faces;
    if (!matching) {
#ifdef TENON_COMPUTE
        if (neural.active && vertices && p && used && length)
            velocity_match(vertices, length, p, used);
#endif
        bool empty = !count && !total;
        free(vertices);
        free(faces);
        length = used;
        count = total;
        size_t v = used * sizeof(Point), t = total * sizeof(Face);
        vertices = v ? malloc(v) : NULL;
        faces = t ? malloc(t) : NULL;
        if (vertices && faces) {
            memcpy(vertices, p, v);
            memcpy(faces, f, t);
        }
        return empty;
    }

    /** A retained draw references only its own immutable vertex span.
     * Compare just the gaps. An untracked gap may contain several meshes. */
    int cursor = 0, vertex = 0, face = 0;
    for (;;) {
        Kept span;
        bool keep = port_next_kept(&cursor, &span);
        int next = keep ? span.vertex : used;
        int stop = keep ? span.face : total;
        bool moved = compare(&points, p, vertices, vertex * sizeof(Point), next * sizeof(Point));
        bool edited = compare(&indices, f, faces, face * sizeof(Face), stop * sizeof(Face));
        if (moved || edited)
            motion_record(&affected, face, stop, 0);
        if (!keep)
            break;
        vertex = next + span.vertices;
        face = stop + span.faces;
    }
    if (indices.count)
        velocity_begin(0, false);
    return !points.count && !indices.count;
}

bool motion_refit(PhotoMesh* mesh, uint32_t previous, bool* rebuild) {
    if (!motion_update(mesh, matching ? &affected : NULL, &nodes, rebuild))
        return false;
    if (!*rebuild && matching) {
        plan.previous = previous;
        plan.buffer[0] = (MeshWrites){points.spans, points.count};
        plan.buffer[1] = (MeshWrites){indices.spans, indices.count};
        plan.buffer[2] = (MeshWrites){nodes.spans, nodes.count};
    }
    return true;
}
