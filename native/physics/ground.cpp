#include "world.hpp"
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Collision/Shape/MeshShape.h>
#include <limits>

using namespace JPH;

/** Share the render diagonal without rounding an odd sample count to a
 * power of two. Vertex positions are relative to the body to retain precision. */
int64_t tenon_ground_jolt(int64_t id, TenonGround* g) {
    auto world = tenon::lookup(id);
    if (!world || world->last == std::numeric_limits<int64_t>::max())
        return 0;
    VertexList points;
    IndexedTriangleList faces;
    const uint32_t n = g->cells, stride = n + 1;
    const bool flip = g->ux * g->vz < g->uz * g->vx;
    points.reserve(stride * stride);
    faces.reserve(2 * n * n);
    for (uint32_t j = 0; j <= n; j++) {
        for (uint32_t i = 0; i <= n; i++) {
            const double a = (i - n * 0.5) * g->dx, b = (j - n * 0.5) * g->dz;
            const uint32_t k = j * stride + i;
            points.emplace_back(float(a * g->ux + b * g->vx), float(g->y[k]),
                                float(a * g->uz + b * g->vz));
            if (i == n || j == n)
                continue;
            const uint32_t opposite = k + stride + 1;
            faces.emplace_back(k, k + (flip ? 1 : stride), opposite, 0);
            faces.emplace_back(k, opposite, k + (flip ? stride : 1), 0);
        }
    }
    MeshShapeSettings mesh(std::move(points), std::move(faces));
    auto result = mesh.Create();
    if (result.HasError())
        return 0;
    const auto* p = g->origin;
    BodyCreationSettings body(result.Get(), RVec3(p[0], p[1], p[2]), Quat::sIdentity(),
                              EMotionType::Static, 0);
    body.mFriction = float(g->friction);
    body.mRestitution = float(g->bounce);
    body.mUserData = ++world->last;
    auto key = world->api().CreateAndAddBody(body, EActivation::DontActivate);
    if (key.IsInvalid())
        return 0;
    world->bodies.emplace(world->last, key);
    world->grounds.emplace(world->last, g);
    return world->last;
}
