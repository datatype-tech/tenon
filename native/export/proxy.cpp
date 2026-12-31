#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <meshoptimizer.h>
#include <vector>

namespace {
struct Vertex {
    float p[3], normal[3];
};
static_assert(sizeof(Vertex) == 24, "packed glTF position and normal");

struct Result {
    uint32_t vertices, indices;
    float error, lo[3], hi[3];
};

/** Import the posed triangles emitted by the snapshot writer, dropping texture coordinates. */
bool unpack(const unsigned char* src, size_t stride, std::vector<Vertex>& data) {
    for (Vertex& v : data) {
        std::memcpy(&v, src, sizeof(v));
        for (unsigned k = 0; k < 3; ++k)
            if (!std::isfinite(v.p[k]) || std::abs(v.p[k]) > 1.e9f || !std::isfinite(v.normal[k]) ||
                std::abs(v.normal[k]) > 1.001f)
                return false;
        src += stride;
    }
    return true;
}
} /** namespace */

/**
 * Generate a single indexed distant draw in world space. Exact duplicates share a vertex.
 * Material boundaries are separated by the caller, and simplification retains normal seams.
 * @param src Triangle list from one snapshot material.
 * @param bytes Input buffer length, in bytes.
 * @param stride Snapshot vertex stride including optional secondary texture coordinates.
 * @param goal Target triangle count. The geometric tolerance takes priority.
 * @param tolerance Maximum simplification error in world units.
 * @param dst Position and normal pairs, with capacity for every input vertex.
 * @param indices Triangle indices, with capacity for every input vertex.
 * @param result Output counts, reported approximation error and the final bounds.
 * @return One on success or zero on invalid input or allocation failure.
 */
extern "C" int tenon_world_proxy(const unsigned char* src, size_t bytes, unsigned stride,
                                 size_t goal, float tolerance, void* dst, unsigned* indices,
                                 Result* result) try {
    if (!src || !indices || !dst || !result || (stride != 48 && stride != 56) || !bytes ||
        bytes % (stride * 3) || bytes > 128u * 1024 * 1024 || !goal || goal > bytes / stride / 3 ||
        !(tolerance >= 0 && tolerance <= 10000))
        return 0;
    const size_t count = bytes / stride;
    std::vector<Vertex> data(count);
    if (!unpack(src, stride, data))
        return 0;
    std::vector<unsigned> remap(count);
    size_t unique = meshopt_generateVertexRemap(remap.data(), nullptr, count, data.data(), count,
                                                sizeof(Vertex));
    std::vector<Vertex> vertices(unique);
    meshopt_remapVertexBuffer(vertices.data(), data.data(), count, sizeof(Vertex), remap.data());

    const float weights[] = {0.05f, 0.05f, 0.05f};
    unsigned options = meshopt_SimplifyErrorAbsolute | meshopt_SimplifyPreserveFolds;
    float error = 0;
    size_t size = count;
    if (goal * 3 < count)
        size = meshopt_simplifyWithAttributes(
            indices, remap.data(), count, vertices[0].p, unique, sizeof(Vertex), vertices[0].normal,
            sizeof(Vertex), weights, 3, nullptr, goal * 3, tolerance, options, &error);
    if (size == count || !size || !std::isfinite(error) || error > tolerance) {
        std::copy(remap.begin(), remap.end(), indices);
        size = count;
        error = 0;
    }
    size_t n = meshopt_optimizeVertexFetch(data.data(), indices, size, vertices.data(), unique,
                                           sizeof(Vertex));
    result->vertices = static_cast<uint32_t>(n);
    result->indices = static_cast<uint32_t>(size);
    result->error = error;
    for (unsigned k = 0; k < 3; ++k)
        result->lo[k] = result->hi[k] = data[0].p[k];
    for (size_t i = 1; i < n; ++i) {
        for (unsigned k = 0; k < 3; ++k) {
            result->lo[k] = std::min(result->lo[k], data[i].p[k]);
            result->hi[k] = std::max(result->hi[k], data[i].p[k]);
        }
    }
    std::memcpy(dst, data.data(), n * sizeof(Vertex));
    return 1;
} catch (...) {
    return 0;
}
