#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "tenon/render/RenderGeometry.h"
#include "tenon/render/RenderMaterial.h"

namespace tenon::render {

struct GeometryVertex {
    TenonRenderVertex value{};
};

struct GeometryMesh {
    std::vector<GeometryVertex> vertices;
    std::vector<uint32_t> indices;
    std::string debug_name;
};

struct GeometryInstance {
    TenonRenderTransform transform{};
    uint32_t mesh_index = 0;
    uint32_t visibility_mask = 0;
    TenonRenderVec3 base_color{};
    uint32_t material_index = TENON_RENDER_INVALID_MATERIAL;
    std::string debug_name;
};

bool makePrimitiveMesh(TenonRenderPrimitive primitive, float size,
                       GeometryMesh& mesh, std::string& error);

class GeometryLibraryState {
public:
    bool initialize(const TenonRenderGeometryLibraryDesc& desc,
                    std::string& error);
    bool addMesh(const TenonRenderMeshDesc& desc, uint32_t& index,
                 std::string& error);
    bool addPrimitive(TenonRenderPrimitive primitive, float size,
                      uint32_t& index, std::string& error);
    bool addInstance(const TenonRenderInstanceDesc& desc, uint32_t& index,
                     std::string& error);
    bool updateInstance(uint32_t index, const TenonRenderTransform& transform,
                        std::string& error);
    bool setInstanceVisibility(uint32_t index, uint32_t visibility_mask,
                               std::string& error);

    const std::vector<GeometryMesh>& meshes() const noexcept { return meshes_; }
    const std::vector<GeometryInstance>& instances() const noexcept
    {
        return instances_;
    }

private:
    uint32_t max_meshes_ = 0;
    uint32_t max_instances_ = 0;
    std::vector<GeometryMesh> meshes_;
    std::vector<GeometryInstance> instances_;
};

} // namespace tenon::render
