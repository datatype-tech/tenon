#ifndef TENON_AUDIO_API_H
#define TENON_AUDIO_API_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

/* SDL / Vorbis decode, Steam Audio 256-frame DSP, SDL or file PCM sink.
 * layout: 0 HRTF, 2 speakers, 6 or 8 surround. 48000 samples/s/channel.
 * apply returns -1 on failure, 1 when the filter has a tail, 0 otherwise. */
int64_t tenon_audio_open(int32_t layout, int32_t realtime);
void tenon_audio_close(int64_t id);
int64_t tenon_audio_load(int64_t id, const char* path);
int64_t tenon_audio_stream(int64_t id, const char* path, int32_t kib);
int64_t tenon_audio_stream_info(int64_t id, int64_t clip, int32_t metric);
int32_t tenon_audio_prefetch(int64_t id, int64_t clip, int32_t sample);
int32_t tenon_audio_unload(int64_t id, int64_t clip);
double tenon_audio_duration(int64_t id, int64_t clip);
double tenon_audio_pcm(int64_t id, int64_t clip, int32_t sample, int32_t side);
int32_t tenon_audio_reset(int64_t id, int32_t slot);
int32_t tenon_audio_input(int64_t id, int32_t sample, double value);
int32_t tenon_audio_apply(int64_t id, int32_t slot, int32_t tail, double x, double y, double z);
double tenon_audio_output(int64_t id, int32_t sample, int32_t channel);
int32_t tenon_audio_put(int64_t id, int32_t sample, double a, double b, double c, double d,
                        double e, double f, double g, double h);
int32_t tenon_audio_send(int64_t id, int32_t start, int32_t count);
int32_t tenon_audio_queued(int64_t id);
int32_t tenon_audio_record(int64_t id, const char* path);
int32_t tenon_audio_finish(int64_t id);

#ifdef __cplusplus
}
#endif
#endif
