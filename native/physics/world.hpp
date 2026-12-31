#pragma once
#include "joints.hpp"
#include <Jolt/Jolt.h>
#include <Jolt/Core/JobSystemSingleThreaded.h>
#include <Jolt/Physics/PhysicsSystem.h>
#include <Jolt/Physics/Collision/BroadPhase/BroadPhaseLayerInterfaceTable.h>
#include <Jolt/Physics/Collision/BroadPhase/ObjectVsBroadPhaseLayerFilterTable.h>
#include <Jolt/Physics/Collision/ObjectLayerPairFilterTable.h>
#include <cmath>
#include <memory>
#include <unordered_map>

namespace tenon {
struct World {
    JPH::BroadPhaseLayerInterfaceTable layers{2, 2};
    JPH::ObjectLayerPairFilterTable pairs{2};
    std::unique_ptr<JPH::ObjectVsBroadPhaseLayerFilterTable> filter;
    JPH::TempAllocatorMalloc scratch;
    JPH::JobSystemSingleThreaded jobs{JPH::cMaxPhysicsJobs};
    JointBook joints;
    JPH::PhysicsSystem system;
    std::unordered_map<int64_t, JPH::BodyID> bodies;
    std::unordered_map<int64_t, TenonGround*> grounds;
    int64_t last = 0;
    int64_t hit = 0;

    World(double gx, double gy, double gz);
    ~World();
    JPH::BodyInterface& api() {
        return system.GetBodyInterface();
    }
    bool valid(int64_t key) const {
        return bodies.count(key) != 0;
    }
    void erase(int64_t key);
};
World* lookup(int64_t id);
inline bool valid(double x, double y, double z) {
    return std::abs(x) <= 1e6 && std::abs(y) <= 1e6 && std::abs(z) <= 1e6;
}
} /** namespace tenon */
