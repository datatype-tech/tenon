#pragma once

namespace tenon::render {

/** Closest-hit bindings for interpolated normals and instance material lookup. */
inline constexpr const char* kVulkanOfflineClosestHitBindings = R"(
layout(set = 0, binding = 2, std430) readonly buffer TenonInstances {
    Instance tenonInstances[];
};
layout(set = 0, binding = 3, std430) readonly buffer TenonMeshes {
    Mesh tenonMeshes[];
};
layout(set = 0, binding = 4, std430) readonly buffer TenonPositions {
    vec4 tenonPositions[];
};
layout(set = 0, binding = 5, std430) readonly buffer TenonIndices {
    uint tenonIndices[];
};
layout(set = 0, binding = 7, std430) readonly buffer TenonNormals {
    vec4 tenonNormals[];
};

layout(location = 0) rayPayloadInEXT HitPayload tenonHit;
)";

/** Computes world-space face/smooth normals and the instance index. */
inline constexpr const char* kVulkanOfflineClosestHitBody = R"(
vec3 worldPosition(Instance instance, vec3 local)
{
    const vec4 point = vec4(local, 1.0);
    return vec3(dot(instance.row0, point), dot(instance.row1, point),
                dot(instance.row2, point));
}

vec3 worldNormal(Instance instance, vec3 local)
{
    const vec3 scaled =
        local * instance.inverseScale.xyz * instance.inverseScale.xyz;
    return normalize(vec3(dot(instance.row0.xyz, scaled),
                          dot(instance.row1.xyz, scaled),
                          dot(instance.row2.xyz, scaled)));
}

void main()
{
    const Instance instance =
        tenonInstances[uint(gl_InstanceCustomIndexEXT)];
    const Mesh mesh = tenonMeshes[instance.meshIndex];
    const uint first = mesh.indexOffset + uint(gl_PrimitiveID) * 3u;
    const uint i0 = tenonIndices[first];
    const uint i1 = tenonIndices[first + 1u];
    const uint i2 = tenonIndices[first + 2u];
    const vec3 p0 = worldPosition(
        instance, tenonPositions[mesh.vertexOffset + i0].xyz);
    const vec3 p1 = worldPosition(
        instance, tenonPositions[mesh.vertexOffset + i1].xyz);
    const vec3 p2 = worldPosition(
        instance, tenonPositions[mesh.vertexOffset + i2].xyz);
    vec3 flatNormal = cross(p1 - p0, p2 - p0);
    const float squared = dot(flatNormal, flatNormal);
    flatNormal = squared > 1.0e-14 ? flatNormal * inversesqrt(squared)
                                   : vec3(0.0);
    const vec3 hitPosition = gl_WorldRayOriginEXT +
                             gl_HitTEXT * gl_WorldRayDirectionEXT;
    const vec3 e0 = p1 - p0;
    const vec3 e1 = p2 - p0;
    const vec3 e2 = hitPosition - p0;
    const float d00 = dot(e0, e0);
    const float d01 = dot(e0, e1);
    const float d11 = dot(e1, e1);
    const float d20 = dot(e2, e0);
    const float d21 = dot(e2, e1);
    const float denominator = d00 * d11 - d01 * d01;
    const float v = abs(denominator) > 1.0e-12
                        ? (d11 * d20 - d01 * d21) / denominator
                        : 0.0;
    const float w = abs(denominator) > 1.0e-12
                        ? (d00 * d21 - d01 * d20) / denominator
                        : 0.0;
    const float u = 1.0 - v - w;
    const vec3 n0 = worldNormal(
        instance, tenonNormals[mesh.vertexOffset + i0].xyz);
    const vec3 n1 = worldNormal(
        instance, tenonNormals[mesh.vertexOffset + i1].xyz);
    const vec3 n2 = worldNormal(
        instance, tenonNormals[mesh.vertexOffset + i2].xyz);
    vec3 normal = n0 * u + n1 * v + n2 * w;
    if (dot(normal, normal) < 1.0e-12) {
        normal = flatNormal;
    } else {
        normal = normalize(normal);
    }
    tenonHit.normalAndDistance = vec4(normal, gl_HitTEXT);
    tenonHit.geometricAndInstance =
        vec4(flatNormal, float(gl_InstanceCustomIndexEXT));
}
)";

} // namespace tenon::render
