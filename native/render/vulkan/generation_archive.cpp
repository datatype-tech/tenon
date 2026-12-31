#include "generation_internal.hpp"
#include <cstdio>
#include <cstring>
#include <utility>

/** Derive a separate image name for every interpolation slot before a selected real frame.
 * @param frame Current evaluated frame, before presentation.
 * @param path The numbered PNG path for this frame. The caller retains ownership.
 */
bool generation_request(const Frame* frame, const char* path) {
    const auto* n = frame && frame->gpu ? frame->gpu->ngx : nullptr;
    auto* gen = n ? n->generation : nullptr;
    if (!gen || !path || gen->presented == n->serial)
        return false;
    const size_t size = std::strlen(path);
    if (size <= 4 || size > 65535 || std::strcmp(path + size - 4, ".png"))
        return false;
    std::unique_ptr<char[]> name(new (std::nothrow) char[size + 4]);
    if (!name)
        return false;
    std::memcpy(name.get(), path, size - 4);
    std::memcpy(name.get() + size - 4, ".g0.png", 8);
    gen->digit = size - 2;
    gen->requested = n->serial;
    gen->capture = std::move(name);
    return true;
}

/** Both paths retain the interpolated image in TRANSFER_SRC_OPTIMAL. Direct presentation
 * needs a separate copy only when explicitly armed. The SDL path already has these bytes.
 */
bool generation_store(Gpu* g, Generation& gen, unsigned slot, bool direct) {
    auto& image = gen.output;
    const auto width = image.extent.width, height = image.extent.height;
    if (!slot || slot > 5 || !width || !height || width > 8192 || height > 8192)
        return false;
    const size_t count = (size_t)width * height;
    if (direct && !surface_readback(g, &image, 4))
        return false;
    auto* rgba = static_cast<const uint8_t*>(image.staging.mapped);
    std::unique_ptr<uint8_t[]> rgb(new (std::nothrow) uint8_t[count * 3]);
    if (!rgba || !rgb)
        return false;
    for (size_t k = 0; k < count; ++k)
        std::memcpy(rgb.get() + 3 * k, rgba + 4 * k, 3);
    gen.capture[gen.digit] = static_cast<char>('0' + slot);
    if (!generation_png(gen.capture.get(), rgb.get(), (int)width, (int)height)) {
        std::fprintf(stderr, "Tenon NGX: cannot archive generated frame %s\n", gen.capture.get());
        return false;
    }
    if (std::getenv("TENON_NGX_TRACE"))
        std::fprintf(stderr, "Tenon NGX: archived serial=%llu slot=%u\n",
                     (unsigned long long)gen.requested, slot);
    return true;
}
