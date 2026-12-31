#include "body.h"
#include "physics/solver.h"

/** Enforce identical input domains before dispatching to Jolt or the portable solver. */
int64_t tenon_physics_joint(int64_t id, int64_t a, int64_t b, int32_t type, int32_t collide,
                            double x, double y, double z, double u, double v, double w, double low,
                            double high, double cone) {
    int64_t world;
    const TenonJointAPI* ops = tenon_joints(id, &world);
    const double pi = 3.141592653589793;
    if (!ops || a <= 0 || b <= 0 || a == b || (unsigned)type > TENON_SWING ||
        (unsigned)collide > 1 || !valid3(x, y, z) || !valid3(u, v, w) ||
        !(low >= -1e5 && low <= high && high <= 1e5 && cone >= 0 && cone <= pi))
        return 0;
    if (type == TENON_DISTANCE) {
        if (low < 0 || high < 1e-5)
            return 0;
    } else if (type >= TENON_HINGE) {
        double size = sqrt(u * u + v * v + w * w);
        if (size < 1e-7 || low > 0 || high < 0 || (type != TENON_SWING && high - low < 1e-6) ||
            (type != TENON_SLIDER && (low < -pi || high > pi)))
            return 0;
        u /= size;
        v /= size;
        w /= size;
    } else {
        u = 1;
        v = w = 0;
    }
    TenonJoint joint = {a, b, type, collide, {x, y, z}, {u, v, w}, low, high, cone};
    return ops->create(world, &joint);
}

int32_t tenon_physics_unlink(int64_t id, int64_t key) {
    int64_t world;
    const TenonJointAPI* ops = tenon_joints(id, &world);
    return ops && key > 0 && ops->remove(world, key);
}

int32_t tenon_physics_drive(int64_t id, int64_t key, int32_t mode, double target, double cap,
                            double hz, double damping) {
    int64_t world;
    const TenonJointAPI* ops = tenon_joints(id, &world);
    if (!ops || key <= 0 || (unsigned)mode > 2 || fabs(target) > 1e5 || !isfinite(target) ||
        !(cap >= 0 && cap <= 1e9 && hz >= 0 && hz <= 1000 && damping >= 0 && damping <= 20) ||
        (mode && cap == 0) || (mode == 2 && hz == 0))
        return 0;
    return ops->drive(world, key, mode, target, cap, hz, damping);
}

double tenon_physics_joint_read(int64_t id, int64_t key, int32_t field) {
    int64_t world;
    const TenonJointAPI* ops = tenon_joints(id, &world);
    return ops && key > 0 && (unsigned)field < 3 ? ops->read(world, key, field) : NAN;
}
