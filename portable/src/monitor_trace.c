#ifndef __wasm__
#include "monitor.h"
#include "draw.h"
#include <inttypes.h>
#include "inspect.h"
#include "trace.h"
#include "sampling.h"
#include "../../native/pages.h"
#include "../../native/regions.h"
#include <math.h>
#include <stdio.h>
#include <fcntl.h>
#include <errno.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <io.h>
#include <process.h>
#define getpid _getpid
#else
#include <unistd.h>
#endif

const char* port_trace_path;
static FILE* out;
static double origin;
static bool started;
static int frame;
static char temp[4140];

// Stream complete events to a sibling file, then publish without replacing
// any existing report. A failure cannot leave partial JSON at the final path.
static void discard(void) {
    if (out)
        fclose(out);
    out = NULL;
    if (*temp)
        remove(temp);
    temp[0] = 0;
}

static bool create(void) {
    const char* path = port_trace_path;
    if (strlen(path) >= 4096)
        return false;
    char copy[4096];
    strcpy(copy, path);
    if (!port_make_parents(copy) || access(path, 0) == 0 || errno != ENOENT)
        return false;
    snprintf(temp, sizeof temp, "%s.new-%lu", path, (unsigned long)getpid());
#ifdef _WIN32
    int fd = _open(temp, _O_CREAT | _O_EXCL | _O_WRONLY | _O_BINARY, 0600);
#else
    int fd = open(temp, O_CREAT | O_EXCL | O_WRONLY, 0644);
#endif
    if (fd < 0)
        return false;
    out = fdopen(fd, "wb");
    if (!out || atexit(discard)) {
        if (!out)
            close(fd);
        discard();
        return false;
    }
    fputs("{\"displayTimeUnit\":\"ms\",\"traceEvents\":[\n", out);
    return true;
}

bool port_times_open(void) {
    if (!port_trace_path || create())
        return true;
    fprintf(stderr, "Tenon: cannot create new trace %s\n", port_trace_path);
    return false;
}

static void metadata(void) {
    TraceGrid grid = trace_grid();
    fprintf(out,
            ",\"backend\":\"%s\",\"width\":%d,\"height\":%d,\"triangles\":%d,"
            "\"nodes\":%d,\"materials\":%d,\"lights\":%d,\"view\":\"%s\","
            "\"rays\":%d,\"rows\":%d,\"filmWidth\":%d,\"filmHeight\":%d,"
            "\"pass\":%d,\"passes\":%d,\"cached\":%s,\"tracking\":%s,"
            "\"aa\":\"%s\",\"fx\":%d,\"anisotropy\":%d,\"filter\":\"%s\","
            "\"pages\":%lld,\"resident\":%lld,\"pending\":%lld,\"pageBytes\":%lld",
            screen.hardware ? "compute" : "cpu", screen.width, screen.height, world.count,
            world.nodes_used, view.materials, view.lights, port_channels[port_channel],
            grid.columns, grid.rows, grid.width, grid.height, metrics.pass, metrics.passes,
            metrics.cached ? "true" : "false", metrics.tracking ? "true" : "false",
            port_aa[config[ANTIALIAS]], config[EFFECTS], config[ANISOTROPY],
            port_looks[config[FILTER]], (long long)tenon_pages_total(0),
            (long long)tenon_pages_total(4), (long long)tenon_pages_total(8),
            (long long)tenon_pages_total(2));
    if (tenon_regions_total(1))
        fprintf(out, ",\"regions\":{\"bytes\":%lld,\"budget\":%lld,\"readBytes\":%lld,"
                     "\"evicted\":%lld,\"pending\":%lld,\"deferred\":%lld,\"spent\":%lld,\"files\":%lld}",
                (long long)tenon_regions_total(0), (long long)tenon_regions_total(1),
                (long long)tenon_regions_total(2), (long long)tenon_regions_total(3),
                (long long)tenon_regions_total(4), (long long)tenon_regions_total(5),
                (long long)tenon_regions_total(6), (long long)tenon_regions_total(7));
    if (view.atlas && tenon_texture_metric(view.atlas, 7) > 0) {
        const char* keys[] = {"bytes", "budget", "readBytes", "promotions", "drops", "pending",
                              "spent", "count", "failed", "limited", "roots", "staged"};
        fputs(",\"mips\":{", out);
        for (int i = 0; i < 12; ++i)
            fprintf(out, "%s\"%s\":%" PRId64, i ? "," : "", keys[i],
                    tenon_texture_metric(view.atlas, i));
        fputc('}', out);
    }
    const BufferMetrics b = metrics.buffers;
    if (screen.hardware && b.total)
        fprintf(out,
                ",\"buffers\":{\"scene\":%" PRIu64 ",\"texture\":%" PRIu64 ",\"film\":%" PRIu64
                ",\"total\":%" PRIu64 ",\"used\":%" PRIu64 ",\"written\":%" PRIu64
                ",\"textureWritten\":%u,\"textureCopied\":%u}",
                b.scene, b.texture, b.film, b.total, b.used, b.written, b.texture_written,
                b.texture_copied);
    if (screen.hardware && b.active)
        fprintf(out,
                ",\"pool\":{\"active\":%u,\"resident\":%u,\"capacity\":%u,\"budget\":%u,"
                "\"hits\":%u,\"evictions\":%u,\"written\":%u,\"binding\":%" PRId64
                ",\"fixed\":%" PRId64 ",\"heapBudget\":%" PRId64 ",\"heapUsage\":%" PRId64 "}",
                b.active, b.resident, b.capacity, b.budget, b.hits, b.evictions, b.vertex_bytes,
                tenon_pages_memory(1, 0), tenon_pages_memory(1, 1),
                tenon_pages_memory(1, 3), tenon_pages_memory(1, 4));
    if (metrics.gpu_mask) {
        const char* const stages[] = {"trace", "fill", "resolve"};
        const char* separator = "";
        fputs(",\"gpuUs\":{", out);
        for (int i = 0; i < 3; ++i)
            if (metrics.gpu_mask & (1u << i)) {
                fprintf(out, "%s\"%s\":%lld", separator, stages[i], llround(1000 * metrics.gpu[i]));
                separator = ",";
            }
        fputc('}', out);
    }
}

void port_times_script(const char* message) {
    if (!out)
        return;
    if (!started)
        origin = metrics.stamp[0];
    fprintf(out, "%s{\"ph\":\"i\",\"s\":\"t\",\"cat\":\"tenon.script\",\"name\":\"checkpoint\","
                 "\"pid\":1,\"tid\":1,\"ts\":%lld,\"args\":{\"frame\":%d,\"script\":%s}}",
            started ? ",\n" : "", llround((port_seconds() - origin) * 1e6), frame, message);
    started = true;
}

void port_times_write(void) {
    if (!out)
        return;
    frame = metrics.frame + 1;
    static const char* const names[STAGES] = {"scene", "bvh", "trace", "hud"};
    if (!started)
        origin = metrics.stamp[0];
    for (int i = 0; i < STAGES; ++i) {
        long long start = llround((metrics.stamp[i] - origin) * 1e6);
        long long end = llround((metrics.stamp[i + 1] - origin) * 1e6);
        fprintf(out,
                "%s{\"ph\":\"X\",\"cat\":\"tenon\",\"name\":\"%s\",\"pid\":1,\"tid\":1,"
                "\"ts\":%lld,\"dur\":%lld,\"args\":{\"frame\":%d,\"stepBudget\":%d",
                started ? ",\n" : "", names[i], start, end - start, metrics.frame, metrics.budget);
        if (i == TRACE_END - 1)
            metadata();
        fputs("}}", out);
        started = true;
    }
}

bool port_times_close(bool commit) {
    if (!out)
        return true;
    bool ok = commit && started && fputs("\n]}\n", out) >= 0 && !ferror(out);
    if (fclose(out))
        ok = false;
    out = NULL;
#ifdef _WIN32
    if (ok)
        ok = MoveFileA(temp, port_trace_path) != 0;
    if (ok)
        temp[0] = 0;
#else
    if (ok)
        ok = link(temp, port_trace_path) == 0;
#endif
    discard();
    if (!ok)
        fprintf(stderr, "Tenon: cannot publish trace %s\n", port_trace_path);
    return ok;
}
#endif
