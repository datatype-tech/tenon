#include <tenon/TenonEngine.h>
#include <tenon/TenonMortis.h>

#include <stdio.h>
#include <stdlib.h>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            fprintf(stderr, "check failed at line %d: %s\n", __LINE__,         \
                    #condition);                                               \
            return 1;                                                          \
        }                                                                      \
    } while (0)

int main(void)
{
    TenonEngineDesc engine_desc = {sizeof(TenonEngineDesc), "mortis-test", 1,
                                   TENON_API_VERSION, 0};
    TenonEngine* engine = tenon_engine_create(&engine_desc);
    if (engine == NULL || tenon_engine_initialize(engine) != TENON_OK) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        tenon_engine_destroy(engine);
        return 77;
    }

    TenonWindowDesc window_desc = {
        sizeof(TenonWindowDesc), "mortis-test", 320, 240, 0, 0};
    TenonWindow* window = tenon_window_create(engine, &window_desc);
    if (window == NULL) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 77;
    }

    TenonRendererDesc renderer_desc = {sizeof(TenonRendererDesc), 0};
    TenonRenderer* renderer =
        tenon_renderer_create(engine, window, &renderer_desc);
    if (renderer == NULL) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 77;
    }

    TenonMortisCapabilities caps = {0};
    caps.struct_size = sizeof(TenonMortisCapabilities);
    CHECK(tenon_renderer_mortis_capabilities(renderer, &caps) == TENON_OK);
    if (!caps.ray_tracing_supported) {
        fprintf(stderr, "skip: ray tracing unsupported\n");
        tenon_renderer_destroy(renderer);
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 77;
    }

    TenonMortisDesc mortis_desc = {sizeof(TenonMortisDesc), 1};
    TenonMortis* mortis = tenon_mortis_create(renderer, &mortis_desc);
    CHECK(mortis != NULL);
    CHECK(tenon_mortis_trace(mortis) == TENON_OK);

    uint32_t width = 0;
    uint32_t height = 0;
    unsigned char* pixels = (unsigned char*)malloc(320 * 240 * 4);
    CHECK(pixels != NULL);
    CHECK(tenon_mortis_read_pixels(mortis, pixels, 320 * 240 * 4, &width,
                                &height) == TENON_OK);
    CHECK(width == 320 && height == 240);

    const size_t center =
        ((size_t)height / 2 * width + width / 2) * 4;
    fprintf(stderr, "center rgba: %u %u %u %u\n", pixels[center],
            pixels[center + 1], pixels[center + 2], pixels[center + 3]);
    CHECK(pixels[center] > 100);
    CHECK(pixels[center + 3] == 255);

    free(pixels);
    tenon_mortis_destroy(mortis);
    tenon_renderer_destroy(renderer);
    tenon_window_destroy(window);
    tenon_engine_shutdown(engine);
    tenon_engine_destroy(engine);
    return 0;
}
