#pragma once

#include <string>

#include "asset/GltfScene.h"

struct cgltf_data;

namespace tenon::asset::detail {

bool buildMaterials(const cgltf_data& data, GltfScene& scene,
                    std::string& error);
bool buildCameras(const cgltf_data& data, GltfScene& scene,
                  std::string& error);
bool buildLights(const cgltf_data& data, GltfScene& scene,
                 std::string& error);
bool buildNodes(const cgltf_data& data, GltfScene& scene,
                std::string& error);
bool buildMeshes(const cgltf_data& data, GltfScene& scene,
                 std::string& error);
void buildRoots(const cgltf_data& data, GltfScene& scene);
void copyExtensions(const cgltf_data& data, GltfScene& scene);

} // namespace tenon::asset::detail
