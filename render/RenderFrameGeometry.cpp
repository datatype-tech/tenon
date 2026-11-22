#include "render/RenderFrameData.h"

#include <algorithm>
#include <cmath>

#include "render/RenderGeometryState.h"

namespace tenon::render {
namespace {

bool validColor(Vec3 value)
{
    return finite(value) && value.x >= 0.0f && value.y >= 0.0f &&
           value.z >= 0.0f && value.x <= 1.0f && value.y <= 1.0f &&
           value.z <= 1.0f;
}

Vec3 vertexNormal(const GeometryVertex& vertex,
                  const TenonRenderTransform& transform, Vec3 fallback)
{
    const Vec3 normal = transformNormal(vertex.value.normal, transform);
    if (!finite(normal) || dot(normal, normal) < 1.0e-12f) {
        return fallback;
    }
    return normal;
}

} // namespace

bool appendGeometry(const GeometryLibraryState& geometry,
                    const std::vector<Material>& materials, FrameData& frame,
                    std::string& error)
{
    frame.triangles.clear();
    for (const GeometryInstance& instance : geometry.instances()) {
        if (instance.visibility_mask == 0) {
            continue;
        }
        if (instance.mesh_index >= geometry.meshes().size() ||
            !validColor(instance.base_color)) {
            error = "instance refers to an invalid mesh or base color";
            return false;
        }
        if (instance.material_index != TENON_RENDER_INVALID_MATERIAL &&
            instance.material_index >= materials.size()) {
            error = "instance refers to an unknown material";
            return false;
        }
        const GeometryMesh& mesh = geometry.meshes()[instance.mesh_index];
        for (size_t offset = 0; offset + 2 < mesh.indices.size();
             offset += 3) {
            const uint32_t ia = mesh.indices[offset];
            const uint32_t ib = mesh.indices[offset + 1];
            const uint32_t ic = mesh.indices[offset + 2];
            if (ia >= mesh.vertices.size() || ib >= mesh.vertices.size() ||
                ic >= mesh.vertices.size()) {
                error = "mesh index became invalid";
                return false;
            }
            const Vec3 a =
                transformPoint(mesh.vertices[ia].value.position, instance.transform);
            const Vec3 b =
                transformPoint(mesh.vertices[ib].value.position, instance.transform);
            const Vec3 c =
                transformPoint(mesh.vertices[ic].value.position, instance.transform);
            const Vec3 cross_value =
                cross(subtract(b, a), subtract(c, a));
            if (!finite(cross_value) || dot(cross_value, cross_value) < 1.0e-14f) {
                continue;
            }
            FrameTriangle triangle{};
            triangle.a = a;
            triangle.b = b;
            triangle.c = c;
            triangle.normal = normalize(cross_value);
            triangle.normalA =
                vertexNormal(mesh.vertices[ia], instance.transform, triangle.normal);
            triangle.normalB =
                vertexNormal(mesh.vertices[ib], instance.transform, triangle.normal);
            triangle.normalC =
                vertexNormal(mesh.vertices[ic], instance.transform, triangle.normal);
            triangle.color = instance.base_color;
            triangle.material = instance.material_index;
            triangle.centroid = multiply(add(add(a, b), c), 1.0f / 3.0f);
            triangle.radius = std::sqrt(std::max({
                dot(subtract(a, triangle.centroid),
                    subtract(a, triangle.centroid)),
                dot(subtract(b, triangle.centroid),
                    subtract(b, triangle.centroid)),
                dot(subtract(c, triangle.centroid),
                    subtract(c, triangle.centroid))}));
            frame.triangles.push_back(triangle);
        }
    }
    if (frame.triangles.empty()) {
        error = "render scene has no visible nondegenerate triangles";
        return false;
    }
    return true;
}

} // namespace tenon::render
