#define _GNU_SOURCE
#include "../report.h"
#include "../assets/stream_report.h"
#include "inspector.h"
#ifdef TENON_PRESENT
#include "../render/vulkan/present.h"
#endif
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

typedef struct Report {
    char final[PATH_MAX], temp[PATH_MAX];
    FILE* out;
    double origin;
#ifdef TENON_PRESENT
    uint64_t last_timing;
#endif
    bool written, error, html, events;
} Report;

int32_t tenon_report_open(int64_t id, int32_t kind, const char* path) {
    Frame* f = rt_frame(id);
    struct stat info;
    if (!f || (unsigned)kind >= 2 || f->reports[kind] || !path || !*path ||
        strlen(path) >= PATH_MAX - 16 || lstat(path, &info) == 0 || errno != ENOENT)
        return 0;
    Report* r = calloc(1, sizeof(*r));
    if (!r)
        return 0;
    strcpy(r->final, path);
    snprintf(r->temp, sizeof r->temp, "%s.XXXXXX", path);
    int fd = mkstemp(r->temp);
    if (fd < 0 || !(r->out = fdopen(fd, "w"))) {
        if (fd >= 0) {
            close(fd);
            unlink(r->temp);
        }
        free(r);
        return 0;
    }
    f->reports[kind] = r;
    const char* ext = strrchr(path, '.');
    r->html = kind == 1 && ext && strcmp(ext, ".html") == 0;
    if (r->html && !inspector_start(r->out))
        r->error = true;
    if (kind == 0)
        fprintf(r->out, "{\"displayTimeUnit\":\"ms\",\"traceEvents\":[\n");
    return 1;
}

static void frame_data(FILE* out, const Frame* f) {
    fprintf(out, ",\"filmWidth\":%u,\"filmHeight\":%u,\"rays\":%u", f->scene.width, f->scene.height,
            f->scene.width);
    stream_report(out, f->atlas_id);
    if (!f->gpu)
        return;
    const TvPressure* p = &f->pressure;
    fprintf(out,
            ",\"buffers\":{\"total\":%" PRIu64 ",\"texture\":%" PRId64
            ",\"textureWritten\":%" PRId64 ",\"textureCopied\":%" PRId64 "}",
            p->fixed + p->reclaimable, gpu_property(f->gpu, 9), gpu_property(f->gpu, 7),
            gpu_property(f->gpu, 8));
    fprintf(out,
            ",\"pool\":{\"written\":%" PRId64 ",\"binding\":%" PRIu64 ",\"fixed\":%" PRIu64
            ",\"heapBudget\":%" PRIu64 ",\"heapUsage\":%" PRIu64,
            gpu_property(f->gpu, 5), p->binding, p->fixed, p->budget, p->usage);
    if (p->cap && tenon_pages_total(0))
        fprintf(out, ",\"budget\":%u", p->cap);
    fputc('}', out);
}

/** Chrome Trace Event format. Write incrementally to avoid keeping strings and
 * JSON arrays from every previous frame in the main Bid thread's arena. */
int32_t tenon_report_event(int64_t id, int32_t stage, int32_t index, double start, double ms) {
    static const char* const names[] = {NULL,    "pose",       "submit",  "trace",   "gi",
                                        "water", "atmosphere", "weather", "resolve", NULL,
                                        NULL,    "lens",       "grade"};
    Frame* f = rt_frame(id);
    Report* r = f ? f->reports[0] : NULL;
    Report* snapshot = f ? f->reports[1] : NULL;
    if ((unsigned)stage >= sizeof names / sizeof *names || !names[stage] || index < 0 ||
        !isfinite(start) || !isfinite(ms) || ms < 0)
        return 0;
    if (snapshot && snapshot->html && !snapshot->written) {
        if (fprintf(snapshot->out, "%s[%d,\"%s\",%lld]", snapshot->events ? "," : "", index,
                    names[stage], llround(ms * 1000)) < 0)
            snapshot->error = true;
        snapshot->events = true;
    }
    if (!r)
        return snapshot && snapshot->html && !snapshot->error;
    if (!r->written)
        r->origin = start;
    const char* backend = !f->gpu ? "cpu" : (f->compute ? "compute" : "vulkan");
    int count = fprintf(r->out,
                        "%s{\"ph\":\"X\",\"cat\":\"tenon\",\"name\":\"%s\",\"pid\":1,\"tid\":1,"
                        "\"ts\":%lld,\"dur\":%lld,\"args\":{\"frame\":%d,\"backend\":\"%s\","
                        "\"triangles\":%u,\"materials\":%u,\"lights\":%u",
                        r->written ? ",\n" : "", names[stage], llround((start - r->origin) * 1e6),
                        llround(ms * 1000), index, backend, f->triangles, f->material_count,
                        f->scene.light_count);
    if (stage == 3) {
        frame_data(r->out, f);
#ifdef TENON_PRESENT
        present_timings(f->gpu, r->out, &r->last_timing, index);
#endif
    }
#ifdef TENON_PRESENT
    gpu_time_event(f->gpu, stage, index, r->out);
#endif
    r->written = true;
    if (count < 0 || fputs("}}", r->out) < 0 || ferror(r->out))
        r->error = true;
    return !r->error;
}

/** The engine encodes one bounded JSON object per matched simulation tick.
 * Instant events never add to the duration of a rendering stage. */
int32_t tenon_report_script(int64_t id, int32_t index, double time, const char* sample) {
    Frame* f = rt_frame(id);
    Report* r = f ? f->reports[0] : NULL;
    if (!r || index < 0 || !isfinite(time) || !sample || *sample != '{' || strlen(sample) > 4096)
        return 0;
    if (!r->written)
        r->origin = time;
    if (fprintf(r->out,
                "%s{\"ph\":\"i\",\"s\":\"t\",\"cat\":\"tenon.script\",\"name\":\"checkpoint\","
                "\"pid\":1,\"tid\":1,\"ts\":%lld,\"args\":{\"frame\":%d,\"script\":%s}}",
                r->written ? ",\n" : "", llround((time - r->origin) * 1e6), index, sample) < 0)
        r->error = true;
    r->written = true;
    return !r->error;
}

int32_t tenon_report_write(int64_t id, const char* text) {
    Frame* f = rt_frame(id);
    Report* r = f ? f->reports[1] : NULL;
    if (!r || !text)
        return 0;
    if (r->html) {
        if ((!r->written && !inspector_frame(r->out, f)) || !inspector_json(r->out, text))
            r->error = true;
    } else if (fputs(text, r->out) == EOF) {
        r->error = true;
    }
    r->written = true;
    return !r->error;
}

int32_t tenon_report_close(int64_t id, int32_t publish) {
    Frame* f = rt_frame(id);
    if (!f)
        return 0;
    bool result = true;
    for (int i = 0; i < 2; i++) {
        Report* r = f->reports[i];
        if (!r)
            continue;
        if (i == 0) {
            fputs("\n]", r->out);
#ifdef TENON_PRESENT
            present_timings(f->gpu, r->out, &r->last_timing, -1);
            gpu_time_event(f->gpu, 0, -1, r->out);
            if (publish)
                gpu_time_free(f->gpu);
#endif
            fputs("}\n", r->out);
        }
        if (r->html)
            fputs("</script></body></html>\n", r->out);
        bool ok = r->written && !r->error && !ferror(r->out);
        ok = fclose(r->out) == 0 && ok;
        if (publish && ok)
            ok = !renameat2(AT_FDCWD, r->temp, AT_FDCWD, r->final, RENAME_NOREPLACE);
        if (!ok || !publish)
            unlink(r->temp);
        if (publish && !ok) {
            fprintf(stderr, "Tenon: cannot publish diagnostic file %s\n", r->final);
            result = false;
        }
        f->reports[i] = NULL;
        free(r);
    }
    return result;
}
