#include "world.hpp"
#include <Jolt/Physics/Constraints/PointConstraint.h>
#include <Jolt/Physics/Constraints/FixedConstraint.h>
#include <Jolt/Physics/Constraints/HingeConstraint.h>
#include <Jolt/Physics/Constraints/SliderConstraint.h>
#include <Jolt/Physics/Constraints/DistanceConstraint.h>
#include <Jolt/Physics/Constraints/SwingTwistConstraint.h>
#include <algorithm>

using namespace JPH;
namespace tenon {
/** Both frames share the initial pivot and orientation. Distance uses two anchors. */
TwoBodyConstraint* constrain(World& w, const TenonJoint& j) {
    auto make = [&](auto& s) {
        s.mNumVelocityStepsOverride = 14;
        s.mNumPositionStepsOverride = 5;
        return w.api().CreateConstraint(&s, w.bodies.at(j.a), w.bodies.at(j.b));
    };
    RVec3 origin(j.anchor[0], j.anchor[1], j.anchor[2]);
    if (j.type == TENON_DISTANCE) {
        DistanceConstraintSettings s;
        s.mPoint1 = origin;
        s.mPoint2 = RVec3(j.axis[0], j.axis[1], j.axis[2]);
        s.mMinDistance = float(j.low);
        s.mMaxDistance = float(j.high);
        return make(s);
    }
    Vec3 axis(j.axis[0], j.axis[1], j.axis[2]);
    Vec3 normal = axis.GetNormalizedPerpendicular();
    if (j.type == TENON_BALL) {
        PointConstraintSettings s;
        s.mPoint1 = s.mPoint2 = origin;
        return make(s);
    }
    if (j.type == TENON_WELD) {
        FixedConstraintSettings s;
        s.mPoint1 = s.mPoint2 = origin;
        return make(s);
    }
    if (j.type == TENON_HINGE) {
        HingeConstraintSettings s;
        s.mPoint1 = s.mPoint2 = origin;
        s.mHingeAxis1 = s.mHingeAxis2 = axis;
        s.mNormalAxis1 = s.mNormalAxis2 = normal;
        s.mLimitsMin = float(j.low);
        s.mLimitsMax = float(j.high);
        return make(s);
    }
    if (j.type == TENON_SLIDER) {
        SliderConstraintSettings s;
        s.mPoint1 = s.mPoint2 = origin;
        s.mSliderAxis1 = s.mSliderAxis2 = axis;
        s.mNormalAxis1 = s.mNormalAxis2 = normal;
        s.mLimitsMin = float(j.low);
        s.mLimitsMax = float(j.high);
        return make(s);
    }
    SwingTwistConstraintSettings s;
    s.mPosition1 = s.mPosition2 = origin;
    s.mTwistAxis1 = s.mTwistAxis2 = axis;
    s.mPlaneAxis1 = s.mPlaneAxis2 = normal;
    s.mNormalHalfConeAngle = s.mPlaneHalfConeAngle = float(j.cone);
    s.mTwistMinAngle = float(j.low);
    s.mTwistMaxAngle = float(j.high);
    return make(s);
}

bool Link::drive(int mode, float target, float cap, float frequency, float damping) {
    auto configure = [&](auto& c) {
        auto& motor = c.GetMotorSettings();
        motor.SetForceLimit(cap);
        motor.SetTorqueLimit(cap);
        motor.mSpringSettings.mFrequency = frequency;
        motor.mSpringSettings.mDamping = damping;
        c.SetMotorState(!mode       ? EMotorState::Off
                        : mode == 1 ? EMotorState::Velocity
                                    : EMotorState::Position);
    };
    if (mode == 2)
        target = std::clamp(target, float(spec.low), float(spec.high));
    if (spec.type == TENON_HINGE) {
        auto& c = static_cast<HingeConstraint&>(*value);
        configure(c);
        if (mode == 1)
            c.SetTargetAngularVelocity(target);
        if (mode == 2)
            c.SetTargetAngle(target);
    } else if (spec.type == TENON_SLIDER) {
        auto& c = static_cast<SliderConstraint&>(*value);
        configure(c);
        if (mode == 1)
            c.SetTargetVelocity(target);
        if (mode == 2)
            c.SetTargetPosition(target);
    } else {
        return false;
    }
    return true;
}

static double magnitude(const TwoBodyConstraint& value, int kind) {
    switch (kind) {
    case TENON_BALL:
        return static_cast<const PointConstraint&>(value).GetTotalLambdaPosition().Length();
    case TENON_WELD:
        return static_cast<const FixedConstraint&>(value).GetTotalLambdaPosition().Length();
    case TENON_HINGE:
        return static_cast<const HingeConstraint&>(value).GetTotalLambdaPosition().Length();
    case TENON_DISTANCE:
        return std::abs(static_cast<const DistanceConstraint&>(value).GetTotalLambdaPosition());
    case TENON_SLIDER: {
        const auto& c = static_cast<const SliderConstraint&>(value);
        return std::hypot(c.GetTotalLambdaPosition().Length(),
                          c.GetTotalLambdaMotor() + c.GetTotalLambdaPositionLimits());
    }
    default:
        return static_cast<const SwingTwistConstraint&>(value).GetTotalLambdaPosition().Length();
    }
}

double Link::read(int field, double dt) const {
    if (field == 1)
        return dt > 0 ? magnitude(*value, spec.type) / dt : 0;
    if (spec.type == TENON_SWING) {
        Quat q = static_cast<const SwingTwistConstraint&>(*value).GetRotationInConstraintSpace();
        if (field == 2)
            return q.GetRotationAngle(Vec3::sAxisX());
        return std::acos(std::clamp((q * Vec3::sAxisX()).GetX(), -1.0f, 1.0f));
    }
    if (field == 2)
        return NAN;
    if (spec.type == TENON_HINGE)
        return static_cast<const HingeConstraint&>(*value).GetCurrentAngle();
    if (spec.type == TENON_SLIDER)
        return static_cast<const SliderConstraint&>(*value).GetCurrentPosition();
    RVec3 p = value->GetBody1()->GetCenterOfMassTransform() *
              value->GetConstraintToBody1Matrix().GetTranslation();
    RVec3 q = value->GetBody2()->GetCenterOfMassTransform() *
              value->GetConstraintToBody2Matrix().GetTranslation();
    return (q - p).Length();
}
} /** namespace tenon */
