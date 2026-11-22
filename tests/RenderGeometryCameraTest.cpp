#include "render/RenderCameraState.h"
#include "render/RenderGeometryState.h"
#include "tenon/render/RenderCamera.h"
#include "tenon/render/RenderGeometry.h"

#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,  \
                         #condition);                                           \
            return 1;                                                          \
        }                                                                      \
    } while (0)

namespace {

bool cubeHasOutwardFlatNormals()
{
    using namespace tenon::render;
    GeometryMesh cube;
    std::string error;
    if (!makePrimitiveMesh(TENON_RENDER_PRIMITIVE_CUBE, 2.0f, cube, error) ||
        cube.vertices.size() != 24 || cube.indices.size() != 36) {
        return false;
    }
    for (size_t i = 0; i < cube.indices.size(); i += 3) {
        const TenonRenderVertex& a = cube.vertices[cube.indices[i]].value;
        const TenonRenderVertex& b = cube.vertices[cube.indices[i + 1]].value;
        const TenonRenderVertex& c = cube.vertices[cube.indices[i + 2]].value;
        const double ux = b.position.x - a.position.x;
        const double uy = b.position.y - a.position.y;
        const double uz = b.position.z - a.position.z;
        const double vx = c.position.x - a.position.x;
        const double vy = c.position.y - a.position.y;
        const double vz = c.position.z - a.position.z;
        const double nx = uy * vz - uz * vy;
        const double ny = uz * vx - ux * vz;
        const double nz = ux * vy - uy * vx;
        if (nx * a.normal.x + ny * a.normal.y + nz * a.normal.z <= 0.0) {
            return false;
        }
        for (uint32_t j = 1; j < 3; ++j) {
            const TenonRenderVec3 normal =
                cube.vertices[cube.indices[i + j]].value.normal;
            if (normal.x != a.normal.x || normal.y != a.normal.y ||
                normal.z != a.normal.z) {
                return false;
            }
        }
    }
    return true;
}

} // namespace

int main()
{
    using namespace tenon::render;
    CHECK(cubeHasOutwardFlatNormals());

    std::string error;
    const TenonRenderGeometryLibraryDesc budget{
        sizeof(TenonRenderGeometryLibraryDesc), 1, 2};
    GeometryLibraryState geometry;
    CHECK(geometry.initialize(budget, error));

    TenonRenderVertex vertices[3] = {
        {{0.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 1.0f}, {0.0f, 0.0f}},
        {{1.0f, 0.0f, 0.0f}, {0.0f, 0.0f, 1.0f}, {1.0f, 0.0f}},
        {{0.0f, 1.0f, 0.0f}, {0.0f, 0.0f, 1.0f}, {0.0f, 1.0f}},
    };
    uint32_t indices[3] = {0, 1, 2};
    char mesh_name[] = "copied-mesh";
    TenonRenderMeshDesc mesh{sizeof(mesh), vertices, 3, indices, 3, mesh_name};
    uint32_t mesh_index = 99;
    CHECK(geometry.addMesh(mesh, mesh_index, error) && mesh_index == 0);
    mesh_name[0] = 'X';
    vertices[0].position.x = 42.0f;
    indices[0] = 2;
    CHECK(geometry.meshes()[0].debug_name == "copied-mesh");
    CHECK(geometry.meshes()[0].vertices[0].value.position.x == 0.0f);
    CHECK(geometry.meshes()[0].indices[0] == 0);

    TenonRenderInstanceDesc instance{};
    instance.struct_size = sizeof(instance);
    instance.transform.rotation = {0.0f, 0.0f, 0.0f, 4.0f};
    instance.transform.scale = {1.0f, 1.0f, 1.0f};
    instance.mesh_index = mesh_index;
    instance.visibility_mask = 255;
    instance.base_color = {0.2f, 0.4f, 0.8f};
    char instance_name[] = "copied-instance";
    instance.debug_name = instance_name;
    uint32_t instance_index = 99;
    CHECK(geometry.addInstance(instance, instance_index, error));
    instance_name[0] = 'X';
    CHECK(geometry.instances()[0].debug_name == "copied-instance");
    CHECK(std::abs(geometry.instances()[0].transform.rotation.w - 1.0f) <
          1.0e-6f);

    instance.transform.rotation = {0.0f, 0.0f, 0.0f, 0.0f};
    CHECK(!geometry.addInstance(instance, instance_index, error));
    instance.transform.rotation = {0.0f, 0.0f, 0.0f, 1.0f};
    instance.visibility_mask = 256;
    CHECK(!geometry.addInstance(instance, instance_index, error));
    instance.visibility_mask = 255;
    instance.base_color.x = 1.01f;
    CHECK(!geometry.addInstance(instance, instance_index, error));

    CameraState camera_state;
    CHECK(camera_state.desc.struct_size == sizeof(TenonRenderCameraDesc));
    const TenonRenderCameraDesc original = camera_state.desc;
    CHECK(!camera_state.setLookAt({0.0f, 0.0f, 0.0f},
                                  {0.0f, 0.0f, 0.0f},
                                  {0.0f, 1.0f, 0.0f}, error));
    CHECK(!camera_state.setLookAt({0.0f, 0.0f, 0.0f},
                                  {0.0f, 1.0f, 0.0f},
                                  {0.0f, 2.0f, 0.0f}, error));
    CHECK(camera_state.desc.position.z == original.position.z);

    TenonRenderCamera* camera = tenon_render_camera_create(nullptr);
    CHECK(camera != nullptr);
    TenonRenderCameraDesc output{};
    output.struct_size = sizeof(output);
    CHECK(tenon_render_camera_get_desc(camera, &output) == TENON_OK);
    CHECK(output.struct_size == sizeof(output));
    CHECK(tenon_render_camera_set_look_at(
              camera, {0.0f, 0.0f, 0.0f}, {0.0f, 1.0f, 0.0f},
              {0.0f, 2.0f, 0.0f}) == TENON_ERROR_INVALID_ARGUMENT);
    CHECK(tenon_render_camera_get_desc(camera, &output) == TENON_OK);
    CHECK(output.position.z == 2.0f);
    tenon_render_camera_destroy(camera);
    return 0;
}
