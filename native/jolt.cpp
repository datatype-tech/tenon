#include "api.h"

#include <Jolt/Jolt.h>
#include <Jolt/Physics/Body/MassProperties.h>
#include <Jolt/RegisterTypes.h>
#include <cfloat>
#include <cmath>

extern "C" int32_t tenon_jolt_abi_ok(void) {
    return JPH::VerifyJoltVersionID();
}

extern "C" double tenon_jolt_box_mass(double x, double y, double z, double density) {
    for (double value : {x, y, z, density})
        if (!(value >= FLT_MIN && value <= FLT_MAX))
            return -1;
    JPH::MassProperties properties;
    properties.SetMassAndInertiaOfSolidBox(
        JPH::Vec3(static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)),
        static_cast<float>(density));
    return std::isfinite(properties.mMass) ? properties.mMass : -1;
}
