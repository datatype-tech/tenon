#include <tenon/TenonEngine.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int parse_frames(int argc, char** argv)
{
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--frames") == 0 && i + 1 < argc) {
            return atoi(argv[++i]);
        }
    }
    return 0;
}

static int parse_validation(int argc, char** argv)
{
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--validation") == 0) {
            return 1;
        }
    }
    return 0;
}

int main(int argc, char** argv)
{
    const int frame_limit = parse_frames(argc, argv);
    const int validation = parse_validation(argc, argv);

    TenonEngineDesc engine_desc = {
        sizeof(TenonEngineDesc), "Tenon Window Sample", 1, TENON_API_VERSION,
        validation};
    TenonEngine* engine = tenon_engine_create(&engine_desc);
    if (engine == NULL) {
        fprintf(stderr, "tenon_engine_create: %s\n", tenon_last_error());
        return 1;
    }

    TenonResult result = tenon_engine_initialize(engine);
    if (result != TENON_OK) {
        fprintf(stderr, "tenon_engine_initialize: %s (%s)\n",
                tenon_result_string(result), tenon_last_error());
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonWindowDesc window_desc = {
        sizeof(TenonWindowDesc), "Tenon Engine", 1280, 720, 1, 1};
    TenonWindow* window = tenon_window_create(engine, &window_desc);
    if (window == NULL) {
        fprintf(stderr, "tenon_window_create: %s\n", tenon_last_error());
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonRendererDesc renderer_desc = {sizeof(TenonRendererDesc), 1};
    TenonRenderer* renderer =
        tenon_renderer_create(engine, window, &renderer_desc);
    if (renderer == NULL) {
        fprintf(stderr, "tenon_renderer_create: %s\n", tenon_last_error());
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonVulkanInfo info = {0};
    info.struct_size = sizeof(TenonVulkanInfo);
    if (tenon_renderer_get_info(renderer, &info) == TENON_OK) {
        printf("Vulkan %u.%u.%u on %s, %ux%u, %u images\n",
               (info.api_version >> 22) & 0x7fu,
               (info.api_version >> 12) & 0x3ffu, info.api_version & 0xfffu,
               info.device_name, info.width, info.height, info.image_count);
    }

    int rendered = 0;
    int running = 1;
    while (running && !tenon_window_should_close(window) &&
           !tenon_engine_should_close(engine)) {
        TenonEvent event = {0};
        event.struct_size = sizeof(TenonEvent);
        for (;;) {
            TenonResult polled = tenon_engine_poll_event(engine, &event);
            if (polled != TENON_OK) {
                fprintf(stderr, "poll_event: %s\n", tenon_last_error());
                running = 0;
                break;
            }
            if (event.type == TENON_EVENT_NONE) {
                break;
            }
            if (event.type == TENON_EVENT_QUIT ||
                event.type == TENON_EVENT_WINDOW_CLOSE) {
                running = 0;
            }
        }
        if (!running) {
            break;
        }

        float t = (float)(rendered % 120) / 120.0f;
        tenon_renderer_set_clear_color(renderer, 0.08f + 0.18f * t,
                                       0.10f + 0.12f * t, 0.16f - 0.08f * t,
                                       1.0f);

        result = tenon_renderer_begin_frame(renderer);
        if (result == TENON_SKIP_FRAME) {
            continue;
        }
        if (result != TENON_OK) {
            fprintf(stderr, "begin_frame: %s\n", tenon_last_error());
            break;
        }
        result = tenon_renderer_end_frame(renderer);
        if (result != TENON_OK) {
            fprintf(stderr, "end_frame: %s\n", tenon_last_error());
            break;
        }

        ++rendered;
        if (frame_limit > 0 && rendered >= frame_limit) {
            break;
        }
    }

    printf("rendered %d frame(s)\n", rendered);
    tenon_renderer_destroy(renderer);
    tenon_window_destroy(window);
    tenon_engine_shutdown(engine);
    tenon_engine_destroy(engine);
    return 0;
}
