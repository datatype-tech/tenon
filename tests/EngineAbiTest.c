#include <tenon/TenonEngine.h>

#include <stdio.h>
#include <string.h>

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
    CHECK(tenon_api_version() == TENON_API_VERSION);
    CHECK(strcmp(tenon_version_string(), "0.3.0") == 0);
    CHECK(strcmp(tenon_result_string(TENON_OK), "ok") == 0);
    CHECK(strcmp(tenon_result_string(TENON_ERROR_VULKAN), "Vulkan error") == 0);

    CHECK(tenon_engine_create(NULL) == NULL);
    CHECK(tenon_last_error() != NULL);
    CHECK(tenon_last_error()[0] != '\0');

    TenonEngineDesc desc = {sizeof(TenonEngineDesc), "abi-test", 1,
                            TENON_API_VERSION, 0};
    TenonEngine* engine = tenon_engine_create(&desc);
    CHECK(engine != NULL);

    TenonEvent event = {0};
        event.struct_size = sizeof(TenonEvent);
    CHECK(tenon_engine_poll_event(engine, &event) ==
          TENON_ERROR_NOT_INITIALIZED);
    CHECK(tenon_window_create(engine, NULL) == NULL);
    CHECK(tenon_engine_should_close(engine) == 0);

    tenon_engine_destroy(engine);
    return 0;
}
