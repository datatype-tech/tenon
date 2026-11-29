#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "render/RenderMath.h"
#include "tenon/render/RenderMaterial.h"

namespace tenon::render {

struct Material {
    Vec3 baseColor{0.8f, 0.8f, 0.8f};
    Vec3 emissive{};
    float metallic = 0.0f;
    float roughness = 0.5f;
    float ior = 1.5f;
    float transmission = 0.0f;
    bool doubleSided = false;
    uint32_t surface = 0;
    float surfaceScale = 1.0f;
    std::string debugName;
};

bool validateMaterial(const TenonRenderMaterialDesc& desc, Material& material,
                      std::string& error);

class MaterialLibraryState {
public:
    bool initialize(const TenonRenderMaterialLibraryDesc& desc,
                    std::string& error);
    bool add(const TenonRenderMaterialDesc& desc, uint32_t& index,
             std::string& error);
    bool update(uint32_t index, const TenonRenderMaterialDesc& desc,
                std::string& error);
    bool get(uint32_t index, TenonRenderMaterialDesc& desc,
             std::string& error) const;

    const std::vector<Material>& materials() const noexcept
    {
        return materials_;
    }

private:
    uint32_t maxMaterials_ = 0;
    std::vector<Material> materials_;
};

} // namespace tenon::render
