#include "render/RenderGeometryState.h"

#include <cmath>
#include <utility>

namespace tenon::render {
namespace {

bool finite(float value)
{
    return std::isfinite(value);
}

bool finite(TenonRenderVec3 value)
{
    return finite(value.x) && finite(value.y) && finite(value.z);
}

bool validTriangle(const TenonRenderVertex& a, const TenonRenderVertex& b,
                   const TenonRenderVertex& c)
{
    const double abx = static_cast<double>(b.position.x) - a.position.x;
    const double aby = static_cast<double>(b.position.y) - a.position.y;
    const double abz = static_cast<double>(b.position.z) - a.position.z;
    const double acx = static_cast<double>(c.position.x) - a.position.x;
    const double acy = static_cast<double>(c.position.y) - a.position.y;
    const double acz = static_cast<double>(c.position.z) - a.position.z;
    const double nx = aby * acz - abz * acy;
    const double ny = abz * acx - abx * acz;
    const double nz = abx * acy - aby * acx;
    return nx * nx + ny * ny + nz * nz > 0.0;
}

bool validVertex(const TenonRenderVertex& vertex)
{
    return finite(vertex.position) && finite(vertex.normal) &&
           finite(vertex.uv[0]) && finite(vertex.uv[1]);
}

bool normalizedTransform(const TenonRenderTransform& input,
                         TenonRenderTransform& output)
{
    if (!finite(input.position) || !finite(input.scale) ||
        !finite(input.rotation.x) || !finite(input.rotation.y) ||
        !finite(input.rotation.z) || !finite(input.rotation.w) ||
        input.scale.x == 0.0f || input.scale.y == 0.0f ||
        input.scale.z == 0.0f) {
        return false;
    }
    const double x = input.rotation.x;
    const double y = input.rotation.y;
    const double z = input.rotation.z;
    const double w = input.rotation.w;
    const double length = std::sqrt(x * x + y * y + z * z + w * w);
    if (!std::isfinite(length) || length == 0.0) {
        return false;
    }
    output = input;
    output.rotation = {static_cast<float>(x / length),
                       static_cast<float>(y / length),
                       static_cast<float>(z / length),
                       static_cast<float>(w / length)};
    return true;
}

bool validColor(TenonRenderVec3 color)
{
    return finite(color) && color.x >= 0.0f && color.x <= 1.0f &&
           color.y >= 0.0f && color.y <= 1.0f && color.z >= 0.0f &&
           color.z <= 1.0f;
}

} // namespace

bool GeometryLibraryState::initialize(
    const TenonRenderGeometryLibraryDesc& desc, std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderGeometryLibraryDesc)) {
        error = "invalid geometry library descriptor size";
        return false;
    }
    max_meshes_ = desc.max_meshes;
    max_instances_ = desc.max_instances;
    return true;
}

bool GeometryLibraryState::addMesh(const TenonRenderMeshDesc& desc,
                                   uint32_t& index, std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderMeshDesc) ||
        desc.vertices == nullptr || desc.indices == nullptr ||
        desc.vertex_count < 3 || desc.index_count == 0 ||
        desc.index_count % 3 != 0) {
        error = "invalid mesh descriptor";
        return false;
    }
    if (meshes_.size() >= max_meshes_) {
        error = "geometry mesh capacity exhausted";
        return false;
    }

    GeometryMesh mesh;
    mesh.vertices.reserve(desc.vertex_count);
    for (uint32_t i = 0; i < desc.vertex_count; ++i) {
        if (!validVertex(desc.vertices[i])) {
            error = "mesh contains a non-finite vertex attribute";
            return false;
        }
        mesh.vertices.push_back({desc.vertices[i]});
    }
    mesh.indices.assign(desc.indices, desc.indices + desc.index_count);
    const size_t triangle_count = desc.index_count / 3;
    for (size_t triangle = 0; triangle < triangle_count; ++triangle) {
        const size_t i = triangle * 3;
        const uint32_t a = mesh.indices[i];
        const uint32_t b = mesh.indices[i + 1];
        const uint32_t c = mesh.indices[i + 2];
        if (a >= desc.vertex_count || b >= desc.vertex_count ||
            c >= desc.vertex_count) {
            error = "mesh index is outside vertex range";
            return false;
        }
        if (!validTriangle(desc.vertices[a], desc.vertices[b],
                           desc.vertices[c])) {
            error = "mesh contains a degenerate triangle";
            return false;
        }
    }
    if (desc.debug_name != nullptr) {
        mesh.debug_name = desc.debug_name;
    }
    meshes_.push_back(std::move(mesh));
    index = static_cast<uint32_t>(meshes_.size() - 1);
    return true;
}

bool GeometryLibraryState::addPrimitive(TenonRenderPrimitive primitive,
                                        float size, uint32_t& index,
                                        std::string& error)
{
    if (meshes_.size() >= max_meshes_) {
        error = "geometry mesh capacity exhausted";
        return false;
    }
    GeometryMesh mesh;
    if (!makePrimitiveMesh(primitive, size, mesh, error)) {
        return false;
    }
    meshes_.push_back(std::move(mesh));
    index = static_cast<uint32_t>(meshes_.size() - 1);
    return true;
}

bool GeometryLibraryState::addInstance(const TenonRenderInstanceDesc& desc,
                                       uint32_t& index, std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderInstanceDesc) ||
        desc.mesh_index >= meshes_.size() || desc.visibility_mask > 0xFF ||
        !validColor(desc.base_color)) {
        error = "invalid geometry instance descriptor";
        return false;
    }
    if (instances_.size() >= max_instances_) {
        error = "geometry instance capacity exhausted";
        return false;
    }
    TenonRenderTransform transform{};
    if (!normalizedTransform(desc.transform, transform)) {
        error = "instance transform is non-finite, singular, or has zero quaternion";
        return false;
    }

    GeometryInstance instance;
    instance.transform = transform;
    instance.mesh_index = desc.mesh_index;
    instance.visibility_mask = desc.visibility_mask;
    instance.base_color = desc.base_color;
    instance.material_index = desc.material_index;
    if (desc.debug_name != nullptr) {
        instance.debug_name = desc.debug_name;
    }
    instances_.push_back(std::move(instance));
    index = static_cast<uint32_t>(instances_.size() - 1);
    return true;
}

bool GeometryLibraryState::updateInstance(
    uint32_t index, const TenonRenderTransform& transform, std::string& error)
{
    TenonRenderTransform normalized{};
    if (index >= instances_.size() ||
        !normalizedTransform(transform, normalized)) {
        error = "invalid geometry instance update";
        return false;
    }
    instances_[index].transform = normalized;
    return true;
}

bool GeometryLibraryState::setInstanceVisibility(uint32_t index,
                                                 uint32_t visibility_mask,
                                                 std::string& error)
{
    if (index >= instances_.size() || visibility_mask > 0xFFu) {
        error = "invalid geometry instance visibility";
        return false;
    }
    instances_[index].visibility_mask = visibility_mask;
    return true;
}

} // namespace tenon::render
