#include "motion.h"
#include "pose_fit.h"

/** All platforms send one compact rig synchronously. The scratch space owns no
 * pointers, requires no per-frame allocation and cannot cross a thread boundary. */
static _Thread_local PoseSolver body;
static _Thread_local bool accepting;

static bool point_ok(ArmVec v) {
    return fabs(v.x) <= 1e8 && fabs(v.y) <= 1e8 && fabs(v.z) <= 1e8;
}

int32_t tenon_motion_start(int32_t iterations, double travel, double pull, double tolerance) {
    body.ready = false;
    accepting = iterations >= 1 && iterations <= 64 && travel >= 0 && travel <= 1e6 && pull >= 0 &&
                pull <= 1 && tolerance >= 1e-7 && tolerance <= 1;
    if (!accepting)
        return 0;
    body.count = body.pins = 0;
    body.hinges = false;
    body.iterations = iterations;
    body.travel = travel;
    body.pull = pull;
    body.tolerance = tolerance;
    body.scale = 0;
    body.shift = (ArmVec){0};
    return 1;
}

/** The first submitted joint is the root. All further parents must be present.
 * @param stiffness Fraction of the joint response to suppress, in [0,1].
 * @param angle Allowed rotation relative to the incoming animation in radians.
 */
int32_t tenon_motion_limb(int32_t parent, double x, double y, double z, double qx, double qy,
                          double qz, double qw, double stiffness, double angle) {
    ArmVec offset = {x, y, z};
    ArmQuat q = {{qx, qy, qz}, qw};
    double d = dot(q.v, q.v) + qw * qw;
    if (!accepting || body.count >= POSE_JOINTS || body.pins ||
        (body.count ? parent < 0 || parent >= body.count : parent != -1) || !point_ok(offset) ||
        !(d > 1e-14 && d <= 1e16) ||
        !(stiffness >= 0 && stiffness <= 1 && angle >= 0 && angle <= 3.141592653589794)) {
        accepting = false;
        return 0;
    }
    double radius = parent < 0 ? 0 : body.bone[parent].length + norm(offset);
    double freedom = angle > 0 ? 1 - stiffness : 0;
    q = normalized(q);
    body.bone[body.count++] = (PoseJoint){.parent = parent,
                                          .offset = offset,
                                          .base = q,
                                          .local = q,
                                          .freedom = freedom * freedom,
                                          .angle = angle,
                                          .length = radius};
    return 1;
}

/** Optional component limits relative to the submitted animated orientation.
 * Reject a stale submission before reading the corresponding joint.
 */
int32_t tenon_motion_axes(int32_t node, double lx, double ly, double lz, double hx, double hy,
                          double hz) {
    const double pi = 3.141592653589794;
    if (!accepting || node < 0 || node >= body.count || body.pins ||
        body.bone[node].range.enabled ||
        !(lx >= -pi && lx <= 0 && ly >= -pi && ly <= 0 && lz >= -pi && lz <= 0 && hx >= 0 &&
          hx <= pi && hy >= 0 && hy <= pi && hz >= 0 && hz <= pi)) {
        accepting = false;
        return 0;
    }
    PoseJoint* joint = &body.bone[node];
    joint->range = (PoseRange){{lx, ly, lz}, {hx, hy, hz}, true};
    int degrees = (lx < hx) + (ly < hy) + (lz < hz);
    if (!degrees)
        joint->freedom = 0;
    if (degrees == 1)
        body.hinges = true;
    return 1;
}

/** A zero influence leaves the entire branch free. Only active targets enter
 * the linear system. Terminal orientation locks are checked after assembly. */
int32_t tenon_motion_pin(int32_t node, double x, double y, double z, double weight, int32_t bend,
                         double px, double py, double pz, int32_t lock) {
    ArmVec goal = {x, y, z}, pole = {px, py, pz};
    if (!accepting || node < 1 || node >= body.count || !point_ok(goal) || !point_ok(pole) ||
        (unsigned)bend > 1 || (unsigned)lock > 1 || !(weight >= 0 && weight <= 1)) {
        accepting = false;
        return 0;
    }
    if (!weight)
        return 1;
    for (int i = 0; i < body.pins; ++i)
        if (body.pin[i].node == node)
            accepting = false;
    if (!accepting || body.pins == POSE_PINS || body.bone[node].length < 1e-7) {
        accepting = false;
        return 0;
    }
    for (int k = body.bone[node].parent; k >= 0; k = body.bone[k].parent)
        body.bone[k].branches |= 1u << body.pins;
    body.scale = fmax(body.scale, body.bone[node].length);
    body.pin[body.pins++] = (PosePin){.node = node,
                                      .goal = goal,
                                      .pole = pole,
                                      .weight = weight,
                                      .bend = bend != 0,
                                      .lock = lock != 0};
    return 1;
}

int32_t tenon_motion_fit(void) {
    if (!accepting || !body.count)
        return -1;
    accepting = false;
    for (int i = 0; i < body.pins; ++i)
        if (body.pin[i].lock && body.bone[body.pin[i].node].branches)
            return -1;
    int result = fit(&body);
    body.ready = result >= 0;
    return result;
}

/** Return the root offset or an unchanged local bone offset, then rotation XYZW. */
double tenon_motion_result(int32_t node, int32_t field) {
    if (!body.ready || node < 0 || node >= body.count || (unsigned)field > 6)
        return NAN;
    const PoseJoint* bone = &body.bone[node];
    if (field < 3)
        return component(node ? bone->offset : bone->point, field);
    return field == 6 ? bone->local.w : component(bone->local.v, field - 3);
}

double tenon_motion_gap(int32_t goal) {
    if (!body.ready || goal < 0 || goal >= body.pins)
        return NAN;
    const PosePin* p = &body.pin[goal];
    return norm(sub(body.bone[p->node].point, p->target));
}
