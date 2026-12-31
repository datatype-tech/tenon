#ifndef TENON_TVT_PROBE_H
#define TENON_TVT_PROBE_H

#include <stdbool.h>
#include <stdint.h>

enum { TVT_PROBE_BYTES = 8192 };

/** JSON for one frame, including complete tiled images that fit the cap. */
bool tvt_probe(int64_t atlas, char out[TVT_PROBE_BYTES]);

#endif
