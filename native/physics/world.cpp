#include "world.hpp"
#include <cstdlib>
#include <Jolt/Core/Factory.h>
#include <Jolt/RegisterTypes.h>
#include <Jolt/Physics/Collision/RayCast.h>
#include <Jolt/Physics/Collision/CastResult.h>

using namespace JPH;
namespace tenon {
World::World(double gx, double gy, double gz) {
    layers.MapObjectToBroadPhaseLayer(1, BroadPhaseLayer(1));
    pairs.EnableCollision(0, 1);
    pairs.EnableCollision(1, 1);
    filter = std::make_unique<ObjectVsBroadPhaseLayerFilterTable>(layers, 2, pairs, 2);
    system.Init(4096, 0, 16384, 8192, layers, *filter, pairs);
    system.SetGravity(Vec3(gx, gy, gz));
}

void World::erase(int64_t key) {
    joints.detach(*this, key);
    auto id = bodies.at(key);
    api().RemoveBody(id);
    api().DestroyBody(id);
    bodies.erase(key);
    auto terrain = grounds.find(key);
    if (terrain != grounds.end()) {
        std::free(terrain->second);
        grounds.erase(terrain);
    }
    if (hit == key)
        hit = 0;
}

World::~World() {
    joints.clear(*this);
    while (!bodies.empty())
        erase(bodies.begin()->first);
}

static std::unordered_map<int64_t, std::unique_ptr<World>> worlds;
static int64_t next_id;
World* lookup(int64_t id) {
    auto i = worlds.find(id);
    return i != worlds.end() ? i->second.get() : nullptr;
}
} /** namespace tenon */

static int64_t solver_open(double gx, double gy, double gz) {
    using namespace tenon;
    if (!valid(gx, gy, gz) || worlds.size() >= 16 || !VerifyJoltVersionID())
        return 0;
    if (worlds.empty()) {
        RegisterDefaultAllocator();
        Factory::sInstance = new Factory();
        RegisterTypes();
    }
    worlds[++next_id] = std::make_unique<World>(gx, gy, gz);
    return next_id;
}

static void solver_close(int64_t id) {
    if (tenon::worlds.erase(id) && tenon::worlds.empty()) {
        UnregisterTypes();
        delete Factory::sInstance;
        Factory::sInstance = nullptr;
    }
}

static int32_t solver_step(int64_t id, double dt, int32_t steps) {
    auto w = tenon::lookup(id);
    if (!w || !(dt >= 1e-7 && dt <= 0.25) || steps < 1 || steps > 16)
        return 0;
    w->joints.dt = dt / steps;
    return w->system.Update(float(dt), steps, &w->scratch, &w->jobs) == EPhysicsUpdateError::None;
}

static double solver_ray(int64_t id, double x, double y, double z, double dx, double dy, double dz,
                         int32_t layer) {
    auto w = tenon::lookup(id);
    if (!w)
        return -1;
    w->hit = 0;
    if (!tenon::valid(x, y, z) || !tenon::valid(dx, dy, dz) || layer < -1 || layer > 1 ||
        dx * dx + dy * dy + dz * dz < 1e-14)
        return -1;
    RRayCast ray{RVec3(x, y, z), Vec3(dx, dy, dz)};
    RayCastResult hit;
    const auto& query = w->system.GetNarrowPhaseQuery();
    bool ok = layer < 0
                  ? query.CastRay(ray, hit)
                  : query.CastRay(ray, hit, {}, SpecifiedObjectLayerFilter(ObjectLayer(layer)));
    if (!ok)
        return -1;
    w->hit = int64_t(w->api().GetUserData(hit.mBodyID));
    return hit.mFraction;
}

static int64_t solver_hit(int64_t id) {
    auto w = tenon::lookup(id);
    return w ? w->hit : 0;
}

const TenonWorldAPI tenon_jolt_world = {&tenon_jolt_bodies, solver_open,        solver_close,
                                        solver_step,        solver_ray,         solver_hit,
                                        tenon_sweep_jolt,   &tenon_jolt_joints, tenon_ground_jolt};
