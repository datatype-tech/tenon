#include "JoineryDemoWorld.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct Options {
    const char* output;
    uint32_t width;
    uint32_t height;
    uint32_t samples;
    uint32_t ssaa;
    int denoise;
} Options;

static Options parse_options(int argc, char** argv)
{
    Options options = {"joinery_demo.png", 1280, 720, 32, 2, 1};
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
        }
    }
    return options;
}

int main(int argc, char** argv)
{
    const Options options = parse_options(argc, argv);
    if (options.width < 16 || options.height < 16 || options.samples == 0 ||
        options.samples > 4096 || options.ssaa == 0 || options.ssaa > 4) {
        fprintf(stderr, "invalid output size, samples or SSAA\n");
        return 1;
    }
    JoineryDemoWorld world;
    if (!joinery_demo_world_create(&world)) {
        fprintf(stderr, "scene: %s\n", tenon_last_error());
        joinery_demo_world_destroy(&world);
        return 1;
    }

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){options.width * options.ssaa,
                                            options.height * options.ssaa};
    image_desc.output_extent = (TenonRenderExtent){options.width, options.height};
    image_desc.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image_desc.samples_per_pixel = options.samples;
    TenonRenderImage* image = tenon_render_image_create(&image_desc);

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    offline_desc.enable_denoising = options.denoise;
    TenonRenderOffline* offline =
        image != NULL ? tenon_render_offline_create(&offline_desc) : NULL;
    if (offline == NULL) {
        fprintf(stderr, "offline: %s\n", tenon_last_error());
        tenon_render_image_destroy(image);
        joinery_demo_world_destroy(&world);
        return 1;
    }
    if (tenon_render_offline_render(offline, &world.frame, image) != TENON_OK) {
        fprintf(stderr, "render: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        joinery_demo_world_destroy(&world);
        return 1;
    }

    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = options.output;
    export_desc.compression_level = 9;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_PBR_NEUTRAL;
    if (tenon_render_image_export(image, &export_desc) != TENON_OK) {
        fprintf(stderr, "export: %s\n", tenon_last_error());
        tenon_render_offline_destroy(offline);
        tenon_render_image_destroy(image);
        joinery_demo_world_destroy(&world);
        return 1;
    }
    printf("wrote %s (%ux%u, %u spp, %ux SSAA, denoise=%d)\n", options.output,
           options.width, options.height, options.samples, options.ssaa,
           options.denoise);
    tenon_render_offline_destroy(offline);
    tenon_render_image_destroy(image);
    joinery_demo_world_destroy(&world);
    return 0;
}
