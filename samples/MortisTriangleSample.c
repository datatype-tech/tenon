#include <tenon/TenonEngine.h>
#include <tenon/TenonMortis.h>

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

int main(int argc, char** argv)
{
    const int frame_limit = parse_frames(argc, argv);
    TenonEngineDesc engine_desc = {
        sizeof(TenonEngineDesc), "Tenon Mortis", 1, TENON_API_VERSION, 0};
    TenonEngine* engine = tenon_engine_create(&engine_desc);
    if (engine == NULL || tenon_engine_initialize(engine) != TENON_OK) {
        fprintf(stderr, "engine: %s\n", tenon_last_error());
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonWindowDesc window_desc = {
        sizeof(TenonWindowDesc), "Tenon Mortis", 960, 540, 1, 1};
    TenonWindow* window = tenon_window_create(engine, &window_desc);
    if (window == NULL) {
        fprintf(stderr, "window: %s\n", tenon_last_error());
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonRendererDesc renderer_desc = {sizeof(TenonRendererDesc), 1};
    TenonRenderer* renderer =
        tenon_renderer_create(engine, window, &renderer_desc);
    if (renderer == NULL) {
        fprintf(stderr, "renderer: %s\n", tenon_last_error());
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonMortisCapabilities caps = {0};
    caps.struct_size = sizeof(TenonMortisCapabilities);
    if (tenon_renderer_mortis_capabilities(renderer, &caps) != TENON_OK ||
        !caps.ray_tracing_supported) {
        fprintf(stderr, "ray tracing is not available\n");
        tenon_renderer_destroy(renderer);
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 0;
    }
    printf("RT: recursion=%u handle=%u geometry=%llu instances=%llu\n",
           caps.max_ray_recursion_depth, caps.shader_group_handle_size,
           (unsigned long long)caps.max_geometry_count,
           (unsigned long long)caps.max_instance_count);

    TenonMortisDesc mortis_desc = {sizeof(TenonMortisDesc), 1};
    TenonMortis* mortis = tenon_mortis_create(renderer, &mortis_desc);
    if (mortis == NULL) {
        fprintf(stderr, "Mortis: %s\n", tenon_last_error());
        tenon_renderer_destroy(renderer);
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 1;
    }

    int rendered = 0;
    int running = 1;
    while (running && !tenon_window_should_close(window) &&
           !tenon_engine_should_close(engine)) {
        TenonEvent event = {0};
        event.struct_size = sizeof(TenonEvent);
        for (;;) {
            if (tenon_engine_poll_event(engine, &event) != TENON_OK) {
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

        TenonResult traced = tenon_mortis_trace(mortis);
        if (traced == TENON_SKIP_FRAME) {
            continue;
        }
        if (traced != TENON_OK) {
            fprintf(stderr, "trace: %s\n", tenon_last_error());
            break;
        }
        ++rendered;
        if (frame_limit > 0 && rendered >= frame_limit) {
            break;
        }
    }

    printf("traced %d frame(s)\n", rendered);
    tenon_mortis_destroy(mortis);
    tenon_renderer_destroy(renderer);
    tenon_window_destroy(window);
    tenon_engine_shutdown(engine);
    tenon_engine_destroy(engine);
    return 0;
}
