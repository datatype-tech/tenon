/* Surface demo: four plates, four procedural surfaces.
 *
 * The renderer has no texture sampling yet, so materials carry a pattern id
 * (`surface`) plus a world-space repeat (`surface_scale`). This scene lines
 * those up side by side: wood grain, stone speckle, floor tile, brushed metal,
 * with an unpatterned control plate on the left.
 */
#include "SurfaceDemoWorld.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct Options {
    const char* output;
    uint32_t width;
    uint32_t height;
    uint32_t samples;
    uint32_t ssaa;
    uint32_t frames;
    float orbit;
    int denoise;
} Options;

static Options parse_options(int argc, char** argv) {
    Options options = {"surface.png", 1280, 720, 24, 2, 1, 0.0f, 1};
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--no-denoise") == 0) {
            options.denoise = 0;
            continue;
        }
        if (i + 1 >= argc) {
            break;
        }
        if (strcmp(argv[i], "--output") == 0) {
            options.output = argv[i + 1];
        } else if (strcmp(argv[i], "--width") == 0) {
            options.width = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--height") == 0) {
            options.height = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--spp") == 0) {
            options.samples = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--ssaa") == 0) {
            options.ssaa = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--frames") == 0) {
            options.frames = (uint32_t)strtoul(argv[i + 1], NULL, 10);
        } else if (strcmp(argv[i], "--orbit") == 0) {
            options.orbit = (float)strtod(argv[i + 1], NULL);
        }
    }
    return options;
}

static int render_frame(TenonRenderOffline* offline, SurfaceDemoWorld* world,
                        const Options* options, const char* path) {
    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){options->width * options->ssaa,
                                            options->height * options->ssaa};
    image_desc.output_extent = (TenonRenderExtent){options->width, options->height};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = options->samples;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    if (image == NULL) {
        fprintf(stderr, "image: %s\n", tenon_last_error());
        return 0;
    }
    if (tenon_render_offline_render(offline, &world->frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        return 0;
    }
    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = path;
    export_desc.compression_level = 7;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL;
    const int ok = tenon_render_image_export(image, &export_desc) == TENON_OK;
    if (!ok) {
        fprintf(stderr, "export: %s\n", tenon_last_error());
    }
    tenon_render_image_destroy(image);
    return ok;
}

int main(int argc, char** argv) {
    const Options options = parse_options(argc, argv);
    if (options.width < 16 || options.height < 16 || options.samples == 0 ||
        options.samples > 4096 || options.ssaa == 0 || options.ssaa > 4 ||
        options.frames == 0 || options.frames > 240) {
        fprintf(stderr, "invalid size, samples, SSAA or frame count\n");
        return 1;
    }
    SurfaceDemoWorld world;
    if (!surface_demo_world_create(&world)) {
        fprintf(stderr, "scene: %s\n", tenon_last_error());
        surface_demo_world_destroy(&world);
        return 1;
    }

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    offline_desc.enable_denoising = options.denoise;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    if (offline == NULL) {
        fprintf(stderr, "offline: %s\n", tenon_last_error());
        surface_demo_world_destroy(&world);
        return 1;
    }

    char path[512];
    for (uint32_t i = 0; i < options.frames; ++i) {
        if (options.frames == 1) {
            snprintf(path, sizeof(path), "%s", options.output);
        } else {
            char stem[448];
            snprintf(stem, sizeof(stem), "%s", options.output);
            char* dot = strrchr(stem, '.');
            if (dot != NULL) {
                *dot = '\0';
            }
            snprintf(path, sizeof(path), "%s_%u.png", stem, i);
        }
        if (!render_frame(offline, &world, &options, path)) {
            tenon_render_offline_destroy(offline);
            surface_demo_world_destroy(&world);
            return 1;
        }
        printf("wrote %s\n", path);
        surface_demo_world_orbit(&world, options.orbit);
    }

    tenon_render_offline_destroy(offline);
    surface_demo_world_destroy(&world);
    return 0;
}
