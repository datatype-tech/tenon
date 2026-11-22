#include "render/RenderPrimitiveCurved.h"

#include <cmath>

namespace tenon::render {
namespace {

constexpr uint32_t kSphereSegments = 32;
constexpr uint32_t kSphereRings = 16;
constexpr uint32_t kTorusSegments = 32;
constexpr uint32_t kTorusSides = 12;

TenonRenderVertex curvedVertex(float x, float y, float z, float nx, float ny,
                               float nz, float u, float v)
{
    return {{x, y, z}, {nx, ny, nz}, {u, v}};
}

} // namespace

GeometryMesh makeSphereMesh(float diameter)
{
    const float radius = diameter * 0.5f;
    GeometryMesh mesh;
    mesh.vertices.reserve((kSphereRings + 1u) * (kSphereSegments + 1u));
    mesh.indices.reserve(kSphereRings * kSphereSegments * 6u);
    for (uint32_t ring = 0; ring <= kSphereRings; ++ring) {
        const float theta =
            3.14159265359f * static_cast<float>(ring) / kSphereRings;
        const float sin_theta = std::sin(theta);
        const float cos_theta = std::cos(theta);
        for (uint32_t segment = 0; segment <= kSphereSegments; ++segment) {
            const float phi = 6.28318530718f * static_cast<float>(segment) /
                              kSphereSegments;
            const float x = sin_theta * std::cos(phi);
            const float y = cos_theta;
            const float z = sin_theta * std::sin(phi);
            mesh.vertices.push_back({curvedVertex(
                x * radius, y * radius, z * radius, x, y, z,
                static_cast<float>(segment) / kSphereSegments,
                static_cast<float>(ring) / kSphereRings)});
        }
    }
    for (uint32_t ring = 0; ring < kSphereRings; ++ring) {
        for (uint32_t segment = 0; segment < kSphereSegments; ++segment) {
            const uint32_t a = ring * (kSphereSegments + 1u) + segment;
            const uint32_t b = a + kSphereSegments + 1u;
            const uint32_t indices[] = {a, a + 1, b, b, a + 1, b + 1};
            mesh.indices.insert(mesh.indices.end(), indices, indices + 6);
        }
    }
    mesh.debug_name = "primitive.sphere";
    return mesh;
}

GeometryMesh makeTorusMesh(float diameter)
{
    const float major = diameter * 0.35f;
    const float minor = diameter * 0.15f;
    GeometryMesh mesh;
    mesh.vertices.reserve((kTorusSegments + 1u) * (kTorusSides + 1u));
    mesh.indices.reserve(kTorusSegments * kTorusSides * 6u);
    for (uint32_t segment = 0; segment <= kTorusSegments; ++segment) {
        const float u = 6.28318530718f * static_cast<float>(segment) /
                        kTorusSegments;
        const float cos_u = std::cos(u);
        const float sin_u = std::sin(u);
        for (uint32_t side = 0; side <= kTorusSides; ++side) {
            const float v = 6.28318530718f * static_cast<float>(side) /
                            kTorusSides;
            const float cos_v = std::cos(v);
            const float sin_v = std::sin(v);
            const float radial = major + minor * cos_v;
            const float x = radial * cos_u;
            const float y = minor * sin_v;
            const float z = radial * sin_u;
            const float nx = cos_v * cos_u;
            const float ny = sin_v;
            const float nz = cos_v * sin_u;
            mesh.vertices.push_back({curvedVertex(
                x, y, z, nx, ny, nz,
                static_cast<float>(segment) / kTorusSegments,
                static_cast<float>(side) / kTorusSides)});
        }
    }
    for (uint32_t segment = 0; segment < kTorusSegments; ++segment) {
        for (uint32_t side = 0; side < kTorusSides; ++side) {
            const uint32_t a = segment * (kTorusSides + 1u) + side;
            const uint32_t b = a + kTorusSides + 1u;
            const uint32_t indices[] = {a, a + 1, b, b, a + 1, b + 1};
            mesh.indices.insert(mesh.indices.end(), indices, indices + 6);
        }
    }
    mesh.debug_name = "primitive.torus";
    return mesh;
}

} // namespace tenon::render
