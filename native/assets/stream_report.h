#ifndef TENON_STREAM_REPORT_H
#define TENON_STREAM_REPORT_H

#include "../pages.h"
#include "../regions.h"
#include "../texture.h"
#include "tile_probe.h"
#include <inttypes.h>
#include <stdio.h>

/** Keep the two desktop trace writers on one schema. Region and geometry
 * caches are shared, while the active scene selects one texture atlas. */
static inline void stream_report(FILE* out, int64_t atlas) {
    fprintf(out,
            ",\"pages\":%" PRId64 ",\"resident\":%" PRId64 ",\"pending\":%" PRId64
            ",\"pageBytes\":%" PRId64 ",\"pageBudget\":%" PRId64 ",\"pageReads\":%" PRId64
            ",\"pageEvictions\":%" PRId64,
            tenon_pages_total(0), tenon_pages_total(4), tenon_pages_total(8), tenon_pages_total(2),
            tenon_pages_total(3), tenon_pages_total(5), tenon_pages_total(7));
    if (tenon_regions_total(1)) {
        static const char* const keys[] = {
            "bytes",      "budget",      "readBytes",   "evicted",       "pending",
            "deferred",   "spent",       "files",       "entities",      "done",
            "total",      "prepared",    "hits",        "cancelled",     "failed",
            "prepareUs",  "reused",      "reusedBytes", "modelHits",     "modelSaved",
            "modelBytes", "modelBudget", "modelMisses", "modelDrops",    "reusedVertices",
            "sources",    "requested",   "resident",    "prefetchErrors"};
        fputs(",\"regions\":{", out);
        for (int i = 0; i < 29; ++i)
            fprintf(out, "%s\"%s\":%" PRId64, i ? "," : "", keys[i], tenon_regions_total(i));
        fputc('}', out);
    }
    if (atlas && tenon_texture_metric(atlas, 7) > 0) {
        static const char* const keys[] = {
            "bytes",       "budget",  "readBytes",   "promotions",   "drops",
            "pending",     "spent",   "count",       "failed",       "limited",
            "roots",       "staged",  "tableBytes",  "tiles",        "tilePending",
            "tileLimited", "sampled", "prioritized", "feedbackBytes"};
        fputs(",\"mips\":{", out);
        for (int i = 0; i < 19; ++i)
            fprintf(out, "%s\"%s\":%" PRId64, i ? "," : "", keys[i],
                    tenon_texture_metric(atlas, i));
        char coverage[TVT_PROBE_BYTES];
        if (tvt_probe(atlas, coverage))
            fprintf(out, ",\"coverage\":%s", coverage);
        fputc('}', out);
    }
}
#endif
