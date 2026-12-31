#include "photo.h"
#include "trace.h"
#include "workers.h"

#ifdef __wasm__
#define EXPORT(name) __attribute__((export_name(#name)))
#else
#define EXPORT(name)
#endif

/** Each job owns one contiguous run of pixels. The two phases meet at a
 * barrier before filtering touches neighboring pixels. */
enum { BATCH = 64 };
static int batch;
static Photo still;
static int written, batches;
#ifdef __wasm__
static int preview;
#endif
EXPORT(tenon_photo_end) void port_photo_end(void) {
    free(still.raw);
    free(still.pixels);
    free(still.mesh.ids);
    free(still.mesh.nodes);
    still = (Photo){0};
    written = batches = 0;
}

EXPORT(tenon_photo_begin)
uint32_t* port_photo_begin(int samples, float exposure, float focus, float aperture) {
    if (still.pixels || !screen.pixels || !(view.focal > 0) || samples < 1 ||
        samples > PHOTO_SAMPLE_LIMIT ||
        !(exposure >= -6 && exposure <= 6 && focus >= 0 && focus <= 1e8f && aperture >= -1 &&
          aperture <= 1e6f))
        return NULL;
    const int n = screen.width * screen.height;
#ifdef __wasm__
    if (n > 1920 * 1080)
        return NULL;
#endif
    still.mesh = port_photo_mesh();
    still.samples = samples;
    still.exposure = exp2f(exposure);
    still.focus = focus > 0 ? focus : view.focus;
    still.aperture = aperture < 0 ? view.aperture : aperture;
    if (photo_build(&still.mesh)) {
        still.raw = malloc(n * sizeof(PhotoPixel));
        still.pixels = calloc(n, sizeof(uint32_t));
    }
    if (!still.raw || !still.pixels) {
        port_photo_end();
        return NULL;
    }
    batch = samples <= 64 ? BATCH : samples <= 128 ? BATCH / 2 : BATCH / 4;
    batches = (n + batch - 1) / batch;
#ifdef __wasm__
    preview = 0;
#endif
    return still.pixels;
}

static void render(void* unused, int i) {
    (void)unused;
    int job = written + i;
    bool filter = job >= batches;
    int start = (job % batches) * batch;
    int stop = low(start + batch, screen.width * screen.height);
    for (int k = start; k < stop; k++) {
        int x = k % screen.width, y = k / screen.width;
        if (!filter)
            still.raw[k] = photo_sample(&still, x, y);
#ifdef __wasm__
        /** Display the unfiltered scan as samples become available. */
        still.pixels[k] = photo_finish(&still, x, y, filter);
#else
        if (filter)
            still.pixels[k] = photo_finish(&still, x, y, true);
#endif
    }
}

#ifdef __wasm__
/** A worker only writes its own whole pixel batches. The browser does not
 * advance written until every worker has returned from this phase. */
EXPORT(tenon_photo_plan) int photo_plan(int max_jobs) {
    int blocks = ((screen.width + 7) / 8) * ((screen.height + 7) / 8);
    if (!still.pixels || preview < blocks || max_jobs < 1)
        return 0;
    return low(max_jobs, (written < batches ? batches : 2 * batches) - written);
}
EXPORT(tenon_photo_rows) void photo_rows(int first, int stride, int n) {
    for (int i = first; i < n; i += stride)
        render(NULL, i);
}
EXPORT(tenon_photo_commit) int photo_commit(int n) {
    if (n < 1 || photo_plan(n) != n)
        return -1;
    written += n;
    return written < batches ? 950 * written / batches : 950 + 50 * (written - batches) / batches;
}

/** Cover the frame quickly so the photographer can pick a focus point
 * without waiting for every sample or for a GPU readback. */
static void draft(int first, int count) {
    Photo cheap = still;
    cheap.samples = 1;
    int w = (screen.width + 7) / 8;
    for (int j = first; j < first + count; j++) {
        int x = (j % w) * 8, y = (j / w) * 8;
        int u = low(x + 4, screen.width - 1), v = low(y + 4, screen.height - 1);
        cheap.raw[v * screen.width + u] = photo_sample(&cheap, u, v);
        uint32_t p = photo_finish(&cheap, u, v, false);
        for (int iy = y; iy < low(y + 8, screen.height); iy++)
            for (int ix = x; ix < low(x + 8, screen.width); ix++)
                cheap.pixels[iy * screen.width + ix] = p;
    }
}
#endif

/** The browser schedules a small amount of work per event loop turn and
 * can cancel a long exposure. No DOM event ever enters a running Bid frame. */
EXPORT(tenon_photo_work) int port_photo_work(int jobs) {
    if (!still.pixels || jobs < 1)
        return -1;
#ifdef __wasm__
    int blocks = ((screen.width + 7) / 8) * ((screen.height + 7) / 8);
    if (preview < blocks) {
        int n = low(BATCH, blocks - preview);
        draft(preview, n);
        preview += n;
        return 0;
    }
#endif
    int stop = written < batches ? batches : 2 * batches;
    int count = low(stop - written, jobs);
    if (count > 0) {
        port_parallel(count, render, NULL);
        written += count;
    }
    return written < batches ? 950 * written / batches : 950 + 50 * (written - batches) / batches;
}

/** The UI can place the focus plane by picking the frozen geometry. Return
 * camera-space Z, so a click away from the optical axis stays in focus. */
#ifdef __wasm__
EXPORT(tenon_photo_focus) float port_photo_focus(int x, int y) {
    if (!screen.pixels || view.ortho || x < 0 || x >= screen.width || y < 0 || y >= screen.height)
        return 0;
    V3 delta = add(scale(view.right, (x + .5f - screen.width * .5f) / view.focal),
                   scale(view.up, (screen.height * .5f - y - .5f) / view.focal));
    PhotoRay ray = {view.eye, add(view.forward, delta), port_near, 1e8f, .5f};
    PhotoHit hit;
    /** The GPU path already built the current scene BVH. Reuse it for
     * picking without allocating another CPU film or acceleration structure. */
    const PhotoMesh* mesh = still.pixels ? &still.mesh : &world;
    return photo_cast(mesh, ray, &hit) ? hit.t : 0;
}
#endif
