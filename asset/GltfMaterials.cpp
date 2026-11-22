#include "asset/GltfSceneBuild.h"

#include <cstddef>
#include <cstdint>
#include <string>

#include "cgltf.h"

namespace tenon::asset::detail {
namespace {

int32_t textureIndex(const cgltf_texture* texture, const cgltf_data& data)
{
    if (texture == nullptr) {
        return -1;
    }
    const std::ptrdiff_t index = texture - data.textures;
    if (index < 0 || static_cast<cgltf_size>(index) >= data.textures_count) {
        return -1;
    }
    return static_cast<int32_t>(index);
}

int32_t imageIndex(const cgltf_image* image, const cgltf_data& data)
{
    if (image == nullptr) {
        return -1;
    }
    const std::ptrdiff_t index = image - data.images;
    if (index < 0 || static_cast<cgltf_size>(index) >= data.images_count) {
        return -1;
    }
    return static_cast<int32_t>(index);
}

int32_t bufferViewIndex(const cgltf_buffer_view* view, const cgltf_data& data)
{
    if (view == nullptr) {
        return -1;
    }
    const std::ptrdiff_t index = view - data.buffer_views;
    if (index < 0 ||
        static_cast<cgltf_size>(index) >= data.buffer_views_count) {
        return -1;
    }
    return static_cast<int32_t>(index);
}

int32_t samplerIndex(const cgltf_sampler* sampler, const cgltf_data& data)
{
    if (sampler == nullptr) {
        return -1;
    }
    const std::ptrdiff_t index = sampler - data.samplers;
    if (index < 0 || static_cast<cgltf_size>(index) >= data.samplers_count) {
        return -1;
    }
    return static_cast<int32_t>(index);
}

void fillTextureRef(const cgltf_texture_view& view, const cgltf_data& data,
                    GltfTextureRef& out)
{
    out.texture = textureIndex(view.texture, data);
    out.texCoord = view.texcoord;
    out.scale = view.scale;
}

const cgltf_image* textureImage(const cgltf_texture& texture)
{
    if (texture.image != nullptr) {
        return texture.image;
    }
    if (texture.has_basisu && texture.basisu_image != nullptr) {
        return texture.basisu_image;
    }
    if (texture.has_webp && texture.webp_image != nullptr) {
        return texture.webp_image;
    }
    return nullptr;
}

} // namespace

bool buildMaterials(const cgltf_data& data, GltfScene& scene,
                    std::string& error)
{
    (void)error;
    scene.images.resize(static_cast<std::size_t>(data.images_count));
    for (cgltf_size i = 0; i < data.images_count; ++i) {
        const cgltf_image& source = data.images[i];
        GltfImage& image = scene.images[static_cast<std::size_t>(i)];
        image.name = source.name != nullptr ? source.name : "";
        image.uri = source.uri != nullptr ? source.uri : "";
        image.mimeType = source.mime_type != nullptr ? source.mime_type : "";
        image.bufferView = bufferViewIndex(source.buffer_view, data);
    }

    scene.samplers.resize(static_cast<std::size_t>(data.samplers_count));
    for (cgltf_size i = 0; i < data.samplers_count; ++i) {
        const cgltf_sampler& source = data.samplers[i];
        GltfSampler& sampler = scene.samplers[static_cast<std::size_t>(i)];
        sampler.name = source.name != nullptr ? source.name : "";
        sampler.magFilter = static_cast<int32_t>(source.mag_filter);
        sampler.minFilter = static_cast<int32_t>(source.min_filter);
        sampler.wrapS = static_cast<int32_t>(source.wrap_s);
        sampler.wrapT = static_cast<int32_t>(source.wrap_t);
    }

    scene.textures.resize(static_cast<std::size_t>(data.textures_count));
    for (cgltf_size i = 0; i < data.textures_count; ++i) {
        const cgltf_texture& source = data.textures[i];
        GltfTexture& texture = scene.textures[static_cast<std::size_t>(i)];
        texture.name = source.name != nullptr ? source.name : "";
        texture.image = imageIndex(textureImage(source), data);
        texture.sampler = samplerIndex(source.sampler, data);
    }

    scene.materials.resize(static_cast<std::size_t>(data.materials_count));
    for (cgltf_size i = 0; i < data.materials_count; ++i) {
        const cgltf_material& source = data.materials[i];
        GltfMaterial& material = scene.materials[static_cast<std::size_t>(i)];
        material.name = source.name != nullptr ? source.name : "";
        material.baseColor = {
            source.pbr_metallic_roughness.base_color_factor[0],
            source.pbr_metallic_roughness.base_color_factor[1],
            source.pbr_metallic_roughness.base_color_factor[2],
            source.pbr_metallic_roughness.base_color_factor[3]};
        material.metallic =
            source.pbr_metallic_roughness.metallic_factor;
        material.roughness =
            source.pbr_metallic_roughness.roughness_factor;
        material.emissive = {source.emissive_factor[0],
                             source.emissive_factor[1],
                             source.emissive_factor[2]};
        if (source.has_emissive_strength) {
            material.emissiveStrength =
                source.emissive_strength.emissive_strength;
        }
        material.doubleSided = source.double_sided != 0;
        material.alphaCutoff = source.alpha_cutoff;
        switch (source.alpha_mode) {
        case cgltf_alpha_mode_mask:
            material.alphaMode = GltfAlphaMode::Mask;
            break;
        case cgltf_alpha_mode_blend:
            material.alphaMode = GltfAlphaMode::Blend;
            break;
        case cgltf_alpha_mode_opaque:
        case cgltf_alpha_mode_max_enum:
            material.alphaMode = GltfAlphaMode::Opaque;
            break;
        }

        fillTextureRef(
            source.pbr_metallic_roughness.base_color_texture, data,
            material.baseColorTexture);
        fillTextureRef(
            source.pbr_metallic_roughness.metallic_roughness_texture, data,
            material.metallicRoughnessTexture);
        fillTextureRef(source.normal_texture, data, material.normalTexture);
        fillTextureRef(source.occlusion_texture, data,
                       material.occlusionTexture);
        fillTextureRef(source.emissive_texture, data,
                       material.emissiveTexture);
    }
    return true;
}

} // namespace tenon::asset::detail
