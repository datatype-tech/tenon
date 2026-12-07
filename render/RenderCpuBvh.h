#pragma once

#include <algorithm>
#include <array>
#include <cstdint>
#include <limits>
#include <numeric>
#include <vector>

#include "render/RenderFrameData.h"

namespace tenon::render {

struct CpuRay {
    Vec3 origin;
    Vec3 direction;
    float minimum = 0.0f;
    float maximum = std::numeric_limits<float>::infinity();
};

struct CpuHit {
    uint32_t triangle = 0;
    float distance = std::numeric_limits<float>::infinity();
    float u = 0.0f;
    float v = 0.0f;
};

class CpuTriangleBvh {
public:
    explicit CpuTriangleBvh(const std::vector<FrameTriangle>& triangles)
        : triangles_(triangles)
    {
    }

    bool build()
    {
        if (triangles_.size() > UINT32_MAX / 2u ||
            triangles_.size() > std::numeric_limits<size_t>::max() / 2u) {
            return false;
        }
        order_.resize(triangles_.size());
        edges_.resize(triangles_.size());
        for (size_t index = 0; index < triangles_.size(); ++index) {
            edges_[index].edge1 =
                subtract(triangles_[index].b, triangles_[index].a);
            edges_[index].edge2 =
                subtract(triangles_[index].c, triangles_[index].a);
        }
        std::iota(order_.begin(), order_.end(), 0u);
        if (!order_.empty()) {
            nodes_.reserve(order_.size() * 2u);
            buildNode(0, static_cast<uint32_t>(order_.size()));
        }
        return true;
    }

    bool intersect(const CpuRay& ray, CpuHit& hit) const noexcept
    {
        if (nodes_.empty()) {
            return false;
        }
        std::array<uint32_t, 128> stack{};
        size_t stack_size = 1;
        stack[0] = 0;
        bool found = false;
        float closest = ray.maximum;
        while (stack_size != 0) {
            const Node& node = nodes_[stack[--stack_size]];
            if (!hitBounds(node, ray, closest)) {
                continue;
            }
            if (node.count != 0) {
                for (uint32_t offset = 0; offset < node.count; ++offset) {
                    const uint32_t index = order_[node.first + offset];
                    float distance = 0.0f;
                    float u = 0.0f;
                    float v = 0.0f;
                    if (hitTriangle(triangles_[index], edges_[index], ray,
                                    closest, distance, u, v)) {
                        closest = distance;
                        hit = {index, distance, u, v};
                        found = true;
                    }
                }
            } else {
                if (stack_size + 2 > stack.size()) {
                    return found;
                }
                stack[stack_size++] = node.right;
                stack[stack_size++] = node.left;
            }
        }
        return found;
    }

private:
    struct Bounds {
        Vec3 minimum{std::numeric_limits<float>::infinity(),
                     std::numeric_limits<float>::infinity(),
                     std::numeric_limits<float>::infinity()};
        Vec3 maximum{-std::numeric_limits<float>::infinity(),
                     -std::numeric_limits<float>::infinity(),
                     -std::numeric_limits<float>::infinity()};
    };

    struct Node {
        Bounds bounds;
        uint32_t first = 0;
        uint32_t count = 0;
        uint32_t left = 0;
        uint32_t right = 0;
    };

    struct Edges {
        Vec3 edge1;
        Vec3 edge2;
    };

    static void include(Bounds& bounds, Vec3 point)
    {
        bounds.minimum.x = std::min(bounds.minimum.x, point.x);
        bounds.minimum.y = std::min(bounds.minimum.y, point.y);
        bounds.minimum.z = std::min(bounds.minimum.z, point.z);
        bounds.maximum.x = std::max(bounds.maximum.x, point.x);
        bounds.maximum.y = std::max(bounds.maximum.y, point.y);
        bounds.maximum.z = std::max(bounds.maximum.z, point.z);
    }

    static Vec3 centroid(const FrameTriangle& triangle)
    {
        return {(triangle.a.x + triangle.b.x + triangle.c.x) / 3.0f,
                (triangle.a.y + triangle.b.y + triangle.c.y) / 3.0f,
                (triangle.a.z + triangle.b.z + triangle.c.z) / 3.0f};
    }

    static float component(Vec3 value, uint32_t axis)
    {
        return axis == 0 ? value.x : (axis == 1 ? value.y : value.z);
    }

    uint32_t buildNode(uint32_t first, uint32_t count)
    {
        const uint32_t node_index = static_cast<uint32_t>(nodes_.size());
        nodes_.push_back({});
        Bounds bounds;
        Bounds centers;
        for (uint32_t offset = 0; offset < count; ++offset) {
            const FrameTriangle& triangle = triangles_[order_[first + offset]];
            include(bounds, triangle.a);
            include(bounds, triangle.b);
            include(bounds, triangle.c);
            include(centers, centroid(triangle));
        }
        nodes_[node_index].bounds = bounds;
        if (count <= 4) {
            nodes_[node_index].first = first;
            nodes_[node_index].count = count;
            return node_index;
        }

        const Vec3 span{centers.maximum.x - centers.minimum.x,
                        centers.maximum.y - centers.minimum.y,
                        centers.maximum.z - centers.minimum.z};
        uint32_t axis = span.y > span.x ? 1u : 0u;
        if (component(span, 2) > component(span, axis)) {
            axis = 2;
        }
        const uint32_t middle = first + count / 2;
        std::nth_element(order_.begin() + first, order_.begin() + middle,
                         order_.begin() + first + count,
                         [this, axis](uint32_t left, uint32_t right) {
                             return component(centroid(triangles_[left]), axis) <
                                    component(centroid(triangles_[right]), axis);
                         });
        const uint32_t left = buildNode(first, middle - first);
        const uint32_t right = buildNode(middle, first + count - middle);
        nodes_[node_index].left = left;
        nodes_[node_index].right = right;
        return node_index;
    }

    static bool hitBounds(const Node& node, const CpuRay& ray, float maximum)
    {
        float near_value = ray.minimum;
        float far_value = maximum;
        for (uint32_t axis = 0; axis < 3; ++axis) {
            const float origin = component(ray.origin, axis);
            const float direction = component(ray.direction, axis);
            const float low = component(node.bounds.minimum, axis);
            const float high = component(node.bounds.maximum, axis);
            if (std::abs(direction) < 1.0e-20f) {
                if (origin < low || origin > high) {
                    return false;
                }
                continue;
            }
            float first = (low - origin) / direction;
            float second = (high - origin) / direction;
            if (first > second) {
                std::swap(first, second);
            }
            near_value = std::max(near_value, first);
            far_value = std::min(far_value, second);
            if (near_value > far_value) {
                return false;
            }
        }
        return true;
    }

    static bool hitTriangle(const FrameTriangle& triangle, const Edges& edges,
                            const CpuRay& ray, float maximum, float& distance,
                            float& u, float& v)
    {
        const Vec3 edge1 = edges.edge1;
        const Vec3 edge2 = edges.edge2;
        const Vec3 p = cross(ray.direction, edge2);
        const float determinant = dot(edge1, p);
        if (std::abs(determinant) < 1.0e-8f) {
            return false;
        }
        const float inverse = 1.0f / determinant;
        const Vec3 offset = subtract(ray.origin, triangle.a);
        const float barycentric_u = dot(offset, p) * inverse;
        if (barycentric_u < 0.0f || barycentric_u > 1.0f) {
            return false;
        }
        const Vec3 q = cross(offset, edge1);
        const float barycentric_v = dot(ray.direction, q) * inverse;
        if (barycentric_v < 0.0f || barycentric_u + barycentric_v > 1.0f) {
            return false;
        }
        const float value = dot(edge2, q) * inverse;
        if (value < ray.minimum || value > maximum || !std::isfinite(value)) {
            return false;
        }
        distance = value;
        u = barycentric_u;
        v = barycentric_v;
        return true;
    }

    const std::vector<FrameTriangle>& triangles_;
    std::vector<uint32_t> order_;
    std::vector<Edges> edges_;
    std::vector<Node> nodes_;
};

} // namespace tenon::render
