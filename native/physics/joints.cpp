#include "world.hpp"
#include <algorithm>
#include <Jolt/Physics/Body/BodyLock.h>

using namespace JPH;
namespace tenon {
/** The listener is installed only while at least one connected pair opts out of contact. */
ValidateResult JointBook::OnContactValidate(const Body& a, const Body& b, RVec3Arg,
                                            const CollideShapeResult&) {
    auto x = int64_t(a.GetUserData()), y = int64_t(b.GetUserData());
    return ignored.count(std::minmax(x, y)) ? ValidateResult::RejectAllContactsForThisBodyPair
                                            : ValidateResult::AcceptAllContactsForThisBodyPair;
}

void JointBook::filter(World& world, const TenonJoint& s, int delta) {
    if (s.collide)
        return;
    const auto pair = std::minmax(s.a, s.b);
    int& count = ignored[pair];
    count += delta;
    if (!count)
        ignored.erase(pair);
    world.system.SetContactListener(ignored.empty() ? nullptr : this);
    world.api().InvalidateContactCache(world.bodies.at(s.a));
    world.api().InvalidateContactCache(world.bodies.at(s.b));
}

int64_t JointBook::add(World& w, const TenonJoint& s) {
    if (links.size() == TENON_JOINT_CAP || serial == INT64_MAX || !w.valid(s.a) || !w.valid(s.b))
        return 0;
    if (w.api().GetMotionType(w.bodies.at(s.a)) != EMotionType::Dynamic &&
        w.api().GetMotionType(w.bodies.at(s.b)) != EMotionType::Dynamic)
        return 0;
    auto value = constrain(w, s);
    if (!value)
        return 0;
    links.emplace(++serial, Link{s, value});
    filter(w, s, 1);
    w.system.AddConstraint(value);
    w.api().ActivateConstraint(value);
    return serial;
}

Link* JointBook::find(int64_t key) {
    auto iter = links.find(key);
    return iter == links.end() ? nullptr : &iter->second;
}

/** A slow motor can fall below Jolt's normal sleep threshold. Release its hold
 * only after the last drive on this body has stopped or detached. */
void JointBook::power(World& w, Link& link, bool enabled) {
    if (link.powered == enabled)
        return;
    link.powered = enabled;
    for (auto key : {link.spec.a, link.spec.b}) {
        auto id = w.bodies.at(key);
        BodyLockWrite lock(w.system.GetBodyLockInterface(), id);
        if (!lock.Succeeded() || !lock.GetBody().IsDynamic())
            continue;
        int& count = motors[key];
        if (enabled) {
            if (++count == 1)
                lock.GetBody().SetAllowSleeping(false);
        } else if (--count == 0) {
            lock.GetBody().SetAllowSleeping(true);
            motors.erase(key);
        }
    }
}

bool JointBook::erase(World& w, int64_t key) {
    auto* link = find(key);
    if (!link)
        return false;
    power(w, *link, false);
    w.api().ActivateConstraint(link->value);
    w.system.RemoveConstraint(link->value);
    filter(w, link->spec, -1);
    links.erase(key);
    return true;
}

void JointBook::detach(World& w, int64_t body) {
    for (auto iter = links.begin(); iter != links.end();) {
        auto current = iter++;
        const auto& s = current->second.spec;
        if (s.a == body || s.b == body)
            erase(w, current->first);
    }
}

void JointBook::clear(World& w) {
    while (!links.empty())
        erase(w, links.begin()->first);
}
} /** namespace tenon */

static int64_t create(int64_t id, const TenonJoint* s) {
    auto* w = tenon::lookup(id);
    return w ? w->joints.add(*w, *s) : 0;
}

static int32_t remove_joint(int64_t id, int64_t key) {
    auto* w = tenon::lookup(id);
    return w && w->joints.erase(*w, key);
}

static int32_t drive(int64_t id, int64_t key, int32_t mode, double target, double cap, double hz,
                     double damping) {
    auto* w = tenon::lookup(id);
    auto* link = w ? w->joints.find(key) : nullptr;
    if (!link || !link->drive(mode, target, cap, hz, damping))
        return 0;
    w->joints.power(*w, *link, mode != 0);
    w->api().ActivateConstraint(link->value);
    return 1;
}

static double read_joint(int64_t id, int64_t key, int32_t field) {
    auto* w = tenon::lookup(id);
    auto* link = w ? w->joints.find(key) : nullptr;
    return link ? link->read(field, w->joints.dt) : NAN;
}

const TenonJointAPI tenon_jolt_joints = {create, remove_joint, drive, read_joint};
