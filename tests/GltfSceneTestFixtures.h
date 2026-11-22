#pragma once

#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <system_error>
#include <vector>

namespace tenon::gltf_test {

inline bool writeFile(const std::filesystem::path& path, const void* data,
                      std::size_t size)
{
    std::ofstream output(path, std::ios::binary | std::ios::trunc);
    output.write(static_cast<const char*>(data),
                 static_cast<std::streamsize>(size));
    return output.good();
}

template <typename T>
void appendBytes(std::vector<uint8_t>& out, const T* values, std::size_t count)
{
    const auto* first = reinterpret_cast<const uint8_t*>(values);
    out.insert(out.end(), first, first + sizeof(T) * count);
}

inline void appendU32(std::vector<uint8_t>& out, uint32_t value)
{
    appendBytes(out, &value, 1);
}

inline bool isTriangle(const std::vector<uint32_t>& indices)
{
    return indices.size() == 3 && indices[0] == 0 && indices[1] == 1 &&
           indices[2] == 2;
}

struct TempDirectory {
    std::filesystem::path path;

    TempDirectory()
    {
        const auto stamp = std::chrono::steady_clock::now()
                               .time_since_epoch()
                               .count();
        path = std::filesystem::temp_directory_path() /
               ("tenon_gltf_" + std::to_string(stamp));
        std::filesystem::create_directories(path);
    }

    ~TempDirectory()
    {
        std::error_code ignored;
        std::filesystem::remove_all(path, ignored);
    }
};

inline std::vector<uint8_t> makeTriangleBin()
{
    std::vector<uint8_t> bin(16, 0);
    const float positions[3][3] = {
        {0.0f, 0.0f, 0.0f}, {1.0f, 0.0f, 0.0f}, {0.0f, 1.0f, 0.0f}};
    const float normals[3][3] = {
        {0.0f, 0.0f, 1.0f}, {0.0f, 0.0f, 1.0f}, {0.0f, 0.0f, 1.0f}};
    const uint16_t uvs[3][2] = {{0, 0}, {65535, 0}, {0, 65535}};
    for (int i = 0; i < 3; ++i) {
        appendBytes(bin, positions[i], 3);
        appendBytes(bin, normals[i], 3);
        appendBytes(bin, uvs[i], 2);
    }
    const uint16_t indices16[3] = {0, 1, 2};
    const uint8_t indices8[3] = {0, 1, 2};
    appendBytes(bin, indices16, 3);
    appendBytes(bin, indices8, 3);
    bin.resize(112, 0);
    const uint32_t indices32[3] = {0, 1, 2};
    const uint8_t sparseIndices[3] = {0, 1, 2};
    appendBytes(bin, indices32, 3);
    appendBytes(bin, sparseIndices, 3);
    bin.resize(128, 0);
    const float sparsePositions[3][3] = {
        {0.0f, 0.0f, 0.0f}, {1.0f, 0.0f, 0.0f}, {0.0f, 1.0f, 0.0f}};
    for (const auto& position : sparsePositions) {
        appendBytes(bin, position, 3);
    }
    return bin;
}

inline const char* const kTriangleJson = R"json(
{
  "asset": {"version": "2.0", "generator": "tenon-test"},
  "extensionsUsed": ["KHR_lights_punctual"],
  "extensionsRequired": ["KHR_lights_punctual"],
  "scene": 0,
  "scenes": [{"name": "main", "nodes": [0]}],
  "nodes": [
    {"name": "root", "translation": [1, 2, 3], "rotation": [0, 1.0606602, 0, 1.0606602], "scale": [2, 2, 2], "children": [1, 2, 3]},
    {"name": "mesh-node", "mesh": 0, "matrix": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4, 5, 6, 1]},
    {"name": "camera-node", "camera": 0},
    {"name": "light-node", "translation": [0, 3, 0], "extensions": {"KHR_lights_punctual": {"light": 2}}}
  ],
  "meshes": [{"name": "tri", "primitives": [
    {"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0},
    {"attributes": {"POSITION": 0}, "indices": 4, "material": 1},
    {"attributes": {"POSITION": 0}, "indices": 5},
    {"attributes": {"POSITION": 6}}
  ]}],
  "materials": [
    {"name": "paint", "pbrMetallicRoughness": {"baseColorFactor": [0.2, 0.4, 0.6, 0.8], "metallicFactor": 0.35, "roughnessFactor": 0.65, "baseColorTexture": {"index": 0}}, "emissiveFactor": [0.1, 0.2, 0.3], "doubleSided": true, "alphaMode": "MASK", "alphaCutoff": 0.4},
    {"name": "default"}
  ],
  "cameras": [
    {"name": "persp", "type": "perspective", "perspective": {"yfov": 0.8, "aspectRatio": 1.5, "znear": 0.1, "zfar": 100}},
    {"name": "ortho", "type": "orthographic", "orthographic": {"xmag": 2.5, "ymag": 1.5, "znear": 0.5, "zfar": 20}}
  ],
  "extensions": {"KHR_lights_punctual": {"lights": [
    {"name": "sun", "type": "directional", "color": [1, 0.9, 0.8], "intensity": 3},
    {"name": "bulb", "type": "point", "color": [1, 0.5, 0.25], "intensity": 40, "range": 12},
    {"name": "spot", "type": "spot", "color": [0.5, 0.7, 1], "intensity": 8, "range": 30, "spot": {"innerConeAngle": 0.2, "outerConeAngle": 0.6}}
  ]}},
  "images": [{"name": "albedo", "uri": "textures/albedo.png"}],
  "textures": [{"name": "albedo", "source": 0}],
  "buffers": [{"uri": "triangle.bin", "byteLength": 164}],
  "bufferViews": [
    {"buffer": 0, "byteOffset": 16, "byteLength": 84, "byteStride": 28},
    {"buffer": 0, "byteOffset": 100, "byteLength": 6},
    {"buffer": 0, "byteOffset": 106, "byteLength": 3},
    {"buffer": 0, "byteOffset": 112, "byteLength": 12},
    {"buffer": 0, "byteOffset": 124, "byteLength": 3},
    {"buffer": 0, "byteOffset": 128, "byteLength": 36}
  ],
  "accessors": [
    {"bufferView": 0, "byteOffset": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0, 0, 0], "max": [1, 1, 0]},
    {"bufferView": 0, "byteOffset": 12, "componentType": 5126, "count": 3, "type": "VEC3"},
    {"bufferView": 0, "byteOffset": 24, "componentType": 5123, "normalized": true, "count": 3, "type": "VEC2"},
    {"bufferView": 1, "componentType": 5123, "count": 3, "type": "SCALAR"},
    {"bufferView": 2, "componentType": 5121, "count": 3, "type": "SCALAR"},
    {"bufferView": 3, "componentType": 5125, "count": 3, "type": "SCALAR"},
    {"componentType": 5126, "count": 3, "type": "VEC3", "sparse": {"count": 3, "indices": {"bufferView": 4, "componentType": 5121}, "values": {"bufferView": 5}}}
  ]
}
)json";

} // namespace tenon::gltf_test
