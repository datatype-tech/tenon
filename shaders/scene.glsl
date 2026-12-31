/** The std430 records mirror native/render/scene.h. Camera right and up
 * already include the projection scale at unit distance. */
struct Vertex { vec4 position, normal, previous, coordinate; };
const uint FILM_GUIDES = 1u << 16u, FILM_RR = 1u << 17u, FILM_DEVICE = 1u << 18u;
const uint FILM_PARTICLE_BIAS = 1u << 19u;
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
layout(std430, set=0, binding=2) buffer Scene {
    readonly Camera camera, previous;
    readonly vec4 zenith, horizon, ground;
    readonly uint width, height, samples, aa;
    readonly uint bounces, seed, lightCount, history;
    readonly Light lights[32];
    readonly Material materials[256];
    readonly uint transmissive, volumeCount, options, smokeCount;
    readonly vec4 bounds[32];
    readonly Volume volumes[512];
    readonly vec4 jitter;
    readonly Mapping mapping[256][5];
    readonly uvec4 dome;
    readonly vec4 domeControl, diffuseSH[9];
    readonly vec4 bakedOrigin, bakedInverse;
    readonly uvec4 bakedLayout;
    /** Optional, zeroed for a complete render and merged after the last tile. */
    uint pageFeedback[];
} s;
layout(push_constant) uniform Bounds { uvec2 offset, size; } tile;
