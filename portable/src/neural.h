#ifndef TENON_PORT_NEURAL_H
#define TENON_PORT_NEURAL_H
#include <stdbool.h>
#include <stdint.h>

/** Command line preferences are resolved before opening a Vulkan device. */
typedef struct {
    unsigned preset, target, sr_model, rr_model;
    bool allowed, active, required, info, rr;
    bool explicit_mode, explicit_aa, explicit_rays, explicit_rr, explicit_target, explicit_sr,
        explicit_ray;
    unsigned width, height, steps;
    uint64_t evaluations, resets;
    float jitter_x, jitter_y, milliseconds;
    bool reset, hud_alpha, interpolation_paused, interrupted;
    unsigned hud_pixels, minimum_width, minimum_height;
    int generation;
    unsigned frame_target, frame_limit, multiplier, generated, latency, presentation;
    bool explicit_generation, explicit_frame_target, explicit_latency;
    uint64_t total_generated;
    double generation_ms;
} NeuralOptions;
extern NeuralOptions neural;
void port_neural_override(const char* key, const char* arg);
bool port_neural_option(const char* key, const char* arg);
int port_player_start(const char* title);
int port_start_renderer(const char* title);
bool port_gpu_window(const char* title, bool strict);
bool port_presentation_strict(void);
bool port_display_open(const char* title);
void port_display_close(void);
void port_display_retry(void);
bool port_before_input(void);
#ifndef __wasm__
#include <stdio.h>
const char* port_aa_label(void);
void port_neural_report(FILE* out);
bool port_generation_option(const char* key, const char* arg);
bool port_generation_ready(void);
bool port_generation_show(bool paused);
unsigned port_display_rate(void);
#endif
#endif
