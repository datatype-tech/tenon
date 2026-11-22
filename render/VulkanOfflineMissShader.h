#pragma once

namespace tenon::render {

/** Miss stage; the ray generator applies the sky or constant environment. */
inline constexpr const char* kVulkanOfflineMissBindings = R"(
layout(location = 0) rayPayloadInEXT HitPayload tenonHit;
layout(location = 1) rayPayloadInEXT float tenonShadow;
)";

inline constexpr const char* kVulkanOfflineMissBody = R"(
void main()
{
    tenonHit.normalAndDistance = vec4(0.0, 0.0, 0.0, -1.0);
    tenonHit.geometricAndInstance = vec4(0.0);
    tenonShadow = 1.0;
}
)";

} // namespace tenon::render
