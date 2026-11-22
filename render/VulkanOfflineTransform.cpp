#include "render/VulkanOfflineTransform.h"

#include <cmath>

namespace tenon::render {

bool buildOfflineInstanceMatrix(const TenonRenderTransform& transform,
                                float out[3][4]) noexcept
{
    const double x = transform.rotation.x;
    const double y = transform.rotation.y;
    const double z = transform.rotation.z;
    const double w = transform.rotation.w;
    const double length = std::sqrt(x * x + y * y + z * z + w * w);
    if (!std::isfinite(length) || length == 0.0) {
        return false;
    }
    const double nx = x / length;
    const double ny = y / length;
    const double nz = z / length;
    const double nw = w / length;

    const double rotation[3][3] = {
        {1.0 - 2.0 * (ny * ny + nz * nz), 2.0 * (nx * ny - nz * nw),
         2.0 * (nx * nz + ny * nw)},
        {2.0 * (nx * ny + nz * nw), 1.0 - 2.0 * (nx * nx + nz * nz),
         2.0 * (ny * nz - nx * nw)},
        {2.0 * (nx * nz - ny * nw), 2.0 * (ny * nz + nx * nw),
         1.0 - 2.0 * (nx * nx + ny * ny)}};

    const float scale[3] = {transform.scale.x, transform.scale.y,
                            transform.scale.z};
    const float translation[3] = {transform.position.x, transform.position.y,
                                  transform.position.z};
    for (int row = 0; row < 3; ++row) {
        for (int column = 0; column < 3; ++column) {
            out[row][column] =
                static_cast<float>(rotation[row][column] * scale[column]);
        }
        out[row][3] = translation[row];
    }
    return true;
}

} // namespace tenon::render
