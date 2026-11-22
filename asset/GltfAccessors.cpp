#include "asset/GltfSceneBuild.h"

#include <cstddef>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>

#include "cgltf.h"

namespace tenon::asset::detail {
namespace {

std::string primitiveLabel(cgltf_size mesh, cgltf_size primitive)
{
    return "mesh " + std::to_string(mesh) + " primitive " +
           std::to_string(primitive);
}

bool validateAttribute(const cgltf_accessor* accessor, cgltf_type type,
                       const char* semantic, std::string& error)
{
    if (accessor == nullptr) {
        error = std::string(semantic) + ": accessor is missing";
        return false;
    }
    if (accessor->count == 0) {
        error = std::string(semantic) + ": accessor has no elements";
        return false;
    }
    if (accessor->type != type) {
        error = std::string(semantic) + ": accessor has the wrong type";
        return false;
    }

    const bool isFloat = accessor->component_type == cgltf_component_type_r_32f;
    const bool isInteger =
        accessor->component_type == cgltf_component_type_r_8 ||
        accessor->component_type == cgltf_component_type_r_8u ||
        accessor->component_type == cgltf_component_type_r_16 ||
        accessor->component_type == cgltf_component_type_r_16u;
    if (!isFloat && !isInteger) {
        error = std::string(semantic) + ": unsupported component type " +
                std::to_string(static_cast<int>(accessor->component_type));
        return false;
    }

    if (accessor->is_sparse) {
        const cgltf_size elementSize =
            cgltf_calc_size(accessor->type, accessor->component_type);
        if (accessor->stride != elementSize ||
            accessor->sparse.indices_buffer_view == nullptr ||
            accessor->sparse.values_buffer_view == nullptr ||
            accessor->sparse.indices_buffer_view->stride != 0 ||
            accessor->sparse.values_buffer_view->stride != 0) {
            error = std::string(semantic) +
                    ": sparse accessor must use tightly packed data";
            return false;
        }
    }
    return true;
}

void assignVector(GltfVec2& target, const float* source)
{
    target.x = source[0];
    target.y = source[1];
}

void assignVector(GltfVec3& target, const float* source)
{
    target.x = source[0];
    target.y = source[1];
    target.z = source[2];
}

template <typename Vector, std::size_t Components>
bool readAttribute(const cgltf_accessor* accessor, cgltf_type type,
                   const char* semantic, std::vector<float>& scratch,
                   std::vector<Vector>& out, std::string& error)
{
    if (!validateAttribute(accessor, type, semantic, error)) {
        return false;
    }
    const std::size_t count = static_cast<std::size_t>(accessor->count);
    if (count > std::numeric_limits<std::size_t>::max() / Components) {
        error = std::string(semantic) + ": element count is too large";
        return false;
    }

    const std::size_t floatCount = count * Components;
    scratch.resize(floatCount);
    const cgltf_size written =
        cgltf_accessor_unpack_floats(accessor, scratch.data(), floatCount);
    if (written != floatCount) {
        error = std::string(semantic) + ": accessor data cannot be decoded";
        return false;
    }

    out.resize(count);
    for (std::size_t i = 0; i < count; ++i) {
        assignVector(out[i], scratch.data() + i * Components);
    }
    return true;
}

template <typename Vector, std::size_t Components>
bool readPrimitiveAttribute(const cgltf_accessor* accessor, cgltf_type type,
                            const char* semantic, const std::string& label,
                            std::vector<float>& scratch,
                            std::vector<Vector>& out, std::string& error)
{
    std::string detail;
    if (!readAttribute<Vector, Components>(accessor, type, semantic, scratch,
                                           out, detail)) {
        error = label + ": " + detail;
        return false;
    }
    return true;
}

bool readIndices(const cgltf_accessor* accessor, cgltf_size vertexCount,
                 const std::string& label, std::vector<uint32_t>& out,
                 std::string& error)
{
    if (vertexCount > std::numeric_limits<uint32_t>::max()) {
        error = label + ": too many vertices for 32-bit indices";
        return false;
    }

    if (accessor == nullptr) {
        if (vertexCount % 3 != 0) {
            error = label + ": vertex count is not a multiple of 3";
            return false;
        }
        out.resize(static_cast<std::size_t>(vertexCount));
        for (std::size_t i = 0; i < out.size(); ++i) {
            out[i] = static_cast<uint32_t>(i);
        }
        return true;
    }

    if (accessor->is_sparse) {
        error = label + ": sparse index accessors are unsupported";
        return false;
    }
    if (accessor->type != cgltf_type_scalar) {
        error = label + ": index accessor must be SCALAR";
        return false;
    }
    if (accessor->normalized) {
        error = label + ": index accessor must not be normalized";
        return false;
    }
    switch (accessor->component_type) {
    case cgltf_component_type_r_8u:
    case cgltf_component_type_r_16u:
    case cgltf_component_type_r_32u:
        break;
    default:
        error = label + ": index component type must be UNSIGNED_BYTE, "
                        "UNSIGNED_SHORT or UNSIGNED_INT";
        return false;
    }

    const cgltf_size componentSize =
        cgltf_component_size(accessor->component_type);
    if (accessor->stride != componentSize) {
        error = label + ": interleaved index accessors are unsupported";
        return false;
    }
    if (accessor->count == 0) {
        error = label + ": index accessor has no elements";
        return false;
    }
    if (accessor->count % 3 != 0) {
        error = label + ": index count is not a multiple of 3";
        return false;
    }

    out.resize(static_cast<std::size_t>(accessor->count));
    const cgltf_size written = cgltf_accessor_unpack_indices(
        accessor, out.data(), sizeof(uint32_t), accessor->count);
    if (written != accessor->count) {
        error = label + ": index data cannot be decoded";
        return false;
    }
    for (uint32_t index : out) {
        if (static_cast<cgltf_size>(index) >= vertexCount) {
            error = label + ": index " + std::to_string(index) +
                    " exceeds the vertex count";
            return false;
        }
    }
    return true;
}

bool buildPrimitive(const cgltf_data& data, const cgltf_primitive& primitive,
                    cgltf_size meshIndex, cgltf_size primitiveIndex,
                    std::vector<float>& scratch, GltfPrimitive& out,
                    std::string& error)
{
    const std::string label = primitiveLabel(meshIndex, primitiveIndex);
    if (primitive.type != cgltf_primitive_type_triangles) {
        error = label + " is not TRIANGLES";
        return false;
    }
    if (primitive.has_draco_mesh_compression) {
        error = label + " uses Draco compression, which is unsupported";
        return false;
    }

    const cgltf_accessor* positions = cgltf_find_accessor(
        &primitive, cgltf_attribute_type_position, 0);
    const cgltf_accessor* normals = cgltf_find_accessor(
        &primitive, cgltf_attribute_type_normal, 0);
    const cgltf_accessor* texcoords = cgltf_find_accessor(
        &primitive, cgltf_attribute_type_texcoord, 0);

    if (!readPrimitiveAttribute<GltfVec3, 3>(
            positions, cgltf_type_vec3, "POSITION", label, scratch,
            out.positions, error)) {
        return false;
    }
    if (normals != nullptr) {
        if (!readPrimitiveAttribute<GltfVec3, 3>(
                normals, cgltf_type_vec3, "NORMAL", label, scratch,
                out.normals, error)) {
            return false;
        }
        if (out.normals.size() != out.positions.size()) {
            error = label + ": NORMAL count differs from POSITION count";
            return false;
        }
    }
    if (texcoords != nullptr) {
        if (!readPrimitiveAttribute<GltfVec2, 2>(
                texcoords, cgltf_type_vec2, "TEXCOORD_0", label, scratch,
                out.texcoords, error)) {
            return false;
        }
        if (out.texcoords.size() != out.positions.size()) {
            error = label + ": TEXCOORD_0 count differs from POSITION count";
            return false;
        }
    }

    if (!readIndices(primitive.indices, out.positions.size(), label,
                     out.indices, error)) {
        return false;
    }

    if (primitive.material != nullptr) {
        const std::ptrdiff_t materialIndex =
            primitive.material - data.materials;
        if (materialIndex < 0 ||
            static_cast<cgltf_size>(materialIndex) >= data.materials_count) {
            error = label + ": material index is out of range";
            return false;
        }
        out.material = static_cast<int32_t>(materialIndex);
    }
    return true;
}

} // namespace

bool buildMeshes(const cgltf_data& data, GltfScene& scene, std::string& error)
{
    std::vector<float> scratch;
    scene.meshes.resize(static_cast<std::size_t>(data.meshes_count));
    for (cgltf_size i = 0; i < data.meshes_count; ++i) {
        const cgltf_mesh& source = data.meshes[i];
        GltfMesh& mesh = scene.meshes[static_cast<std::size_t>(i)];
        mesh.name = source.name != nullptr ? source.name : "";
        if (source.primitives_count == 0) {
            error = "mesh " + std::to_string(i) + " has no primitives";
            return false;
        }
        mesh.primitives.resize(
            static_cast<std::size_t>(source.primitives_count));
        for (cgltf_size j = 0; j < source.primitives_count; ++j) {
            if (!buildPrimitive(
                    data, source.primitives[j], i, j, scratch,
                    mesh.primitives[static_cast<std::size_t>(j)], error)) {
                return false;
            }
        }
    }
    return true;
}

} // namespace tenon::asset::detail
