#pragma once

namespace tenon::render {

/** Reprojects last frame's radiance and rejects disoccluded or distant hits. */
inline constexpr const char* kVulkanOfflineTemporalShaderBody = R"(
vec3 temporalFilter(vec3 current, bool hit, vec3 position)
{
    if (camera.temporalEnabled == 0u || history.hasPreviousCamera == 0u ||
        !hit) {
        return current;
    }
    vec2 previous;
    if (!previousPixel(position, previous)) {
        return current;
    }
    const ivec2 historyCoord = ivec2(floor(previous));
    if (historyCoord.x < 0 || historyCoord.y < 0 ||
        historyCoord.x >= int(gl_LaunchSizeEXT.x) ||
        historyCoord.y >= int(gl_LaunchSizeEXT.y)) {
        return current;
    }
    const vec4 historyValue = imageLoad(tenonHistory, historyCoord);
    const float depth = length(position - camera.origin);
    if (historyValue.a > 0.01 &&
        abs(historyValue.a - depth) < 0.05 * depth + 0.08) {
        return mix(current, historyValue.rgb, 0.18);
    }
    return current;
}
)";

} // namespace tenon::render
