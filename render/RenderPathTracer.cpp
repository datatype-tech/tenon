#include "render/RenderPathTracer.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace tenon::render {
namespace {

Vec3 interpolateNormal(const FrameTriangle& triangle, float u, float v)
{
    const float w = 1.0f - u - v;
    Vec3 normal = add(multiply(triangle.normalA, w),
                      add(multiply(triangle.normalB, u),
                          multiply(triangle.normalC, v)));
    const float length_squared = dot(normal, normal);
    if (!std::isfinite(length_squared) || length_squared < 1.0e-12f) {
        return triangle.normal;
    }
    return normalize(normal);
}

const Material& materialFor(const FrameData& frame,
                            const FrameTriangle& triangle,
                            Material& fallback)
{
    if (triangle.material != TENON_RENDER_INVALID_MATERIAL &&
        triangle.material < frame.materials.size()) {
        return frame.materials[triangle.material];
    }
    fallback.baseColor = triangle.color;
    fallback.roughness = 0.65f;
    fallback.metallic = 0.0f;
    return fallback;
}

float maxComponent(Vec3 value)
{
    return std::max({value.x, value.y, value.z});
}

void writeAov(FrameAovs& aovs, uint32_t flags, uint32_t pixel, float depth,
              Vec3 normal, Vec3 albedo, float roughness,
              TenonRenderVec2 motion, float specular_distance)
{
    if ((flags & TENON_RENDER_AOV_LINEAR_DEPTH) != 0) {
        aovs.depth[pixel] = depth;
    }
    if ((flags & TENON_RENDER_AOV_MOTION_VECTORS) != 0) {
        aovs.motion[pixel * 2u] = motion.x;
        aovs.motion[pixel * 2u + 1u] = motion.y;
    }
    if ((flags & TENON_RENDER_AOV_NORMALS) != 0) {
        aovs.normals[pixel * 3u] = normal.x;
        aovs.normals[pixel * 3u + 1u] = normal.y;
        aovs.normals[pixel * 3u + 2u] = normal.z;
    }
    if ((flags & TENON_RENDER_AOV_ALBEDO) != 0) {
        aovs.albedo[pixel * 4u] = albedo.x;
        aovs.albedo[pixel * 4u + 1u] = albedo.y;
        aovs.albedo[pixel * 4u + 2u] = albedo.z;
        aovs.albedo[pixel * 4u + 3u] = 1.0f;
    }
    if ((flags & TENON_RENDER_AOV_ROUGHNESS) != 0) {
        aovs.roughness[pixel] = roughness;
    }
    if ((flags & TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE) != 0) {
        aovs.specular_distance[pixel] = specular_distance;
    }
}

void lightRange(const FrameData& frame, Vec3 point, const uint32_t*& data,
                uint32_t& count)
{
    uint32_t cluster = 0;
    if (frame.cluster.empty() ||
        !clusterForPoint(frame.cluster, point, cluster) ||
        !frame.cluster.lights(cluster, data, count) || count == 0) {
        count = static_cast<uint32_t>(frame.lightIndices.size());
        data = count == 0 ? nullptr : frame.lightIndices.data();
    }
}

} // namespace

Vec3 tracePath(const FrameData& frame, const CpuTriangleBvh& bvh,
               const CpuRay& primary, Rng& rng, uint32_t pixel_x,
               uint32_t pixel_y, FrameAovs& aovs, bool write_aov)
{
    Vec3 radiance{};
    Vec3 throughput{1.0f, 1.0f, 1.0f};
    CpuRay ray = primary;
    bool track_specular = false;
    float specular_distance = 0.0f;

    Vec3 first_normal{};
    Vec3 first_albedo{};
    Vec3 first_position{};
    float first_depth = 0.0f;
    float first_roughness = 0.0f;
    bool has_first_hit = false;

    for (uint32_t bounce = 0; bounce < frame.maxPathDepth; ++bounce) {
        CpuHit hit;
        if (!bvh.intersect(ray, hit)) {
            radiance = add(radiance,
                           multiply(throughput,
                                    skyRadiance(frame.hasSky ? &frame.sky
                                                             : nullptr,
                                                frame.environment,
                                                ray.direction)));
            break;
        }
        const FrameTriangle& triangle = frame.triangles[hit.triangle];
        const Vec3 position = add(ray.origin,
                                  multiply(ray.direction, hit.distance));
        Vec3 geometric_normal = triangle.normal;
        Vec3 shading_normal = interpolateNormal(triangle, hit.u, hit.v);
        const bool front_face =
            dot(geometric_normal, ray.direction) < 0.0f;
        if (dot(shading_normal, ray.direction) > 0.0f) {
            shading_normal = multiply(shading_normal, -1.0f);
        }
        if (dot(geometric_normal, ray.direction) > 0.0f) {
            geometric_normal = multiply(geometric_normal, -1.0f);
        }
        if (bounce == 0) {
            first_normal = shading_normal;
            first_position = position;
            first_depth = hit.distance;
            has_first_hit = true;
        }
        if (bounce == 1 && track_specular) {
            specular_distance = hit.distance;
        }

        Material fallback;
        const Material& material = materialFor(frame, triangle, fallback);
        if (bounce == 0) {
            first_albedo = material.baseColor;
            first_roughness = material.roughness;
        }
        radiance = add(radiance, multiply(throughput, material.emissive));

        const Vec3 wo = multiply(ray.direction, -1.0f);
        if (material.transmission < 0.999f &&
            !frame.lights.empty()) {
            const uint32_t* list = nullptr;
            uint32_t count = 0;
            lightRange(frame, position, list, count);
            if (list != nullptr && count != 0) {
                const uint32_t chosen = list[rng.nextU32() % count];
                Vec3 to_light;
                Vec3 light_radiance;
                float light_distance = 0.0f;
                if (sampleLight(frame.lights[chosen], position, to_light,
                                light_radiance, light_distance, rng)) {
                    const float cosine = dot(shading_normal, to_light);
                    if (cosine > 0.0f) {
                        const Vec3 brdf =
                            evalBrdf(material, shading_normal, wo, to_light);
                        const float offset = std::max(
                            1.0e-5f, 1.0e-5f *
                                         std::sqrt(std::max(
                                             1.0f, dot(position, position))));
                        const Vec3 shadow_origin =
                            add(position, multiply(geometric_normal, offset));
                        CpuRay shadow{shadow_origin, to_light, offset,
                                      light_distance -
                                          std::numeric_limits<float>::epsilon()};
                        CpuHit shadow_hit;
                        if (!frame.lights[chosen].castsShadow ||
                            !bvh.intersect(shadow, shadow_hit)) {
                            radiance = add(
                                radiance,
                                multiply(
                                    multiply(throughput, brdf),
                                    multiply(light_radiance,
                                             cosine * static_cast<float>(count))));
                        }
                    }
                }
            }
        }

        const BsdfSample sample = sampleBsdf(
            material, shading_normal, wo, rng, front_face);
        if (!sample.valid) {
            break;
        }
        throughput = multiply(throughput, sample.weight);
        if (bounce == 0) {
            track_specular = sample.specular;
        }
        const float max_weight = maxComponent(throughput);
        if (!(max_weight > 0.0f) || !std::isfinite(max_weight)) {
            break;
        }
        if (max_weight > 64.0f) {
            throughput = multiply(throughput, 64.0f / max_weight);
        }
        if (bounce >= 3) {
            const float survival = std::min(0.95f, max_weight);
            if (rng.nextFloat() >= survival) {
                break;
            }
            throughput = multiply(throughput, 1.0f / survival);
        }
        const float offset = std::max(
            1.0e-5f, 1.0e-5f *
                         std::sqrt(std::max(1.0f, dot(position, position))));
        const Vec3 offset_direction =
            dot(sample.direction, geometric_normal) >= 0.0f
                ? geometric_normal
                : multiply(geometric_normal, -1.0f);
        ray.origin = add(position, multiply(offset_direction, offset));
        ray.direction = sample.direction;
        ray.minimum = offset;
        ray.maximum = std::numeric_limits<float>::infinity();

        if (!frame.camera.hasPrevious) {
            specular_distance = 0.0f;
        }
    }

    if (write_aov) {
        TenonRenderVec2 motion{};
        if (has_first_hit && frame.camera.hasPrevious) {
            TenonRenderVec2 previous;
            if (projectWorldToPixel(first_position, frame.camera.previousView,
                                    frame.camera.previousProjection,
                                    frame.extent, previous)) {
                motion = {previous.x - (static_cast<float>(pixel_x) + 0.5f),
                          previous.y - (static_cast<float>(pixel_y) + 0.5f)};
                if (!std::isfinite(motion.x) || !std::isfinite(motion.y)) {
                    motion = {};
                }
            }
        }
        writeAov(aovs, frame.aovFlags,
                 pixel_y * frame.extent.width + pixel_x, first_depth,
                 first_normal, first_albedo, first_roughness, motion,
                 specular_distance);
    }
    return radiance;
}

} // namespace tenon::render
