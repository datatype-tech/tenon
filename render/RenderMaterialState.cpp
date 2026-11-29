#include "render/RenderMaterialState.h"

#include <algorithm>
#include <cmath>
#include <utility>

namespace tenon::render {
namespace {

bool unitRange(float value)
{
    return std::isfinite(value) && value >= 0.0f && value <= 1.0f;
}

bool colorRange(Vec3 value, float maximum)
{
    return finite(value) && value.x >= 0.0f && value.y >= 0.0f &&
           value.z >= 0.0f && value.x <= maximum && value.y <= maximum &&
           value.z <= maximum;
}

} // namespace

bool validateMaterial(const TenonRenderMaterialDesc& desc, Material& material,
                      std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderMaterialDesc) ||
        !colorRange(desc.base_color, 1.0f) ||
        !colorRange(desc.emissive, 1.0e6f) || !unitRange(desc.metallic) ||
        !unitRange(desc.roughness) || !unitRange(desc.transmission) ||
        !std::isfinite(desc.ior) || desc.ior < 1.0f || desc.ior > 4.0f ||
        (desc.double_sided != 0 && desc.double_sided != 1) ||
        desc.surface > 4 || !std::isfinite(desc.surface_scale) ||
        desc.surface_scale < 0.0f) {
        error = "invalid PBR material descriptor";
        return false;
    }
    material.baseColor = desc.base_color;
    material.emissive = desc.emissive;
    material.metallic = desc.metallic;
    material.roughness = std::max(desc.roughness, 0.02f);
    material.ior = desc.ior;
    material.transmission = desc.transmission;
    material.doubleSided = desc.double_sided != 0;
    material.surface = desc.surface;
    material.surfaceScale = desc.surface_scale > 0.0f ? desc.surface_scale : 1.0f;
    material.debugName = desc.debug_name != nullptr ? desc.debug_name : "";
    return true;
}

bool MaterialLibraryState::initialize(
    const TenonRenderMaterialLibraryDesc& desc, std::string& error)
{
    if (desc.struct_size != sizeof(TenonRenderMaterialLibraryDesc) ||
        desc.max_materials == 0) {
        error = "invalid material library descriptor";
        return false;
    }
    maxMaterials_ = desc.max_materials;
    return true;
}

bool MaterialLibraryState::add(const TenonRenderMaterialDesc& desc,
                               uint32_t& index, std::string& error)
{
    if (materials_.size() >= maxMaterials_) {
        error = "material capacity exhausted";
        return false;
    }
    Material material;
    if (!validateMaterial(desc, material, error)) {
        return false;
    }
    materials_.push_back(std::move(material));
    index = static_cast<uint32_t>(materials_.size() - 1);
    return true;
}

bool MaterialLibraryState::update(uint32_t index,
                                  const TenonRenderMaterialDesc& desc,
                                  std::string& error)
{
    Material material;
    if (index >= materials_.size() ||
        !validateMaterial(desc, material, error)) {
        if (index >= materials_.size()) {
            error = "material index is out of range";
        }
        return false;
    }
    materials_[index] = std::move(material);
    return true;
}

bool MaterialLibraryState::get(uint32_t index, TenonRenderMaterialDesc& desc,
                               std::string& error) const
{
    if (index >= materials_.size()) {
        error = "material index is out of range";
        return false;
    }
    const Material& material = materials_[index];
    desc.struct_size = sizeof(TenonRenderMaterialDesc);
    desc.base_color = material.baseColor;
    desc.emissive = material.emissive;
    desc.metallic = material.metallic;
    desc.roughness = material.roughness;
    desc.ior = material.ior;
    desc.transmission = material.transmission;
    desc.double_sided = material.doubleSided ? 1u : 0u;
    desc.debug_name = nullptr;
    return true;
}

} // namespace tenon::render
