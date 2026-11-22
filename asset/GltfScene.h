#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace tenon::asset {

/** Right-handed vectors, +Y up, distances in scene units. */
struct GltfVec2 {
    float x = 0.0f;
    float y = 0.0f;
};

struct GltfVec3 {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
};

struct GltfVec4 {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
    float w = 1.0f;
};

/** glTF quaternion order is x, y, z, w. */
struct GltfQuaternion {
    float x = 0.0f;
    float y = 0.0f;
    float z = 0.0f;
    float w = 1.0f;
};

enum class GltfAlphaMode {
    Opaque,
    Mask,
    Blend,
};

enum class GltfCameraType {
    Perspective,
    Orthographic,
};

enum class GltfLightType {
    Directional,
    Point,
    Spot,
};

/** Texture slots keep only resource references; pixels are decoded later. */
struct GltfTextureRef {
    int32_t texture = -1;
    int32_t texCoord = 0;
    float scale = 1.0f;
};

struct GltfMaterial {
    std::string name;
    GltfVec4 baseColor{1.0f, 1.0f, 1.0f, 1.0f};
    float metallic = 1.0f;
    float roughness = 1.0f;
    GltfVec3 emissive;
    float emissiveStrength = 1.0f;
    bool doubleSided = false;
    GltfAlphaMode alphaMode = GltfAlphaMode::Opaque;
    float alphaCutoff = 0.5f;
    GltfTextureRef baseColorTexture;
    GltfTextureRef metallicRoughnessTexture;
    GltfTextureRef normalTexture;
    GltfTextureRef occlusionTexture;
    GltfTextureRef emissiveTexture;
};

/**
 * One glTF primitive with tightly packed arrays. Keeping primitives separate
 * preserves the natural BLAS and material boundaries of the source asset.
 */
struct GltfPrimitive {
    std::vector<GltfVec3> positions;
    std::vector<GltfVec3> normals;
    std::vector<GltfVec2> texcoords;
    std::vector<uint32_t> indices;
    int32_t material = -1;
};

struct GltfMesh {
    std::string name;
    std::vector<GltfPrimitive> primitives;
};

struct GltfNode {
    std::string name;
    GltfVec3 translation;
    GltfQuaternion rotation;
    GltfVec3 scale{1.0f, 1.0f, 1.0f};
    /** Column-major matrix; normalized TRS is used when matrixDefined is false. */
    std::array<float, 16> localMatrix{};
    bool matrixDefined = false;
    int32_t parent = -1;
    std::vector<uint32_t> children;
    int32_t mesh = -1;
    int32_t camera = -1;
    int32_t light = -1;
};

struct GltfPerspectiveCamera {
    bool hasAspectRatio = false;
    float aspectRatio = 0.0f;
    float yfovRadians = 0.0f;
    bool hasZfar = false;
    float zfar = 0.0f;
    float znear = 0.0f;
};

struct GltfOrthographicCamera {
    float xmag = 1.0f;
    float ymag = 1.0f;
    float znear = 0.0f;
    float zfar = 0.0f;
};

struct GltfCamera {
    std::string name;
    GltfCameraType type = GltfCameraType::Perspective;
    GltfPerspectiveCamera perspective;
    GltfOrthographicCamera orthographic;
};

struct GltfLight {
    std::string name;
    GltfLightType type = GltfLightType::Directional;
    GltfVec3 color{1.0f, 1.0f, 1.0f};
    float intensity = 1.0f;
    /** Zero means unlimited range. */
    float range = 0.0f;
    float innerConeAngle = 0.0f;
    /** Spot outer cone in radians; zero for non-spot lights. */
    float outerConeAngle = 0.0f;
};

struct GltfImage {
    std::string name;
    std::string uri;
    std::string mimeType;
    int32_t bufferView = -1;
};

struct GltfSampler {
    std::string name;
    int32_t magFilter = 0;
    int32_t minFilter = 0;
    int32_t wrapS = 0;
    int32_t wrapT = 0;
};

struct GltfTexture {
    std::string name;
    int32_t image = -1;
    int32_t sampler = -1;
};

struct GltfScene {
    std::string name;
    std::vector<uint32_t> rootNodes;
    std::vector<GltfNode> nodes;
    std::vector<GltfMesh> meshes;
    std::vector<GltfMaterial> materials;
    std::vector<GltfCamera> cameras;
    std::vector<GltfLight> lights;
    std::vector<GltfImage> images;
    std::vector<GltfSampler> samplers;
    std::vector<GltfTexture> textures;
    std::vector<std::string> extensionsUsed;
    std::vector<std::string> extensionsRequired;
};

/**
 * Loads a .gltf or .glb file. The output only owns plain values, so no cgltf
 * allocation survives the call. On failure scene is empty and error explains
 * the rejected feature or malformed input.
 */
bool loadGltfFile(const std::string& path, GltfScene& scene, std::string& error);

} // namespace tenon::asset
