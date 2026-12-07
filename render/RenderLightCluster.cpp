#include "render/RenderLightCluster.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace tenon::render {
namespace {

struct Bounds {
    Vec3 minimum{std::numeric_limits<float>::infinity(),
                 std::numeric_limits<float>::infinity(),
                 std::numeric_limits<float>::infinity()};
    Vec3 maximum{-std::numeric_limits<float>::infinity(),
                 -std::numeric_limits<float>::infinity(),
                 -std::numeric_limits<float>::infinity()};
};

void include(Bounds& bounds, Vec3 point)
{
    bounds.minimum.x = std::min(bounds.minimum.x, point.x);
    bounds.minimum.y = std::min(bounds.minimum.y, point.y);
    bounds.minimum.z = std::min(bounds.minimum.z, point.z);
    bounds.maximum.x = std::max(bounds.maximum.x, point.x);
    bounds.maximum.y = std::max(bounds.maximum.y, point.y);
    bounds.maximum.z = std::max(bounds.maximum.z, point.z);
}

/* A single light is chosen either way: an empty cluster falls back to the
 * full list, and `% 1` does not change the RNG stream. Directional and
 * unbounded lights are inserted into every cluster in index order, which is
 * that same list. */
bool clusterIsRedundant(const std::vector<FrameLight>& lights)
{
    if (lights.size() <= 1) {
        return true;
    }
    for (const FrameLight& light : lights) {
        const bool global = light.type == TENON_RENDER_LIGHT_DIRECTIONAL ||
                            light.range <= 0.0f;
        if (!global) {
            return false;
        }
    }
    return true;
}

bool sphereIntersects(const Bounds& bounds, Vec3 center, float radius)
{
    const float x = std::clamp(center.x, bounds.minimum.x, bounds.maximum.x);
    const float y = std::clamp(center.y, bounds.minimum.y, bounds.maximum.y);
    const float z = std::clamp(center.z, bounds.minimum.z, bounds.maximum.z);
    const float dx = center.x - x;
    const float dy = center.y - y;
    const float dz = center.z - z;
    return dx * dx + dy * dy + dz * dz <= radius * radius;
}

void sliceDistances(const ClusterGrid& grid, uint32_t z, float& distance0,
                    float& distance1)
{
    if (grid.orthographic) {
        distance0 = grid.near_distance +
                    (grid.far_distance - grid.near_distance) *
                        static_cast<float>(z) / grid.z;
        distance1 = grid.near_distance +
                    (grid.far_distance - grid.near_distance) *
                        static_cast<float>(z + 1) / grid.z;
        return;
    }
    const float ratio = grid.far_distance / grid.near_distance;
    distance0 =
        grid.near_distance * std::pow(ratio, static_cast<float>(z) / grid.z);
    distance1 = grid.near_distance *
                std::pow(ratio, static_cast<float>(z + 1) / grid.z);
}

Bounds clusterBounds(uint32_t x, uint32_t y, const ClusterGrid& grid,
                     float distance0, float distance1)
{
    const float ndc_x0 = 2.0f * static_cast<float>(x) / grid.x - 1.0f;
    const float ndc_x1 = 2.0f * static_cast<float>(x + 1) / grid.x - 1.0f;
    const float ndc_y0 = 2.0f * static_cast<float>(y) / grid.y - 1.0f;
    const float ndc_y1 = 2.0f * static_cast<float>(y + 1) / grid.y - 1.0f;
    Bounds bounds;
    for (uint32_t slice = 0; slice < 2; ++slice) {
        const float distance = slice == 0 ? distance0 : distance1;
        const float view_z = -distance;
        const float sx = grid.orthographic ? 1.0f / grid.projection.m[0]
                                           : -view_z / grid.projection.m[0];
        const float sy = grid.orthographic ? 1.0f / grid.projection.m[5]
                                           : -view_z / grid.projection.m[5];
        include(bounds, {ndc_x0 * sx, ndc_y0 * sy, view_z});
        include(bounds, {ndc_x1 * sx, ndc_y0 * sy, view_z});
        include(bounds, {ndc_x0 * sx, ndc_y1 * sy, view_z});
        include(bounds, {ndc_x1 * sx, ndc_y1 * sy, view_z});
    }
    return bounds;
}

} // namespace

bool ClusterGrid::lights(uint32_t cluster, const uint32_t*& data,
                         uint32_t& count) const noexcept
{
    if (empty() || cluster >= clusterCount()) {
        return false;
    }
    const uint32_t begin = offsets[cluster];
    const uint32_t end = offsets[cluster + 1];
    data = indices.data() + begin;
    count = end - begin;
    return true;
}

bool buildClusterGrid(TenonRenderExtent extent, const Mat4& view,
                      const Mat4& projection, bool orthographic,
                      float near_distance, float far_distance,
                      uint32_t grid_x, uint32_t grid_y, uint32_t grid_z,
                      const std::vector<FrameLight>& lights,
                      ClusterGrid& grid, std::string& error)
{
    if (extent.width == 0 || extent.height == 0 || grid_x == 0 ||
        grid_y == 0 || grid_z == 0 || grid_x > 64 || grid_y > 64 ||
        grid_z > 64) {
        error = "invalid light cluster dimensions";
        return false;
    }
    const uint64_t cluster_count = static_cast<uint64_t>(grid_x) * grid_y *
                                   grid_z;
    if (cluster_count == 0 ||
        cluster_count > std::numeric_limits<uint32_t>::max() / 2u) {
        error = "light cluster grid is too large";
        return false;
    }
    if (clusterIsRedundant(lights)) {
        grid = {};
        return true;
    }
    grid = {};
    grid.x = grid_x;
    grid.y = grid_y;
    grid.z = grid_z;
    grid.extent = extent;
    grid.view = view;
    grid.projection = projection;
    grid.near_distance = near_distance;
    grid.far_distance = far_distance;
    grid.orthographic = orthographic;

    std::vector<uint32_t> counts(static_cast<size_t>(cluster_count), 0);
    grid.offsets.resize(static_cast<size_t>(cluster_count) + 1u, 0);
    for (uint32_t z = 0; z < grid.z; ++z) {
        float distance0 = 0.0f;
        float distance1 = 0.0f;
        sliceDistances(grid, z, distance0, distance1);
        for (uint32_t y = 0; y < grid.y; ++y) {
            for (uint32_t x = 0; x < grid.x; ++x) {
                const uint32_t cluster = (z * grid.y + y) * grid.x + x;
                const Bounds bounds =
                    clusterBounds(x, y, grid, distance0, distance1);
                for (const FrameLight& light : lights) {
                    if (light.type == TENON_RENDER_LIGHT_DIRECTIONAL) {
                        ++counts[cluster];
                        continue;
                    }
                    const Vec3 center = transformPoint(view, light.position);
                    const float radius = light.range > 0.0f
                                             ? light.range
                                             : std::numeric_limits<float>::infinity();
                    if (sphereIntersects(bounds, center, radius)) {
                        ++counts[cluster];
                    }
                }
            }
        }
    }
    for (uint32_t index = 0; index < static_cast<uint32_t>(cluster_count);
         ++index) {
        grid.offsets[index + 1u] = grid.offsets[index] + counts[index];
    }
    grid.indices.resize(grid.offsets.back());
    std::fill(counts.begin(), counts.end(), 0);
    for (uint32_t z = 0; z < grid.z; ++z) {
        float distance0 = 0.0f;
        float distance1 = 0.0f;
        sliceDistances(grid, z, distance0, distance1);
        for (uint32_t y = 0; y < grid.y; ++y) {
            for (uint32_t x = 0; x < grid.x; ++x) {
                const uint32_t cluster = (z * grid.y + y) * grid.x + x;
                const Bounds bounds =
                    clusterBounds(x, y, grid, distance0, distance1);
                for (uint32_t light_index = 0;
                     light_index < static_cast<uint32_t>(lights.size());
                     ++light_index) {
                    const FrameLight& light = lights[light_index];
                    bool inside = light.type == TENON_RENDER_LIGHT_DIRECTIONAL;
                    if (!inside) {
                        const Vec3 center = transformPoint(view, light.position);
                        const float radius =
                            light.range > 0.0f
                                ? light.range
                                : std::numeric_limits<float>::infinity();
                        inside = sphereIntersects(bounds, center, radius);
                    }
                    if (inside) {
                        grid.indices[grid.offsets[cluster] + counts[cluster]++] =
                            light_index;
                    }
                }
            }
        }
    }
    return true;
}

bool clusterForPoint(const ClusterGrid& grid, Vec3 world,
                     uint32_t& cluster) noexcept
{
    if (grid.empty()) {
        return false;
    }
    const Vec3 view_point = transformPoint(grid.view, world);
    const float depth = -view_point.z;
    if (!(depth >= grid.near_distance) || !(depth <= grid.far_distance)) {
        return false;
    }
    TenonRenderVec2 pixel;
    if (!projectWorldToPixel(world, grid.view, grid.projection, grid.extent,
                             pixel) ||
        pixel.x < 0.0f || pixel.y < 0.0f ||
        pixel.x >= grid.extent.width || pixel.y >= grid.extent.height) {
        return false;
    }
    uint32_t z = 0;
    if (grid.orthographic) {
        const float t = (depth - grid.near_distance) /
                        (grid.far_distance - grid.near_distance);
        z = std::min(grid.z - 1u, static_cast<uint32_t>(t * grid.z));
    } else {
        const float t = std::log(depth / grid.near_distance) /
                        std::log(grid.far_distance / grid.near_distance);
        z = std::min(grid.z - 1u, static_cast<uint32_t>(t * grid.z));
    }
    const uint32_t x = std::min(
        grid.x - 1u, static_cast<uint32_t>(
                         pixel.x / grid.extent.width * grid.x));
    const uint32_t y = std::min(
        grid.y - 1u, static_cast<uint32_t>(
                         pixel.y / grid.extent.height * grid.y));
    cluster = (z * grid.y + y) * grid.x + x;
    return true;
}

} // namespace tenon::render
