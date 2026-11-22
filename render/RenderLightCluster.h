#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "render/RenderCameraMath.h"
#include "render/RenderLighting.h"

namespace tenon::render {

struct ClusterGrid {
    uint32_t x = 0;
    uint32_t y = 0;
    uint32_t z = 0;
    TenonRenderExtent extent{};
    Mat4 view;
    Mat4 projection;
    float near_distance = 0.01f;
    float far_distance = 1000.0f;
    bool orthographic = false;
    std::vector<uint32_t> offsets;
    std::vector<uint32_t> indices;

    bool empty() const noexcept { return offsets.empty(); }
    uint32_t clusterCount() const noexcept
    {
        return x * y * z;
    }
    bool lights(uint32_t cluster, const uint32_t*& data,
                uint32_t& count) const noexcept;
};

bool buildClusterGrid(TenonRenderExtent extent, const Mat4& view,
                      const Mat4& projection, bool orthographic,
                      float near_distance, float far_distance,
                      uint32_t grid_x, uint32_t grid_y, uint32_t grid_z,
                      const std::vector<FrameLight>& lights,
                      ClusterGrid& grid, std::string& error);

bool clusterForPoint(const ClusterGrid& grid, Vec3 world,
                     uint32_t& cluster) noexcept;

} // namespace tenon::render
