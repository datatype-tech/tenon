#pragma once
#include "solver.h"
#include <Jolt/Jolt.h>
#include <Jolt/Physics/Collision/ContactListener.h>
#include <Jolt/Physics/Constraints/TwoBodyConstraint.h>
#include <map>
#include <utility>

namespace tenon {
struct World;

/** Store public body keys, independent of Jolt's internal sequence numbers. */
struct Link {
    TenonJoint spec;
    JPH::Ref<JPH::TwoBodyConstraint> value;
    bool powered = false;
    double read(int field, double dt) const;
    bool drive(int mode, float target, float cap, float frequency, float damping);
};

class JointBook final : public JPH::ContactListener {
    std::map<int64_t, Link> links;
    std::map<std::pair<int64_t, int64_t>, int> ignored;
    std::map<int64_t, int> motors;
    int64_t serial = 0;

    void filter(World& world, const TenonJoint& spec, int delta);
    JPH::ValidateResult OnContactValidate(const JPH::Body& a, const JPH::Body& b, JPH::RVec3Arg,
                                          const JPH::CollideShapeResult&) override;

  public:
    double dt = 0;
    int64_t add(World& world, const TenonJoint& spec);
    Link* find(int64_t key);
    void power(World& world, Link& link, bool enabled);
    bool erase(World& world, int64_t key);
    void detach(World& world, int64_t body);
    void clear(World& world);
};

JPH::TwoBodyConstraint* constrain(World& world, const TenonJoint& joint);
} /** namespace tenon */
