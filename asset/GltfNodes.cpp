#include "asset/GltfSceneBuild.h"

#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

#include "cgltf.h"

namespace tenon::asset::detail {
namespace {

template <typename T>
int32_t indexOf(const T* pointer, const T* base, cgltf_size count)
{
    if (pointer == nullptr) {
        return -1;
    }
    const std::ptrdiff_t index = pointer - base;
    if (index < 0 || static_cast<cgltf_size>(index) >= count) {
        return -1;
    }
    return static_cast<int32_t>(index);
}

GltfQuaternion normalizeQuaternion(const GltfQuaternion& rotation)
{
    const float lengthSquared = rotation.x * rotation.x +
                                rotation.y * rotation.y +
                                rotation.z * rotation.z +
                                rotation.w * rotation.w;
    if (lengthSquared <= 1.0e-20f) {
        return GltfQuaternion{};
    }
    const float inverseLength = 1.0f / std::sqrt(lengthSquared);
    return {rotation.x * inverseLength, rotation.y * inverseLength,
            rotation.z * inverseLength, rotation.w * inverseLength};
}

void composeLocalMatrix(const GltfNode& node, std::array<float, 16>& matrix)
{
    const float x = node.rotation.x;
    const float y = node.rotation.y;
    const float z = node.rotation.z;
    const float w = node.rotation.w;
    const float xx = x * x;
    const float yy = y * y;
    const float zz = z * z;
    const float xy = x * y;
    const float xz = x * z;
    const float yz = y * z;
    const float wx = w * x;
    const float wy = w * y;
    const float wz = w * z;
    const float sx = node.scale.x;
    const float sy = node.scale.y;
    const float sz = node.scale.z;

    matrix[0] = (1.0f - 2.0f * (yy + zz)) * sx;
    matrix[1] = 2.0f * (xy + wz) * sx;
    matrix[2] = 2.0f * (xz - wy) * sx;
    matrix[3] = 0.0f;
    matrix[4] = 2.0f * (xy - wz) * sy;
    matrix[5] = (1.0f - 2.0f * (xx + zz)) * sy;
    matrix[6] = 2.0f * (yz + wx) * sy;
    matrix[7] = 0.0f;
    matrix[8] = 2.0f * (xz + wy) * sz;
    matrix[9] = 2.0f * (yz - wx) * sz;
    matrix[10] = (1.0f - 2.0f * (xx + yy)) * sz;
    matrix[11] = 0.0f;
    matrix[12] = node.translation.x;
    matrix[13] = node.translation.y;
    matrix[14] = node.translation.z;
    matrix[15] = 1.0f;
}

bool validateNodeGraph(const std::vector<GltfNode>& nodes, std::string& error)
{
    std::vector<uint8_t> state(nodes.size(), 0);
    for (std::size_t i = 0; i < nodes.size(); ++i) {
        int32_t current = static_cast<int32_t>(i);
        while (current >= 0 &&
               state[static_cast<std::size_t>(current)] == 0) {
            state[static_cast<std::size_t>(current)] = 1;
            current = nodes[static_cast<std::size_t>(current)].parent;
        }
        if (current >= 0 &&
            state[static_cast<std::size_t>(current)] == 1) {
            error = "node hierarchy contains a cycle";
            return false;
        }
        current = static_cast<int32_t>(i);
        while (current >= 0 &&
               state[static_cast<std::size_t>(current)] == 1) {
            state[static_cast<std::size_t>(current)] = 2;
            current = nodes[static_cast<std::size_t>(current)].parent;
        }
    }
    return true;
}

} // namespace

bool buildCameras(const cgltf_data& data, GltfScene& scene, std::string& error)
{
    scene.cameras.resize(static_cast<std::size_t>(data.cameras_count));
    for (cgltf_size i = 0; i < data.cameras_count; ++i) {
        const cgltf_camera& source = data.cameras[i];
        GltfCamera& camera = scene.cameras[static_cast<std::size_t>(i)];
        camera.name = source.name != nullptr ? source.name : "";
        switch (source.type) {
        case cgltf_camera_type_perspective:
            camera.type = GltfCameraType::Perspective;
            camera.perspective.hasAspectRatio =
                source.data.perspective.has_aspect_ratio != 0;
            camera.perspective.aspectRatio =
                source.data.perspective.aspect_ratio;
            camera.perspective.yfovRadians = source.data.perspective.yfov;
            camera.perspective.hasZfar =
                source.data.perspective.has_zfar != 0;
            camera.perspective.zfar = source.data.perspective.zfar;
            camera.perspective.znear = source.data.perspective.znear;
            break;
        case cgltf_camera_type_orthographic:
            camera.type = GltfCameraType::Orthographic;
            camera.orthographic.xmag = source.data.orthographic.xmag;
            camera.orthographic.ymag = source.data.orthographic.ymag;
            camera.orthographic.znear = source.data.orthographic.znear;
            camera.orthographic.zfar = source.data.orthographic.zfar;
            break;
        case cgltf_camera_type_invalid:
        case cgltf_camera_type_max_enum:
            error = "camera " + std::to_string(i) +
                    " has an unsupported type";
            return false;
        }
    }
    return true;
}

bool buildLights(const cgltf_data& data, GltfScene& scene, std::string& error)
{
    scene.lights.resize(static_cast<std::size_t>(data.lights_count));
    for (cgltf_size i = 0; i < data.lights_count; ++i) {
        const cgltf_light& source = data.lights[i];
        GltfLight& light = scene.lights[static_cast<std::size_t>(i)];
        light.name = source.name != nullptr ? source.name : "";
        switch (source.type) {
        case cgltf_light_type_directional:
            light.type = GltfLightType::Directional;
            break;
        case cgltf_light_type_point:
            light.type = GltfLightType::Point;
            break;
        case cgltf_light_type_spot:
            light.type = GltfLightType::Spot;
            light.innerConeAngle = source.spot_inner_cone_angle;
            light.outerConeAngle = source.spot_outer_cone_angle;
            if (light.outerConeAngle < light.innerConeAngle) {
                error = "light " + std::to_string(i) +
                        " has an outer cone angle below its inner angle";
                return false;
            }
            break;
        case cgltf_light_type_invalid:
        case cgltf_light_type_max_enum:
            error = "light " + std::to_string(i) +
                    " has an unsupported type";
            return false;
        }
        light.color = {source.color[0], source.color[1], source.color[2]};
        light.intensity = source.intensity;
        light.range = source.range;
    }
    return true;
}

bool buildNodes(const cgltf_data& data, GltfScene& scene, std::string& error)
{
    scene.nodes.resize(static_cast<std::size_t>(data.nodes_count));
    for (cgltf_size i = 0; i < data.nodes_count; ++i) {
        const cgltf_node& source = data.nodes[i];
        GltfNode& node = scene.nodes[static_cast<std::size_t>(i)];
        node.name = source.name != nullptr ? source.name : "";
        node.translation = {source.translation[0], source.translation[1],
                            source.translation[2]};
        node.rotation = normalizeQuaternion(
            {source.rotation[0], source.rotation[1], source.rotation[2],
             source.rotation[3]});
        node.scale = {source.scale[0], source.scale[1], source.scale[2]};

        if (source.has_matrix) {
            node.matrixDefined = true;
            for (std::size_t k = 0; k < node.localMatrix.size(); ++k) {
                node.localMatrix[k] = source.matrix[k];
            }
        } else {
            composeLocalMatrix(node, node.localMatrix);
        }

        node.parent = indexOf(source.parent, data.nodes, data.nodes_count);
        if (source.parent != nullptr && node.parent < 0) {
            error = "node " + std::to_string(i) +
                    " has an out-of-range parent";
            return false;
        }

        node.children.reserve(
            static_cast<std::size_t>(source.children_count));
        for (cgltf_size j = 0; j < source.children_count; ++j) {
            const int32_t child =
                indexOf(source.children[j], data.nodes, data.nodes_count);
            if (child < 0) {
                error = "node " + std::to_string(i) +
                        " has an out-of-range child";
                return false;
            }
            node.children.push_back(static_cast<uint32_t>(child));
        }

        node.mesh = indexOf(source.mesh, data.meshes, data.meshes_count);
        node.camera =
            indexOf(source.camera, data.cameras, data.cameras_count);
        node.light = indexOf(source.light, data.lights, data.lights_count);
        if ((source.mesh != nullptr && node.mesh < 0) ||
            (source.camera != nullptr && node.camera < 0) ||
            (source.light != nullptr && node.light < 0)) {
            error = "node " + std::to_string(i) +
                    " references missing scene data";
            return false;
        }
    }
    return validateNodeGraph(scene.nodes, error);
}

void buildRoots(const cgltf_data& data, GltfScene& scene)
{
    const cgltf_scene* active = data.scene;
    if (active == nullptr && data.scenes_count > 0) {
        active = &data.scenes[0];
    }
    if (active != nullptr) {
        scene.name = active->name != nullptr ? active->name : "";
        scene.rootNodes.reserve(
            static_cast<std::size_t>(active->nodes_count));
        for (cgltf_size i = 0; i < active->nodes_count; ++i) {
            scene.rootNodes.push_back(static_cast<uint32_t>(
                active->nodes[i] - data.nodes));
        }
        return;
    }
    for (cgltf_size i = 0; i < data.nodes_count; ++i) {
        if (data.nodes[i].parent == nullptr) {
            scene.rootNodes.push_back(static_cast<uint32_t>(i));
        }
    }
}

} // namespace tenon::asset::detail
