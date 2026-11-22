#include "asset/GltfScene.h"
#include "tests/GltfSceneTestFixtures.h"

#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <string>
#include <vector>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,  \
                         #condition);                                           \
            return 1;                                                          \
        }                                                                      \
    } while (0)

using namespace tenon::asset;
using namespace tenon::gltf_test;

namespace {

bool nearValue(float actual, float expected)
{
    return std::fabs(actual - expected) <= 1.0e-5f;
}

int testTriangle(const std::filesystem::path& directory)
{
    const std::vector<uint8_t> bin = makeTriangleBin();
    CHECK(bin.size() == 164);
    CHECK(writeFile(directory / "triangle.bin", bin.data(), bin.size()));
    CHECK(writeFile(directory / "triangle.gltf", kTriangleJson,
                    std::strlen(kTriangleJson)));

    GltfScene scene;
    std::string error;
    if (!loadGltfFile((directory / "triangle.gltf").string(), scene, error)) {
        std::fprintf(stderr, "triangle load failed: %s\n", error.c_str());
        return 1;
    }

    CHECK(scene.name == "main");
    CHECK(scene.rootNodes.size() == 1 && scene.rootNodes[0] == 0);
    CHECK(scene.nodes.size() == 4);
    const GltfNode& root = scene.nodes[0];
    CHECK(root.parent == -1 && root.children.size() == 3);
    CHECK(root.children[0] == 1 && root.children[1] == 2 &&
          root.children[2] == 3);
    CHECK(nearValue(root.translation.x, 1.0f) &&
          nearValue(root.translation.y, 2.0f) &&
          nearValue(root.translation.z, 3.0f));
    const GltfQuaternion& rotation = root.rotation;
    const float length = std::sqrt(rotation.x * rotation.x +
                                   rotation.y * rotation.y +
                                   rotation.z * rotation.z +
                                   rotation.w * rotation.w);
    CHECK(nearValue(length, 1.0f));
    CHECK(nearValue(root.localMatrix[12], 1.0f) &&
          nearValue(root.localMatrix[13], 2.0f) &&
          nearValue(root.localMatrix[14], 3.0f));
    CHECK(nearValue(root.localMatrix[0], 0.0f) &&
          nearValue(root.localMatrix[5], 2.0f) &&
          nearValue(root.localMatrix[10], 0.0f));
    CHECK(nearValue(root.localMatrix[2], -2.0f) &&
          nearValue(root.localMatrix[8], 2.0f));

    const GltfNode& meshNode = scene.nodes[1];
    CHECK(meshNode.parent == 0 && meshNode.matrixDefined &&
          meshNode.mesh == 0);
    CHECK(nearValue(meshNode.localMatrix[12], 4.0f) &&
          nearValue(meshNode.localMatrix[13], 5.0f) &&
          nearValue(meshNode.localMatrix[14], 6.0f));
    CHECK(scene.nodes[2].camera == 0);
    CHECK(scene.nodes[3].light == 2);

    CHECK(scene.meshes.size() == 1 && scene.meshes[0].name == "tri");
    const GltfMesh& mesh = scene.meshes[0];
    CHECK(mesh.primitives.size() == 4);
    const GltfPrimitive& first = mesh.primitives[0];
    CHECK(first.positions.size() == 3 && first.normals.size() == 3 &&
          first.texcoords.size() == 3);
    CHECK(isTriangle(first.indices));
    CHECK(nearValue(first.positions[1].x, 1.0f));
    CHECK(nearValue(first.normals[0].z, 1.0f));
    CHECK(nearValue(first.texcoords[1].x, 1.0f) &&
          nearValue(first.texcoords[2].y, 1.0f));
    CHECK(first.material == 0);
    CHECK(mesh.primitives[1].material == 1 &&
          mesh.primitives[1].normals.empty() &&
          isTriangle(mesh.primitives[1].indices));
    CHECK(mesh.primitives[2].material == -1 &&
          isTriangle(mesh.primitives[2].indices));
    CHECK(mesh.primitives[3].normals.empty() &&
          isTriangle(mesh.primitives[3].indices));
    CHECK(nearValue(mesh.primitives[3].positions[1].x, 1.0f));

    CHECK(scene.materials.size() == 2);
    const GltfMaterial& paint = scene.materials[0];
    CHECK(paint.name == "paint");
    CHECK(nearValue(paint.baseColor.x, 0.2f) &&
          nearValue(paint.baseColor.y, 0.4f) &&
          nearValue(paint.baseColor.z, 0.6f) &&
          nearValue(paint.baseColor.w, 0.8f));
    CHECK(nearValue(paint.metallic, 0.35f) &&
          nearValue(paint.roughness, 0.65f));
    CHECK(nearValue(paint.emissive.y, 0.2f));
    CHECK(paint.doubleSided &&
          paint.alphaMode == GltfAlphaMode::Mask &&
          nearValue(paint.alphaCutoff, 0.4f));
    CHECK(paint.baseColorTexture.texture == 0);
    const GltfMaterial& fallback = scene.materials[1];
    CHECK(nearValue(fallback.baseColor.w, 1.0f) &&
          nearValue(fallback.metallic, 1.0f) &&
          fallback.alphaMode == GltfAlphaMode::Opaque);

    CHECK(scene.cameras.size() == 2);
    CHECK(scene.cameras[0].type == GltfCameraType::Perspective);
    CHECK(scene.cameras[0].perspective.hasAspectRatio &&
          scene.cameras[0].perspective.hasZfar);
    CHECK(nearValue(scene.cameras[0].perspective.yfovRadians, 0.8f) &&
          nearValue(scene.cameras[0].perspective.aspectRatio, 1.5f) &&
          nearValue(scene.cameras[0].perspective.znear, 0.1f) &&
          nearValue(scene.cameras[0].perspective.zfar, 100.0f));
    CHECK(scene.cameras[1].type == GltfCameraType::Orthographic);
    CHECK(nearValue(scene.cameras[1].orthographic.xmag, 2.5f) &&
          nearValue(scene.cameras[1].orthographic.ymag, 1.5f) &&
          nearValue(scene.cameras[1].orthographic.zfar, 20.0f));

    CHECK(scene.lights.size() == 3);
    CHECK(scene.lights[0].type == GltfLightType::Directional &&
          nearValue(scene.lights[0].intensity, 3.0f));
    CHECK(scene.lights[1].type == GltfLightType::Point &&
          nearValue(scene.lights[1].range, 12.0f));
    CHECK(scene.lights[2].type == GltfLightType::Spot &&
          nearValue(scene.lights[2].innerConeAngle, 0.2f) &&
          nearValue(scene.lights[2].outerConeAngle, 0.6f) &&
          nearValue(scene.lights[2].range, 30.0f));
    CHECK(scene.images.size() == 1 &&
          scene.images[0].uri == "textures/albedo.png");
    CHECK(scene.textures.size() == 1 && scene.textures[0].image == 0);
    CHECK(scene.extensionsUsed.size() == 1 &&
          scene.extensionsUsed[0] == "KHR_lights_punctual");
    CHECK(scene.extensionsRequired.size() == 1 &&
          scene.extensionsRequired[0] == "KHR_lights_punctual");
    return 0;
}

int testGlb(const std::filesystem::path& directory)
{
    std::vector<uint8_t> bin;
    const float positions[3][3] = {
        {0.0f, 0.0f, 0.0f}, {2.0f, 0.0f, 0.0f}, {0.0f, 2.0f, 0.0f}};
    for (const auto& position : positions) {
        appendBytes(bin, position, 3);
    }
    const uint16_t indices[3] = {0, 1, 2};
    appendBytes(bin, indices, 3);

    const char* const json = R"json({"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"name":"glb-node","mesh":0}],"meshes":[{"name":"glb-tri","primitives":[{"attributes":{"POSITION":0},"indices":1}]}],"buffers":[{"byteLength":42}],"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":6}],"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"},{"bufferView":1,"componentType":5123,"count":3,"type":"SCALAR"}]})json";
    std::vector<uint8_t> jsonChunk(json, json + std::strlen(json));
    while (jsonChunk.size() % 4 != 0) {
        jsonChunk.push_back(' ');
    }
    std::vector<uint8_t> binChunk = bin;
    while (binChunk.size() % 4 != 0) {
        binChunk.push_back(0);
    }

    std::vector<uint8_t> glb;
    appendU32(glb, 0x46546C67u);
    appendU32(glb, 2);
    appendU32(glb, static_cast<uint32_t>(12 + 8 + jsonChunk.size() + 8 +
                                         binChunk.size()));
    appendU32(glb, static_cast<uint32_t>(jsonChunk.size()));
    appendU32(glb, 0x4E4F534Au);
    glb.insert(glb.end(), jsonChunk.begin(), jsonChunk.end());
    appendU32(glb, static_cast<uint32_t>(binChunk.size()));
    appendU32(glb, 0x004E4942u);
    glb.insert(glb.end(), binChunk.begin(), binChunk.end());
    CHECK(writeFile(directory / "minimal.glb", glb.data(), glb.size()));

    GltfScene scene;
    std::string error;
    if (!loadGltfFile((directory / "minimal.glb").string(), scene, error)) {
        std::fprintf(stderr, "glb load failed: %s\n", error.c_str());
        return 1;
    }
    CHECK(scene.nodes.size() == 1 && scene.nodes[0].name == "glb-node");
    CHECK(scene.meshes.size() == 1 &&
          scene.meshes[0].primitives.size() == 1);
    const GltfPrimitive& primitive = scene.meshes[0].primitives[0];
    CHECK(primitive.positions.size() == 3 &&
          nearValue(primitive.positions[1].x, 2.0f));
    CHECK(isTriangle(primitive.indices));
    return 0;
}

int testErrors(const std::filesystem::path& directory)
{
    const char broken[] = "{ this is not glTF";
    CHECK(writeFile(directory / "broken.gltf", broken, sizeof(broken) - 1));

    GltfScene scene;
    std::string error;
    CHECK(!loadGltfFile((directory / "broken.gltf").string(), scene, error));
    CHECK(!error.empty() && scene.nodes.empty() && scene.meshes.empty());

    const char* const lines = R"json({"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0},"mode":1}]}],"buffers":[{"uri":"triangle.bin","byteLength":164}],"bufferViews":[{"buffer":0,"byteOffset":16,"byteLength":84,"stride":28}],"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"}]})json";
    CHECK(writeFile(directory / "lines.gltf", lines, std::strlen(lines)));
    CHECK(!loadGltfFile((directory / "lines.gltf").string(), scene, error));
    CHECK(error.find("TRIANGLES") != std::string::npos);
    return 0;
}

} // namespace

int main()
{
    TempDirectory directory;
    CHECK(!directory.path.empty());
    CHECK(testTriangle(directory.path) == 0);
    CHECK(testGlb(directory.path) == 0);
    CHECK(testErrors(directory.path) == 0);
    std::puts("gltf scene tests passed");
    return 0;
}
