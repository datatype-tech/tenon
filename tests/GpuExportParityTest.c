#include <tenon/TenonEngine.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            fprintf(stderr, "check failed at line %d: %s\n", __LINE__,         \
                    #condition);                                               \
            return 1;                                                          \
        }                                                                      \
    } while (0)

static unsigned long long hash_bytes(const unsigned char* data, long size)
{
    unsigned long long hash = 1469598103934665603ULL;
    for (long index = 0; index < size; ++index) {
        hash ^= data[index];
        hash *= 1099511628211ULL;
    }
    return hash;
}

static unsigned char* read_file(const char* path, long* size)
{
    FILE* file = fopen(path, "rb");
    if (file == NULL) {
        return NULL;
    }
    fseek(file, 0, SEEK_END);
    *size = ftell(file);
    fseek(file, 0, SEEK_SET);
    unsigned char* data = (unsigned char*)malloc((size_t)*size);
    if (data == NULL || fread(data, 1, (size_t)*size, file) != (size_t)*size) {
        free(data);
        data = NULL;
    }
    fclose(file);
    return data;
}

int main(void)
{
    TenonRenderGeometryLibraryDesc library_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 1, 1};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&library_desc);
    CHECK(geometry != NULL);
    uint32_t cube = 0;
    CHECK(tenon_render_geometry_library_add_primitive(
              geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube) == TENON_OK);

    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform.rotation.w = 1.0f;
    instance.transform.scale = (TenonRenderVec3){1.0f, 1.0f, 1.0f};
    instance.mesh_index = cube;
    instance.visibility_mask = 1;
    instance.base_color = (TenonRenderVec3){0.8f, 0.2f, 0.1f};
    instance.material_index = UINT32_MAX;
    uint32_t instance_index = 0;
    CHECK(tenon_render_geometry_library_add_instance(
              geometry, &instance, &instance_index) == TENON_OK);

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.0f, 0.0f, 2.5f};
    camera.target = (TenonRenderVec3){0.0f, 0.0f, 0.0f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 45.0f;
    camera.near_distance = 0.01f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderLight light = {0};
    light.struct_size = sizeof(TenonRenderLight);
    light.type = TENON_RENDER_LIGHT_DIRECTIONAL;
    light.direction = (TenonRenderVec3){-0.3f, -1.0f, -0.5f};
    light.color = (TenonRenderVec3){3.0f, 3.0f, 3.0f};
    light.intensity = 1.0f;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.camera = &camera;
    frame.lights = &light;
    frame.light_count = 1;
    frame.environment = (TenonRenderVec3){0.02f, 0.025f, 0.04f};
    frame.random_seed = 7;

    TenonRenderImageDesc image_desc = {0};
    image_desc.struct_size = sizeof(TenonRenderImageDesc);
    image_desc.extent = (TenonRenderExtent){320, 180};
    image_desc.format = TENON_RENDER_IMAGE_RGBA32_FLOAT;
    image_desc.samples_per_pixel = 2;

    TenonRenderOfflineDesc offline_desc = {0};
    offline_desc.struct_size = sizeof(TenonRenderOfflineDesc);
    offline_desc.path = TENON_RENDER_PATH_VULKAN_RAY_TRACING;
    TenonRenderOffline* offline = tenon_render_offline_create(&offline_desc);
    if (offline == NULL) {
        fprintf(stderr, "skip: %s\n", tenon_last_error());
        tenon_render_geometry_library_destroy(geometry);
        return 77;
    }

    const char* render_path = "tenon_gpu_render.png";
    const char* second_path = "tenon_gpu_render_second.png";
    const char* file_path = "tenon_gpu_file.png";
    remove(render_path);
    remove(second_path);
    remove(file_path);

    TenonRenderImage* image = tenon_render_image_create(&image_desc);
    CHECK(image != NULL);
    CHECK(tenon_render_offline_render(offline, &frame, image) == TENON_OK);
    const size_t hdr_bytes = 320u * 180u * 4u * sizeof(float);
    float* hdr_before = (float*)malloc(hdr_bytes);
    float* hdr_after = (float*)malloc(hdr_bytes);
    CHECK(hdr_before != NULL && hdr_after != NULL);
    CHECK(tenon_render_image_get_pixels(image, hdr_before, hdr_bytes) ==
          TENON_OK);
    TenonRenderImageExportDesc export_desc = {0};
    export_desc.struct_size = sizeof(TenonRenderImageExportDesc);
    export_desc.path = render_path;
    export_desc.compression_level = 6;
    export_desc.overwrite = 1;
    export_desc.tone_mapper = TENON_RENDER_TONE_MAPPER_ACES_FITTED;
    CHECK(tenon_render_image_export(image, &export_desc) == TENON_OK);

    export_desc.path = second_path;
    CHECK(tenon_render_image_export(image, &export_desc) == TENON_OK);
    CHECK(tenon_render_image_get_pixels(image, hdr_after, hdr_bytes) ==
          TENON_OK);
    CHECK(memcmp(hdr_before, hdr_after, hdr_bytes) == 0);
    fprintf(stderr, "gpu HDR unchanged across two exports: %zu bytes\n",
            hdr_bytes);

    long first_size = 0;
    long second_size = 0;
    long file_size = 0;
    unsigned char* first = read_file(render_path, &first_size);
    unsigned char* second = read_file(second_path, &second_size);
    CHECK(first != NULL && second != NULL);
    CHECK(first_size == second_size);
    CHECK(memcmp(first, second, (size_t)first_size) == 0);
    const unsigned long long first_hash = hash_bytes(first, first_size);
    fprintf(stderr, "gpu twice-export hash=%016llx bytes=%ld\n", first_hash,
            first_size);

    export_desc.path = file_path;
    CHECK(tenon_render_offline_render_to_file(offline, &frame, &image_desc,
                                              &export_desc) == TENON_OK);
    unsigned char* third = read_file(file_path, &file_size);
    CHECK(third != NULL);
    const unsigned long long third_hash = hash_bytes(third, file_size);
    fprintf(stderr, "gpu render-to-file hash=%016llx bytes=%ld\n",
            third_hash, file_size);
    CHECK(first_hash == third_hash && first_size == file_size);

    free(hdr_before);
    free(hdr_after);
    free(first);
    free(second);
    free(third);
    remove(render_path);
    remove(second_path);
    remove(file_path);
    tenon_render_image_destroy(image);
    tenon_render_offline_destroy(offline);
    tenon_render_geometry_library_destroy(geometry);
    return 0;
}
