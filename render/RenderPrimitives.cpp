#include "render/RenderGeometryState.h"

#include <cmath>

#include "render/RenderPrimitiveCurved.h"

namespace tenon::render {
namespace {

TenonRenderVertex vertex(float x, float y, float z, float nx, float ny,
                         float nz, float u, float v)
{
    return {{x, y, z}, {nx, ny, nz}, {u, v}};
}

void addFace(GeometryMesh& mesh, TenonRenderVec3 normal,
             const TenonRenderVec3 (&positions)[4])
{
    const float uv[4][2] = {{0.0f, 0.0f}, {1.0f, 0.0f},
                            {1.0f, 1.0f}, {0.0f, 1.0f}};
    const uint32_t base = static_cast<uint32_t>(mesh.vertices.size());
    for (uint32_t i = 0; i < 4; ++i) {
        mesh.vertices.push_back({vertex(positions[i].x, positions[i].y,
                                        positions[i].z, normal.x, normal.y,
                                        normal.z, uv[i][0], uv[i][1])});
    }
    const uint32_t indices[] = {base, base + 1, base + 2,
                                base, base + 2, base + 3};
    mesh.indices.insert(mesh.indices.end(), indices, indices + 6);
}

GeometryMesh makeCube(float size)
{
    const float h = size * 0.5f;
    GeometryMesh mesh;
    mesh.vertices.reserve(24);
    mesh.indices.reserve(36);
    const TenonRenderVec3 positive_z[] = {
        {-h, -h, h}, {h, -h, h}, {h, h, h}, {-h, h, h}};
    const TenonRenderVec3 negative_z[] = {
        {h, -h, -h}, {-h, -h, -h}, {-h, h, -h}, {h, h, -h}};
    const TenonRenderVec3 positive_x[] = {
        {h, -h, h}, {h, -h, -h}, {h, h, -h}, {h, h, h}};
    const TenonRenderVec3 negative_x[] = {
        {-h, -h, -h}, {-h, -h, h}, {-h, h, h}, {-h, h, -h}};
    const TenonRenderVec3 positive_y[] = {
        {-h, h, h}, {h, h, h}, {h, h, -h}, {-h, h, -h}};
    const TenonRenderVec3 negative_y[] = {
        {-h, -h, -h}, {h, -h, -h}, {h, -h, h}, {-h, -h, h}};
    addFace(mesh, {0.0f, 0.0f, 1.0f}, positive_z);
    addFace(mesh, {0.0f, 0.0f, -1.0f}, negative_z);
    addFace(mesh, {1.0f, 0.0f, 0.0f}, positive_x);
    addFace(mesh, {-1.0f, 0.0f, 0.0f}, negative_x);
    addFace(mesh, {0.0f, 1.0f, 0.0f}, positive_y);
    addFace(mesh, {0.0f, -1.0f, 0.0f}, negative_y);
    mesh.debug_name = "primitive.cube";
    return mesh;
}

GeometryMesh makePlane(float size)
{
    const float h = size * 0.5f;
    GeometryMesh mesh;
    mesh.vertices = {
        {vertex(-h, 0.0f, -h, 0.0f, 1.0f, 0.0f, 0.0f, 0.0f)},
        {vertex(-h, 0.0f, h, 0.0f, 1.0f, 0.0f, 0.0f, 1.0f)},
        {vertex(h, 0.0f, h, 0.0f, 1.0f, 0.0f, 1.0f, 1.0f)},
        {vertex(h, 0.0f, -h, 0.0f, 1.0f, 0.0f, 1.0f, 0.0f)},
    };
    mesh.indices = {0, 1, 2, 0, 2, 3};
    mesh.debug_name = "primitive.plane";
    return mesh;
}

GeometryMesh makeTriangle(float size)
{
    const float half = size * 0.5f;
    const float third = size / 3.0f;
    GeometryMesh mesh;
    mesh.vertices = {
        {vertex(-half, -third, 0.0f, 0.0f, 0.0f, 1.0f, 0.0f, 1.0f)},
        {vertex(half, -third, 0.0f, 0.0f, 0.0f, 1.0f, 1.0f, 1.0f)},
        {vertex(0.0f, 2.0f * third, 0.0f, 0.0f, 0.0f, 1.0f, 0.5f, 0.0f)},
    };
    mesh.indices = {0, 1, 2};
    mesh.debug_name = "primitive.triangle";
    return mesh;
}

} // namespace

bool makePrimitiveMesh(TenonRenderPrimitive primitive, float size,
                       GeometryMesh& mesh, std::string& error)
{
    if (!std::isfinite(size) || size <= 0.0f || size * 0.5f == 0.0f ||
        size / 3.0f == 0.0f || !std::isfinite(size * 0.5f) ||
        !std::isfinite(2.0f * (size / 3.0f))) {
        error = "primitive size must be finite, positive, and representable";
        return false;
    }
    switch (primitive) {
    case TENON_RENDER_PRIMITIVE_TRIANGLE:
        mesh = makeTriangle(size);
        return true;
    case TENON_RENDER_PRIMITIVE_CUBE:
        mesh = makeCube(size);
        return true;
    case TENON_RENDER_PRIMITIVE_PLANE:
        mesh = makePlane(size);
        return true;
    case TENON_RENDER_PRIMITIVE_SPHERE:
        mesh = makeSphereMesh(size);
        return true;
    case TENON_RENDER_PRIMITIVE_TORUS:
        mesh = makeTorusMesh(size);
        return true;
    }
    error = "unsupported primitive";
    return false;
}

} // namespace tenon::render
