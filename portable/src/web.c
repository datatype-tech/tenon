#include "gpu.h"
#include "player.h"
#include "sound.h"
#include <stddef.h>
#include <stdio.h>
#define HOST(name) __attribute__((import_module("tenon"), import_name(#name)))
HOST(open)
extern int browser_open(const char *title, int32_t *options, int count);
HOST(pad)
extern int browser_pad(int kind, int mask, const char *mark, const char *label);
HOST(graphics)
extern int browser_graphics(const char *const *sources, int quality);
HOST(geometry) extern int browser_geometry(const PortPacket *packet);
HOST(next) extern int browser_next(int32_t *state);
HOST(present) extern void browser_present(uint32_t *image);
HOST(pcm) extern int browser_pcm(const float *ptr, int frames);
HOST(queued) extern int browser_queued(void);
HOST(drain) extern void browser_drain(void);

static int32_t options[OPTIONS] = {800, 450, 0, 0, 0, 0, -1, -1, 2, 0, 0};
static int32_t state[6] = {0, 0, -1, -1};
static uint32_t suspended[2 + 65536];

// Reserve space once. Resetting the Asyncify stack between suspending and
// resuming the Bid main loop would lose the address of its continuation.
__attribute__((export_name("tenon_stack"))) uint32_t port_stack(void) {
  suspended[0] = (uint32_t)(suspended + 2);
  suspended[1] = (uint32_t)(suspended + 2 + 65536);
  return (uint32_t)suspended;
}
int32_t tenon_port_open(const char *title) {
  options[EFFECTS] = port_effects_default();
  if (!browser_open(title, options, OPTIONS))
    return 0;
  if (!port_surface(options[WIDTH], options[HEIGHT]))
    return 0;
  int gpu = browser_graphics(port_shaders, options[EFFECTS]);
  screen.hardware = gpu > 0;
  return gpu >= 0;
}
int32_t tenon_port_pad(int32_t kind, int32_t mask, const char *mark, const char *label) {
  return browser_pad(kind, mask, mark, label);
}
int32_t tenon_port_option(int32_t k) {
  return (unsigned)k < OPTIONS ? options[k] : 0;
}
int32_t tenon_port_input(int32_t k) { return (unsigned)k < 6 ? state[k] : 0; }
int32_t tenon_port_pump(void) { return browser_next(state); }
// Negative held keys mark a yield without consuming a playback tick.
int32_t tenon_port_progress(int32_t done, int32_t total) {
  static int32_t progress[3] = {-1};
  progress[1] = done;
  progress[2] = total;
  return browser_next(progress);
}
int port_gpu_frame(const PortPacket *packet) {
  _Static_assert(offsetof(PortPacket, data) == 32 &&
                     offsetof(PortPacket, table) == 32 + 16 * PARAMS &&
                     offsetof(PortPacket, runs) == 32 + 16 * 176 + 512 * 72 * 4,
                 "WebGL packet");
  return browser_geometry(packet);
}
int32_t tenon_port_show(void) {
  int n = screen.width * screen.height;
  for (int i = 0; i < n; ++i) {
    uint32_t p = screen.pixels[i];
    unsigned alpha = p >> 24;
    if (alpha == 0)
      continue;
    if (alpha == 255)
      screen.pixels[i] =
          (p & 0xff00ff00) | ((p & 255) << 16) | ((p >> 16) & 255);
    else {
      // Canvas2D takes straight-alpha RGBA. UI stamps accumulate
      // premultiplied colors over the transparent GPU overlay.
      int r = low(255, ((p >> 16) & 255) * 255 / alpha);
      int g = low(255, ((p >> 8) & 255) * 255 / alpha);
      int b = low(255, (p & 255) * 255 / alpha);
      screen.pixels[i] = (alpha << 24) | (b << 16) | (g << 8) | r;
    }
  }
  browser_present(screen.pixels);
  return 1;
}
int32_t tenon_port_close(void) {
  port_release();
  fflush(NULL);
  return 1;
}
bool port_sound_start(void) { return true; }
int port_sound_queued(void) { return browser_queued(); }
bool port_sound_push(const float *stereo, int frames) {
  return browser_pcm(stereo, frames);
}
void port_sound_end(void) { browser_drain(); }

// Bid 0.5 emits LLVMSizeOf (i64) for boxed values, including wasm32.
// Keep the C runtime's size_t interface private and narrow only after
// verifying the requested allocation is representable in linear memory.
#undef bid_alloc
extern void *port_arena_alloc(size_t bytes);
extern _Noreturn void bid_exhausted(void);
void *bid_alloc(uint64_t size) {
  if (size > SIZE_MAX)
    bid_exhausted();
  return port_arena_alloc((size_t)size);
}
