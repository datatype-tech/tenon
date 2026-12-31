#include "world.hpp"
#include <Jolt/Physics/Body/BodyLock.h>
#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseQuery.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <limits>

using namespace JPH;

namespace {
struct CastCollector final : CollideShapeBodyCollector {
    tenon::World& world;
    TenonSweep* cast;
    CastCollector(tenon::World& w, TenonSweep* q) : world(w), cast(q) {
    }

    void AddHit(const BodyID& id) override {
        const BodyLockRead lock(world.system.GetBodyLockInterface(), id);
        if (!lock.Succeeded())
            return;
        const Body& body = lock.GetBody();
        const Shape* shape = body.GetShape();
        const int64_t key = int64_t(body.GetUserData());
        const int moving = !body.IsStatic();
        if (key == cast->ignore || (cast->layer >= 0 && moving != cast->layer))
            return;
        double half[3];
        int kind;
        switch (shape->GetSubType()) {
        case EShapeSubType::Mesh: {
            auto terrain = world.grounds.find(key);
            if (terrain != world.grounds.end())
                tenon_ground_cast(cast, key, terrain->second);
            return;
        }
        case EShapeSubType::Box: {
            kind = 0;
            const auto size = static_cast<const BoxShape*>(shape)->GetHalfExtent();
            half[0] = size.GetX();
            half[1] = size.GetY();
            half[2] = size.GetZ();
            break;
        }
        case EShapeSubType::Sphere:
            kind = 1;
            half[0] = half[1] = half[2] = static_cast<const SphereShape*>(shape)->GetRadius();
            break;
        case EShapeSubType::Capsule: {
            kind = 2;
            const auto* capsule = static_cast<const CapsuleShape*>(shape);
            half[0] = half[2] = capsule->GetRadius();
            half[1] = half[0] + capsule->GetHalfHeightOfCylinder();
            break;
        }
        default:
            return;
        }
        auto p = body.GetPosition();
        auto r = body.GetRotation();
        double position[3] = {p.GetX(), p.GetY(), p.GetZ()};
        double rotation[4] = {r.GetX(), r.GetY(), r.GetZ(), r.GetW()};
        double inv = 1.0 / std::sqrt(rotation[0] * rotation[0] + rotation[1] * rotation[1] +
                                     rotation[2] * rotation[2] + rotation[3] * rotation[3]);
        for (double& c : rotation)
            c *= inv;
        tenon_sweep_candidate(cast, key, kind, moving, position, rotation, half);
    }
};
} /** namespace */

void tenon_sweep_jolt(int64_t id, TenonSweep* cast) {
    auto w = tenon::lookup(id);
    if (!w)
        return;
    CastCollector collector(*w, cast);
    /** Round the query outwards when converting to Jolt's float broad phase. */
    Vec3 low, high;
    for (int i = 0; i < 3; ++i) {
        low.SetComponent(
            i, std::nextafter(float(cast->low[i]), -std::numeric_limits<float>::infinity()));
        high.SetComponent(
            i, std::nextafter(float(cast->high[i]), std::numeric_limits<float>::infinity()));
    }
    w->system.GetBroadPhaseQuery().CollideAABox(AABox(low, high), collector);
    w->hit = cast->hit;
}
