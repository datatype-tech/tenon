#ifndef TENON_MOVIE_H
#define TENON_MOVIE_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/** Owned by a frame handle. Supply absolute output paths. The staging directory
 * must not exist. Send the final, UI-composited display pass in top-down order. */
int32_t tenon_movie_open(int64_t id, const char* folder, const char* file, int32_t width,
                         int32_t height, double fps);
int32_t tenon_movie_push(int64_t id);
int32_t tenon_movie_close(int64_t id, int32_t publish, const char* audio);

#ifdef __cplusplus
}
#endif
#endif
