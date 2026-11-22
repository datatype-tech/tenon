#include <tenon/TenonEngine.h>
#include <tenon/TenonMortis.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int parse_frames(int argc, char** argv)
{
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--frames") == 0 && i + 1 < argc) {
            return atoi(argv[i + 1]);
        }
    }
    return 0;
}

static TenonRenderTransform placement(float x, float y, float z, float scale)
{
    TenonRenderTransform value = {0};
    value.position = (TenonRenderVec3){x, y, z};
    value.rotation.w = 1.0f;
    value.scale = (TenonRenderVec3){scale, scale, scale};
    return value;
}

static uint32_t add_material(TenonRenderMaterialLibrary* library,
                             TenonRenderVec3 color, float metallic,
                             float roughness)
{
    TenonRenderMaterialDesc desc = {0};
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = color;
    desc.metallic = metallic;
    desc.roughness = roughness;
    desc.ior = 1.5f;
    uint32_t index = UINT32_MAX;
    if (tenon_render_material_library_add(library, &desc, &index) != TENON_OK) {
        fprintf(stderr, "material: %s\n", tenon_last_error());
    }
    return index;
}

static void add_instance(TenonRenderGeometryLibrary* geometry, uint32_t mesh,
                         TenonRenderTransform transform, uint32_t material,
                         TenonRenderVec3 color)
{
    TenonRenderInstanceDesc instance = {0};
    instance.struct_size = sizeof(TenonRenderInstanceDesc);
    instance.transform = transform;
    instance.mesh_index = mesh;
    instance.visibility_mask = 1;
    instance.base_color = color;
    instance.material_index = material;
    uint32_t index = 0;
    if (tenon_render_geometry_library_add_instance(geometry, &instance,
                                                   &index) != TENON_OK) {
        fprintf(stderr, "instance: %s\n", tenon_last_error());
    }
}

int main(int argc, char** argv)
{
    const int frame_limit = parse_frames(argc, argv);
    TenonEngineDesc engine_desc = {
        sizeof(TenonEngineDesc), "Tenon Mortis Frame", 1, TENON_API_VERSION, 0};
    TenonEngine* engine = tenon_engine_create(&engine_desc);
    if (engine == NULL || tenon_engine_initialize(engine) != TENON_OK) {
        fprintf(stderr, "engine: %s\n", tenon_last_error());
        tenon_engine_destroy(engine);
        return 1;
    }
    TenonWindowDesc window_desc = {
        sizeof(TenonWindowDesc), "Tenon Mortis Frame", 960, 540, 1, 1};
    TenonWindow* window = tenon_window_create(engine, &window_desc);
    TenonRendererDesc renderer_desc = {sizeof(TenonRendererDesc), 1};
    TenonRenderer* renderer =
        window != NULL ? tenon_renderer_create(engine, window, &renderer_desc)
                       : NULL;
    if (renderer == NULL) {
        fprintf(stderr, "window/renderer: %s\n", tenon_last_error());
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
    TenonMortisDesc mortis_desc = {sizeof(TenonMortisDesc), 4};
    TenonMortis* mortis = tenon_mortis_create(renderer, &mortis_desc);
    if (mortis == NULL) {
        fprintf(stderr, "Mortis: %s\n", tenon_last_error());
        tenon_renderer_destroy(renderer);
        tenon_window_destroy(window);
        tenon_engine_shutdown(engine);
        tenon_engine_destroy(engine);
        return 1;
    }

    TenonRenderGeometryLibraryDesc geometry_desc = {
        sizeof(TenonRenderGeometryLibraryDesc), 4, 4};
    TenonRenderMaterialLibraryDesc material_desc = {
        sizeof(TenonRenderMaterialLibraryDesc), 4};
    TenonRenderGeometryLibrary* geometry =
        tenon_render_geometry_library_create(&geometry_desc);
    TenonRenderMaterialLibrary* materials =
        tenon_render_material_library_create(&material_desc);
    uint32_t plane = 0;
    uint32_t sphere = 0;
    uint32_t cube = 0;
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_PLANE, 20.0f, &plane);
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_SPHERE, 2.0f, &sphere);
    tenon_render_geometry_library_add_primitive(
        geometry, TENON_RENDER_PRIMITIVE_CUBE, 1.0f, &cube);
    const uint32_t ground = add_material(
        materials, (TenonRenderVec3){0.18f, 0.19f, 0.2f}, 0.0f, 0.8f);
    const uint32_t red = add_material(
        materials, (TenonRenderVec3){0.75f, 0.12f, 0.06f}, 0.0f, 0.3f);
    const uint32_t green = add_material(
        materials, (TenonRenderVec3){0.08f, 0.62f, 0.2f}, 0.05f, 0.2f);
    const uint32_t blue = add_material(
        materials, (TenonRenderVec3){0.55f, 0.75f, 0.86f}, 0.1f, 0.2f);
    add_instance(geometry, plane, placement(0, -1, 0, 1), ground,
                 (TenonRenderVec3){0.18f, 0.19f, 0.2f});
    add_instance(geometry, sphere, placement(-1.7f, 0, 0.2f, 1.0f), red,
                 (TenonRenderVec3){0.75f, 0.12f, 0.06f});
    add_instance(geometry, sphere, placement(1.4f, 0.05f, -0.1f, 0.9f), green,
                 (TenonRenderVec3){0.08f, 0.62f, 0.2f});
    add_instance(geometry, cube, placement(2.6f, -0.5f, 1.4f, 0.8f), blue,
                 (TenonRenderVec3){0.55f, 0.75f, 0.86f});

    TenonRenderCameraDesc camera = {0};
    camera.struct_size = sizeof(TenonRenderCameraDesc);
    camera.position = (TenonRenderVec3){0.2f, 1.1f, 6.4f};
    camera.target = (TenonRenderVec3){0.0f, 0.0f, -0.2f};
    camera.up = (TenonRenderVec3){0.0f, 1.0f, 0.0f};
    camera.vertical_fov_degrees = 42.0f;
    camera.near_distance = 0.05f;
    camera.far_distance = 100.0f;
    camera.orthographic_height = 2.0f;
    camera.projection = TENON_RENDER_PROJECTION_PERSPECTIVE;

    TenonRenderSky sky = {0};
    sky.struct_size = sizeof(TenonRenderSky);
    sky.mode = TENON_RENDER_SKY_GRADIENT;
    sky.zenith_color = (TenonRenderVec3){0.045f, 0.09f, 0.22f};
    sky.horizon_color = (TenonRenderVec3){0.48f, 0.56f, 0.68f};
    sky.ground_color = (TenonRenderVec3){0.035f, 0.035f, 0.04f};
    sky.sun_direction = (TenonRenderVec3){0.35f, 0.8f, 0.3f};
    sky.sun_color = (TenonRenderVec3){1.0f, 0.82f, 0.6f};
    sky.sun_intensity = 3.0f;
    sky.sun_angular_radius_degrees = 1.2f;
    sky.horizon_exponent = 2.4f;

    TenonRenderLight lights[3] = {0};
    lights[0].struct_size = sizeof(TenonRenderLight);
    lights[0].type = TENON_RENDER_LIGHT_DIRECTIONAL;
    lights[0].direction = (TenonRenderVec3){-0.35f, -0.8f, -0.3f};
    lights[0].color = (TenonRenderVec3){1.0f, 0.78f, 0.55f};
    lights[0].intensity = 4.0f;
    lights[0].angular_radius_degrees = 1.2f;
    lights[1].struct_size = sizeof(TenonRenderLight);
    lights[1].type = TENON_RENDER_LIGHT_POINT;
    lights[1].position = (TenonRenderVec3){-3.5f, 1.8f, 3.0f};
    lights[1].color = (TenonRenderVec3){0.2f, 0.62f, 1.0f};
    lights[1].intensity = 4.0f;
    lights[1].range = 14.0f;
    lights[1].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;
    lights[2].struct_size = sizeof(TenonRenderLight);
    lights[2].type = TENON_RENDER_LIGHT_SPOT;
    lights[2].position = (TenonRenderVec3){3.4f, 2.2f, 2.4f};
    lights[2].direction = (TenonRenderVec3){-0.4f, -0.8f, -0.45f};
    lights[2].color = (TenonRenderVec3){1.0f, 0.35f, 0.12f};
    lights[2].intensity = 5.0f;
    lights[2].range = 12.0f;
    lights[2].inner_cone_degrees = 18.0f;
    lights[2].outer_cone_degrees = 60.0f;
    lights[2].shadow_flags = TENON_RENDER_LIGHT_SHADOW_DISABLED;

    TenonRenderFrameDesc frame = {0};
    frame.struct_size = sizeof(TenonRenderFrameDesc);
    frame.geometry = geometry;
    frame.materials = materials;
    frame.camera = &camera;
    frame.lights = lights;
    frame.light_count = 3;
    frame.environment = (TenonRenderVec3){0.02f, 0.03f, 0.05f};
    frame.sky = &sky;
    frame.random_seed = 2026;
    frame.exposure_ev = 0.0f;

    TenonRenderImageDesc image = {0};
    image.struct_size = sizeof(TenonRenderImageDesc);
    image.format = TENON_RENDER_IMAGE_RGBA8_UNORM;
    image.samples_per_pixel = 4;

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
        const TenonResult result = tenon_mortis_render_frame(mortis, &frame,
                                                            &image);
        if (result == TENON_SKIP_FRAME) {
            continue;
        }
        if (result != TENON_OK) {
            fprintf(stderr, "frame: %s\n", tenon_last_error());
            break;
        }
        ++rendered;
        if (frame_limit > 0 && rendered >= frame_limit) {
            break;
        }
    }
    printf("rendered %d windowed GPU frame(s)\n", rendered);
    tenon_render_material_library_destroy(materials);
    tenon_render_geometry_library_destroy(geometry);
    tenon_mortis_destroy(mortis);
    tenon_renderer_destroy(renderer);
    tenon_window_destroy(window);
    tenon_engine_shutdown(engine);
    tenon_engine_destroy(engine);
    return 0;
}
