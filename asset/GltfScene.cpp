#include "asset/GltfScene.h"

#include <cstring>
#include <memory>
#include <string>
#include <utility>

#include "asset/GltfSceneBuild.h"
#include "cgltf.h"

namespace tenon::asset {
namespace {

const char* resultName(cgltf_result result)
{
    switch (result) {
    case cgltf_result_success:
        return "success";
    case cgltf_result_data_too_short:
        return "data too short";
    case cgltf_result_unknown_format:
        return "unknown format";
    case cgltf_result_invalid_json:
        return "invalid JSON";
    case cgltf_result_invalid_gltf:
        return "invalid glTF";
    case cgltf_result_invalid_options:
        return "invalid options";
    case cgltf_result_file_not_found:
        return "file not found";
    case cgltf_result_io_error:
        return "I/O error";
    case cgltf_result_out_of_memory:
        return "out of memory";
    case cgltf_result_legacy_gltf:
        return "legacy glTF version";
    case cgltf_result_max_enum:
        return "unknown error";
    }
    return "unknown error";
}

std::string meshPrimitiveLabel(cgltf_size mesh, cgltf_size primitive)
{
    return "mesh " + std::to_string(mesh) + " primitive " +
           std::to_string(primitive);
}

bool checkBuffers(const cgltf_data& data, std::string& error)
{
    for (cgltf_size i = 0; i < data.buffers_count; ++i) {
        if (data.buffers[i].data == nullptr) {
            error = "buffer " + std::to_string(i) + " has no loaded data";
            return false;
        }
    }
    return true;
}

bool isSupportedRequiredExtension(const char* name)
{
    return std::strcmp(name, "KHR_lights_punctual") == 0 ||
           std::strcmp(name, "KHR_mesh_quantization") == 0 ||
           std::strcmp(name, "KHR_materials_emissive_strength") == 0;
}

bool checkRequiredExtensions(const cgltf_data& data, std::string& error)
{
    for (cgltf_size i = 0; i < data.extensions_required_count; ++i) {
        const char* name = data.extensions_required[i];
        if (name != nullptr && !isSupportedRequiredExtension(name)) {
            error = std::string("required extension is unsupported: ") + name;
            return false;
        }
    }
    return true;
}

bool checkFeatures(const cgltf_data& data, std::string& error)
{
    for (cgltf_size i = 0; i < data.buffer_views_count; ++i) {
        if (data.buffer_views[i].has_meshopt_compression) {
            error = "buffer view " + std::to_string(i) +
                    " uses meshopt compression, which is unsupported";
            return false;
        }
    }

    for (cgltf_size i = 0; i < data.meshes_count; ++i) {
        const cgltf_mesh& mesh = data.meshes[i];
        for (cgltf_size j = 0; j < mesh.primitives_count; ++j) {
            const cgltf_primitive& primitive = mesh.primitives[j];
            if (primitive.type != cgltf_primitive_type_triangles) {
                error = meshPrimitiveLabel(i, j) +
                        " is not TRIANGLES; only TRIANGLES primitives are supported";
                return false;
            }
            if (primitive.has_draco_mesh_compression) {
                error = meshPrimitiveLabel(i, j) +
                        " uses Draco compression, which is unsupported";
                return false;
            }
        }
    }

    for (cgltf_size i = 0; i < data.nodes_count; ++i) {
        if (data.nodes[i].has_mesh_gpu_instancing) {
            error = "node " + std::to_string(i) +
                    " uses mesh GPU instancing, which is unsupported";
            return false;
        }
    }
    return true;
}

void copyStringList(char** values, cgltf_size count,
                    std::vector<std::string>& out)
{
    out.reserve(count);
    for (cgltf_size i = 0; i < count; ++i) {
        out.emplace_back(values[i] != nullptr ? values[i] : "");
    }
}

} // namespace

bool loadGltfFile(const std::string& path, GltfScene& scene, std::string& error)
{
    scene = GltfScene{};
    error.clear();
    if (path.empty()) {
        error = "glTF path is empty";
        return false;
    }

    cgltf_options options{};
    cgltf_data* parsed = nullptr;
    cgltf_result result = cgltf_parse_file(&options, path.c_str(), &parsed);
    if (result != cgltf_result_success || parsed == nullptr) {
        error = "failed to parse '" + path + "': " + resultName(result);
        return false;
    }
    std::unique_ptr<cgltf_data, decltype(&cgltf_free)> data(parsed, &cgltf_free);

    result = cgltf_load_buffers(&options, data.get(), path.c_str());
    if (result != cgltf_result_success) {
        error = "failed to load buffers in '" + path + "': " +
                resultName(result);
        return false;
    }
    if (!checkBuffers(*data, error) || !checkRequiredExtensions(*data, error) ||
        !checkFeatures(*data, error)) {
        return false;
    }

    result = cgltf_validate(data.get());
    if (result != cgltf_result_success) {
        error = "invalid glTF '" + path + "': " + resultName(result);
        return false;
    }

    GltfScene loaded;
    if (!detail::buildMaterials(*data, loaded, error) ||
        !detail::buildCameras(*data, loaded, error) ||
        !detail::buildLights(*data, loaded, error) ||
        !detail::buildNodes(*data, loaded, error) ||
        !detail::buildMeshes(*data, loaded, error)) {
        return false;
    }
    detail::buildRoots(*data, loaded);
    detail::copyExtensions(*data, loaded);
    scene = std::move(loaded);
    return true;
}

namespace detail {

void copyExtensions(const cgltf_data& data, GltfScene& scene)
{
    copyStringList(data.extensions_used, data.extensions_used_count,
                   scene.extensionsUsed);
    copyStringList(data.extensions_required, data.extensions_required_count,
                   scene.extensionsRequired);
}

} // namespace detail

} // namespace tenon::asset
