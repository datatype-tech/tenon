// The std430 records mirror native/render/scene.h. Camera right and up
// already include the projection scale at unit distance.
struct Vertex { vec4 position, normal, previous, coordinate; };
struct Camera { vec4 origin, right, up, forward, lens; };
struct Light { vec4 position, direction, energy, cone; };
struct Volume { vec4 center, axis, energy; };
struct Mapping { vec4 uv, rotationMask; };
const uint MAP_TRANSFORM=128u, MAP_UV1=1u<<24, MAP_MASK=1u<<25, MAP_SECONDARY=1u<<26;
const uint MAP_BLEND=1u<<27, MAP_ALPHA=MAP_MASK|MAP_BLEND;
struct Material { vec4 color, emission, surface, pattern; uvec4 maps[5]; vec4 absorption; };
struct Pixel {
    vec4 colorDepth;
    vec4 normalRoughness;
    vec4 albedoDistance;
    vec4 motionId;
};
layout(std430, set=0, binding=2) readonly buffer Scene {
    Camera camera, previous;
    vec4 zenith, horizon, ground;
    uint width, height, samples, aa;
    uint bounces, seed, lightCount, history;
    Light lights[32];
    Material materials[256];
    uint transmissive, volumeCount, options, smokeCount;
    vec4 bounds[32];
    Volume volumes[512];
    vec4 jitter;
    Mapping mapping[256][5];
    uvec4 dome;
    vec4 domeControl, diffuseSH[9];
    vec4 bakedOrigin, bakedInverse;
    uvec4 bakedLayout;
} s;
layout(push_constant) uniform Bounds { uvec2 offset, size; } tile;
