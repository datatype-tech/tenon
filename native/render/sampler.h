#ifndef TENON_SAMPLER_H
#define TENON_SAMPLER_H
#include "cutout.h"
#include "footprint.h"

/** RGB values are linearized before filtering. Alpha and data maps stay linear. */
static inline Vec4 map_decode(uint32_t rgba, bool srgb) {
    static const float linear[] = {
        0.000000000e+00f, 3.035269835e-04f, 6.070539671e-04f, 9.105809506e-04f, 1.214107934e-03f,
        1.517634918e-03f, 1.821161901e-03f, 2.124688885e-03f, 2.428215868e-03f, 2.731742852e-03f,
        3.035269835e-03f, 3.346535764e-03f, 3.676507324e-03f, 4.024717018e-03f, 4.391442037e-03f,
        4.776953481e-03f, 5.181516702e-03f, 5.605391624e-03f, 6.048833023e-03f, 6.512090793e-03f,
        6.995410187e-03f, 7.499032043e-03f, 8.023192985e-03f, 8.568125618e-03f, 9.134058702e-03f,
        9.721217320e-03f, 1.032982303e-02f, 1.096009401e-02f, 1.161224518e-02f, 1.228648836e-02f,
        1.298303234e-02f, 1.370208305e-02f, 1.444384360e-02f, 1.520851442e-02f, 1.599629337e-02f,
        1.680737575e-02f, 1.764195449e-02f, 1.850022013e-02f, 1.938236096e-02f, 2.028856306e-02f,
        2.121901038e-02f, 2.217388479e-02f, 2.315336618e-02f, 2.415763245e-02f, 2.518685963e-02f,
        2.624122189e-02f, 2.732089164e-02f, 2.842603950e-02f, 2.955683444e-02f, 3.071344373e-02f,
        3.189603307e-02f, 3.310476657e-02f, 3.433980681e-02f, 3.560131488e-02f, 3.688945040e-02f,
        3.820437160e-02f, 3.954623528e-02f, 4.091519691e-02f, 4.231141062e-02f, 4.373502926e-02f,
        4.518620439e-02f, 4.666508634e-02f, 4.817182423e-02f, 4.970656598e-02f, 5.126945837e-02f,
        5.286064702e-02f, 5.448027644e-02f, 5.612849005e-02f, 5.780543019e-02f, 5.951123816e-02f,
        6.124605423e-02f, 6.301001765e-02f, 6.480326669e-02f, 6.662593864e-02f, 6.847816984e-02f,
        7.036009570e-02f, 7.227185068e-02f, 7.421356838e-02f, 7.618538148e-02f, 7.818742181e-02f,
        8.021982031e-02f, 8.228270713e-02f, 8.437621154e-02f, 8.650046204e-02f, 8.865558629e-02f,
        9.084171118e-02f, 9.305896285e-02f, 9.530746663e-02f, 9.758734714e-02f, 9.989872825e-02f,
        1.022417331e-01f, 1.046164841e-01f, 1.070231030e-01f, 1.094617108e-01f, 1.119324278e-01f,
        1.144353738e-01f, 1.169706678e-01f, 1.195384280e-01f, 1.221387722e-01f, 1.247718176e-01f,
        1.274376804e-01f, 1.301364767e-01f, 1.328683216e-01f, 1.356333297e-01f, 1.384316150e-01f,
        1.412632911e-01f, 1.441284709e-01f, 1.470272665e-01f, 1.499597898e-01f, 1.529261520e-01f,
        1.559264637e-01f, 1.589608351e-01f, 1.620293756e-01f, 1.651321945e-01f, 1.682694002e-01f,
        1.714411007e-01f, 1.746474037e-01f, 1.778884160e-01f, 1.811642442e-01f, 1.844749945e-01f,
        1.878207723e-01f, 1.912016827e-01f, 1.946178304e-01f, 1.980693196e-01f, 2.015562538e-01f,
        2.050787364e-01f, 2.086368701e-01f, 2.122307574e-01f, 2.158605001e-01f, 2.195261997e-01f,
        2.232279573e-01f, 2.269658735e-01f, 2.307400485e-01f, 2.345505822e-01f, 2.383975738e-01f,
        2.422811225e-01f, 2.462013267e-01f, 2.501582847e-01f, 2.541520943e-01f, 2.581828529e-01f,
        2.622506575e-01f, 2.663556048e-01f, 2.704977910e-01f, 2.746773121e-01f, 2.788942635e-01f,
        2.831487404e-01f, 2.874408377e-01f, 2.917706498e-01f, 2.961382708e-01f, 3.005437944e-01f,
        3.049873141e-01f, 3.094689228e-01f, 3.139887134e-01f, 3.185467781e-01f, 3.231432091e-01f,
        3.277780981e-01f, 3.324515363e-01f, 3.371636150e-01f, 3.419144249e-01f, 3.467040564e-01f,
        3.515325995e-01f, 3.564001441e-01f, 3.613067798e-01f, 3.662525956e-01f, 3.712376805e-01f,
        3.762621230e-01f, 3.813260114e-01f, 3.864294338e-01f, 3.915724777e-01f, 3.967552307e-01f,
        4.019777798e-01f, 4.072402119e-01f, 4.125426135e-01f, 4.178850708e-01f, 4.232676700e-01f,
        4.286904966e-01f, 4.341536362e-01f, 4.396571738e-01f, 4.452011945e-01f, 4.507857828e-01f,
        4.564110232e-01f, 4.620769997e-01f, 4.677837961e-01f, 4.735314961e-01f, 4.793201831e-01f,
        4.851499401e-01f, 4.910208498e-01f, 4.969329951e-01f, 5.028864580e-01f, 5.088813209e-01f,
        5.149176654e-01f, 5.209955732e-01f, 5.271151257e-01f, 5.332764040e-01f, 5.394794890e-01f,
        5.457244614e-01f, 5.520114015e-01f, 5.583403896e-01f, 5.647115057e-01f, 5.711248295e-01f,
        5.775804404e-01f, 5.840784179e-01f, 5.906188409e-01f, 5.972017884e-01f, 6.038273389e-01f,
        6.104955708e-01f, 6.172065624e-01f, 6.239603917e-01f, 6.307571363e-01f, 6.375968740e-01f,
        6.444796820e-01f, 6.514056374e-01f, 6.583748173e-01f, 6.653872983e-01f, 6.724431570e-01f,
        6.795424696e-01f, 6.866853124e-01f, 6.938717613e-01f, 7.011018919e-01f, 7.083757799e-01f,
        7.156935005e-01f, 7.230551289e-01f, 7.304607401e-01f, 7.379104088e-01f, 7.454042095e-01f,
        7.529422168e-01f, 7.605245047e-01f, 7.681511472e-01f, 7.758222183e-01f, 7.835377915e-01f,
        7.912979403e-01f, 7.991027380e-01f, 8.069522577e-01f, 8.148465722e-01f, 8.227857544e-01f,
        8.307698768e-01f, 8.387990117e-01f, 8.468732315e-01f, 8.549926081e-01f, 8.631572135e-01f,
        8.713671192e-01f, 8.796223969e-01f, 8.879231179e-01f, 8.962693534e-01f, 9.046611744e-01f,
        9.130986518e-01f, 9.215818563e-01f, 9.301108584e-01f, 9.386857285e-01f, 9.473065367e-01f,
        9.559733532e-01f, 9.646862479e-01f, 9.734452904e-01f, 9.822505503e-01f, 9.911020971e-01f,
        1.000000000e+00f};
    unsigned r = rgba & 255, g = (rgba >> 8) & 255, b = (rgba >> 16) & 255;
    const float unit = 1.0f / 255;
    if (srgb) {
        Vec4 c = {linear[r], linear[g], linear[b], (rgba >> 24) * unit};
        return c;
    }
#if defined(__GNUC__) && __BYTE_ORDER__ == __ORDER_LITTLE_ENDIAN__ &&                              \
    (defined(__SSE2__) || defined(__ARM_NEON) || defined(__wasm_simd128__))
    /** Expand the four linear data channels in one vector operation. */
    typedef unsigned char Bytes __attribute__((vector_size(4)));
    typedef float Float4 __attribute__((vector_size(16)));
    Bytes bytes;
    __builtin_memcpy(&bytes, &rgba, sizeof(bytes));
    Float4 channels = __builtin_convertvector(bytes, Float4) * unit;
    Vec4 v;
    __builtin_memcpy(&v, &channels, sizeof(channels));
#else
    Vec4 v = {r * unit, g * unit, b * unit, (rgba >> 24) * unit};
#endif
    return v;
}

static inline Vec4 map_lerp(Vec4 a, Vec4 b, float t) {
    Vec4 result = {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t,
                   a.w + (b.w - a.w) * t};
    return result;
}

static inline Vec4 map_filter_level(const uint32_t* pixels, const Texture* t, float u, float v,
                                    bool srgb, PageFeedback* feedback) {
    float x = map_repeat(u, t->flags);
    float y = map_repeat(v, t->flags >> 2);
    Texture level = map_observe(pixels, *t, x, y, feedback);
    t = &level;
    x *= t->width;
    y *= t->height;
    if (t->flags & 16)
        return map_decode(map_pixel(pixels, t, (int)x, (int)y), srgb);
    /** Wrapped coordinates are non-negative. Only the first half texel floors to -1. */
    int i = (int)(x - .5f) - (x < .5f), j = (int)(y - .5f) - (y < .5f);
    x -= i + .5f;
    y -= j + .5f;
    uint32_t rgba[4];
    map_quad(pixels, t, i, j, rgba);
    Vec4 a = map_lerp(map_decode(rgba[0], srgb), map_decode(rgba[1], srgb), x);
    Vec4 b = map_lerp(map_decode(rgba[2], srgb), map_decode(rgba[3], srgb), x);
    return map_lerp(a, b, y);
}

static inline Vec4 map_level(const uint32_t* pixels, const Texture* t, float u, float v,
                             bool srgb) {
    return map_filter_level(pixels, t, u, v, srgb, NULL);
}

static inline float map_amount(Texture t) {
    return (t.flags & 32u) ? ((t.flags >> 8) & 65535u) / 1024.0f : 1.0f;
}

/** A linear normal mip stores a mean direction. Its squared length
 * estimates how much slope variation went unresolved. Do not apply this
 * to a magnified surface or nearest sampling. Leave room for UNORM8 noise. */
static inline float map_roughness(float rough, Texture t, float span2, float x, float y, float z) {
    if ((t.flags & 16u) || (t.width == 1 && t.height == 1))
        return rough;
    float area = span2 * t.width * t.height;
    float lost = .984375f - (x * x + y * y + z * z);
    if (area <= 1 || lost <= 0 || z <= 0 || rough >= 1)
        return rough;
    /** Add a bounded approximation in squared GGX alpha, before any
     * lighting, importance sampling or secondary ray is evaluated. */
    float amount = map_amount(t);
    float v = fminf(1, area - 1) * fminf(.125f, .25f * lost * amount * amount);
    float a = rough * rough;
    return sqrtf(sqrtf(a * a + (1 - a * a) * v));
}

static inline Vec4 map_sample(const uint32_t* pixels, const Texture* maps, const Mapping* ops,
                              int slot, Vec4 coord, float span0, float span1, const MapCone* cone,
                              PageFeedback* feedback) {
    Texture t = maps[slot];
    float u, v;
    map_coord(&t, &ops[slot], coord, &u, &v);
    bool srgb = slot == 0 || slot == 2;
    float span = t.flags & MAP_UV1 ? span1 : span0;
    float scale = t.flags & MAP_TRANSFORM ? fabsf(ops[slot].uv.z * ops[slot].uv.w) : 1;
    span *= sqrtf(scale * t.width * t.height);
    if (t.flags & 16)
        return map_filter_level(pixels, &t, u, v, srgb, feedback);
    float dx = 0, dy = 0;
    const int count = cone->limit > 1 ? map_kernel(cone, &t, &ops[slot], &span, &dx, &dy) : 1;
    if (span <= 1 && count == 1)
        return map_filter_level(pixels, &t, u, v, srgb, feedback);
    while (span >= 2 && (t.width > 1 || t.height > 1)) {
        span *= .5f;
        map_coarser(&t);
    }
    float blend = t.width == 1 && t.height == 1 ? 0 : log2f(fmaxf(1, span));
    Texture next = t;
    if (blend > 0)
        map_coarser(&next);
    Vec4 result = {0, 0, 0, 0};
    for (int i = 0; i < count; i++) {
        float offset = i + .5f - .5f * count;
        float x = u + offset * dx, y = v + offset * dy;
        Vec4 sample = map_filter_level(pixels, &t, x, y, srgb, feedback);
        if (blend > 0)
            sample = map_lerp(sample, map_filter_level(pixels, &next, x, y, srgb, feedback), blend);
        result = i ? map_lerp(result, sample, 1.f / (i + 1)) : sample;
    }
    return result;
}
#endif
