#include "visibility.h"
#include "workers.h"
#include "optics.h"

// One list per horizontal band. All lists retain the same coarse depth order
// and tie breaks as the serial path. No two workers touch the same pixel.
enum { LINES = 24, BANDS = (2160 + LINES - 1) / LINES, MAX_ENTRIES = 8 * MAX_TRIANGLES };
typedef struct {
    int* data;
    int count, capacity;
} List;
static List bands[BANDS];
static int allocated;

void port_bands_close(void) {
    port_workers_close();
    for (int i = 0; i < BANDS; i++)
        free(bands[i].data);
    memset(bands, 0, sizeof(bands));
    allocated = 0;
}

static int band_at(Varying v) {
    float d = view.ortho ? 1 : 1 / v.z;
    return (int)clampf((v.y * d + 0.5f * (screen.height - 1)) / LINES, 0,
                       (screen.height - 1) / LINES);
}
static bool insert(const Varying* vertices, Face f, int index) {
    Varying a = vertices[f.a], b = vertices[f.b], c = vertices[f.c];
    int lo = 0, hi = (screen.height - 1) / LINES;
    if (a.z >= port_near && b.z >= port_near && c.z >= port_near) {
        int x = band_at(a), y = band_at(b), z = band_at(c);
        lo = low(x, low(y, z));
        hi = high(x, high(y, z));
    } else if (a.z < port_near && b.z < port_near && c.z < port_near)
        return true;
    for (int i = lo; i <= hi; i++) {
        List* list = bands + i;
        if (list->count == list->capacity) {
            int n = high(256, list->capacity * 2);
            if (allocated + n - list->capacity > MAX_ENTRIES)
                return false;
            int* data = realloc(list->data, n * sizeof(int));
            if (!data)
                return false;
            allocated += n - list->capacity;
            list->capacity = n;
            list->data = data;
        }
        list->data[list->count++] = index;
    }
    return true;
}

static void draw(const Pass* pass, int index, int top, int bottom) {
    const Varying* v = pass->vertices;
    Face f = pass->faces[index];
    Point const* p = pass->points + f.a;
    port_triangle(v[f.a], v[f.b], v[f.c], p->material, p->water, top, bottom);
}
static void band(void* data, int k) {
    Pass* pass = data;
    int i = (screen.height - 1) / LINES - k;
    List* list = bands + i;
    int top = LINES * i, bottom = low(screen.height, top + LINES);
    for (int j = 0; j < list->count; j++)
        draw(pass, list->data[j], top, bottom);
}
void port_pass(Pass* pass, int* head, int bins, int* next, bool parallel) {
    int n = (screen.height + LINES - 1) / LINES;
    if (parallel) {
        for (int i = 0; i < n; i++)
            bands[i].count = 0;
        for (int k = 0; k < bins && parallel; k++)
            for (int i = head[k]; i >= 0; i = next[i]) {
                if (!insert(pass->vertices, pass->faces[i], i)) {
                    parallel = false;
                    break;
                }
            }
    }
    if (parallel)
        port_parallel(n, band, pass);
    else
        for (int k = 0; k < bins; k++)
            for (int i = head[k]; i >= 0; i = next[i])
                draw(pass, i, 0, screen.height);
}
