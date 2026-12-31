#include "world.hpp"
#include <Jolt/Physics/Body/BodyCreationSettings.h>
#include <Jolt/Physics/Collision/Shape/BoxShape.h>
#include <Jolt/Physics/Collision/Shape/SphereShape.h>
#include <Jolt/Physics/Collision/Shape/CapsuleShape.h>

using namespace JPH;

static int64_t solver_create(int64_t id, int32_t shape, int32_t motion, double x, double y,
                             double z, double u, double v, double w, double mass, double friction,
                             double restitution) {
    auto world = tenon::lookup(id);
    if (!world || !tenon::valid(x, y, z) || !(u >= 0.0001 && u <= 1e4) ||
        (shape != 1 && !(v >= 0.0001 && v <= 1e4)) || (shape == 0 && !(w >= 0.0001 && w <= 1e4)) ||
        motion < 0 || motion > 2 ||
        !(friction >= 0 && friction <= 10 && restitution >= 0 && restitution <= 1) ||
        (motion == 1 && !(mass >= 1e-6 && mass <= 1e8)))
        return 0;
    RefConst<Shape> geometry;
    if (shape == 0)
        geometry = new BoxShape(Vec3(u, v, w) * 0.5f, 0.0f);
    else if (shape == 1)
        geometry = new SphereShape(float(u));
    else if (shape == 2)
        geometry = new CapsuleShape(float(v * 0.5), float(u));
    else
        return 0;
    const EMotionType types[] = {EMotionType::Static, EMotionType::Dynamic, EMotionType::Kinematic};
    BodyCreationSettings settings(geometry, RVec3(x, y, z), Quat::sIdentity(), types[motion],
                                  motion == 0 ? 0 : 1);
    settings.mFriction = float(friction);
    settings.mRestitution = float(restitution);
    settings.mUserData = ++world->last;
    if (motion == 1) {
        settings.mOverrideMassProperties = EOverrideMassProperties::CalculateInertia;
        settings.mMassPropertiesOverride.mMass = float(mass);
        settings.mMotionQuality = EMotionQuality::LinearCast;
    }
    auto body = world->api().CreateAndAddBody(settings, motion == 0 ? EActivation::DontActivate
                                                                    : EActivation::Activate);
    if (body.IsInvalid())
        return 0;
    world->bodies.emplace(world->last, body);
    return world->last;
}

static int32_t solver_destroy(int64_t id, int64_t key) {
    auto w = tenon::lookup(id);
    if (!w || !w->valid(key))
        return 0;
    w->erase(key);
    return 1;
}

static int32_t solver_velocity(int64_t id, int64_t key, double x, double y, double z, double ax,
                               double ay, double az) {
    auto w = tenon::lookup(id);
    if (!w || !w->valid(key) || !tenon::valid(x, y, z) || !tenon::valid(ax, ay, az))
        return 0;
    auto body = w->bodies.at(key);
    if (w->api().GetMotionType(body) == EMotionType::Static)
        return 0;
    w->api().SetLinearAndAngularVelocity(body, Vec3(x, y, z), Vec3(ax, ay, az));
    return 1;
}

static int32_t solver_impulse(int64_t id, int64_t key, double x, double y, double z) {
    auto w = tenon::lookup(id);
    if (!w || !w->valid(key) || !tenon::valid(x, y, z))
        return 0;
    auto body = w->bodies.at(key);
    if (w->api().GetMotionType(body) != EMotionType::Dynamic)
        return 0;
    w->api().AddImpulse(body, Vec3(x, y, z));
    return 1;
}

static int32_t solver_place(int64_t id, int64_t key, double x, double y, double z, double qx,
                            double qy, double qz, double qw) {
    auto w = tenon::lookup(id);
    Quat rotation(qx, qy, qz, qw);
    if (!w || !w->valid(key) || !tenon::valid(x, y, z) || !rotation.IsNormalized() ||
        w->grounds.count(key))
        return 0;
    auto body = w->bodies.at(key);
    w->api().SetPositionAndRotation(body, RVec3(x, y, z), rotation,
                                    w->api().GetMotionType(body) == EMotionType::Static
                                        ? EActivation::DontActivate
                                        : EActivation::Activate);
    return 1;
}

static double solver_read(int64_t id, int64_t key, int32_t field) {
    auto w = tenon::lookup(id);
    if (!w || !w->valid(key) || field < 0 || field > 13)
        return NAN;
    auto body = w->bodies.at(key);
    if (field == 13) {
        const auto motion = w->api().GetMotionType(body);
        return motion == EMotionType::Static ? 0 : motion == EMotionType::Dynamic ? 1 : 2;
    }
    if (field < 3)
        return w->api().GetPosition(body)[field];
    if (field < 7)
        return w->api().GetRotation(body).GetXYZW()[field - 3];
    if (field < 10)
        return w->api().GetLinearVelocity(body)[field - 7];
    return w->api().GetAngularVelocity(body)[field - 10];
}

const TenonBodyAPI tenon_jolt_bodies = {solver_create,  solver_destroy, solver_velocity,
                                        solver_impulse, solver_place,   solver_read};
