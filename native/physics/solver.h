#ifndef TENON_PHYSICS_SOLVER_H
#define TENON_PHYSICS_SOLVER_H
#include "../physics.h"
#include "sweep.h"
#include "ground.h"
#ifdef __cplusplus
extern "C" {
#endif
typedef struct {
    int64_t (*create)(int64_t, int32_t, int32_t, double, double, double, double, double, double,
                      double, double, double);
    int32_t (*destroy)(int64_t, int64_t);
    int32_t (*velocity)(int64_t, int64_t, double, double, double, double, double, double);
    int32_t (*impulse)(int64_t, int64_t, double, double, double);
    int32_t (*place)(int64_t, int64_t, double, double, double, double, double, double, double);
    double (*read)(int64_t, int64_t, int32_t);
} TenonBodyAPI;

typedef struct {
    int64_t a, b;
    int32_t type, collide;
    double anchor[3], axis[3], low, high, cone;
} TenonJoint;
enum { TENON_BALL, TENON_WELD, TENON_HINGE, TENON_SLIDER, TENON_DISTANCE, TENON_SWING };
enum { TENON_JOINT_CAP = 4096 };
typedef struct {
    int64_t (*create)(int64_t, const TenonJoint*);
    int32_t (*remove)(int64_t, int64_t);
    int32_t (*drive)(int64_t, int64_t, int32_t, double, double, double, double);
    double (*read)(int64_t, int64_t, int32_t);
} TenonJointAPI;

typedef struct {
    const TenonBodyAPI* body;
    int64_t (*open)(double, double, double);
    void (*close)(int64_t);
    int32_t (*step)(int64_t, double, int32_t);
    double (*ray)(int64_t, double, double, double, double, double, double, int32_t);
    int64_t (*hit)(int64_t);
    void (*sweep)(int64_t, TenonSweep*);
    const TenonJointAPI* joints;
    int64_t (*ground)(int64_t, TenonGround*);
} TenonWorldAPI;

const TenonJointAPI* tenon_joints(int64_t id, int64_t* world);
extern const TenonJointAPI tenon_shared_joints;
extern const TenonJointAPI tenon_jolt_joints;
extern const TenonWorldAPI tenon_shared_world;
extern const TenonWorldAPI tenon_jolt_world;
extern const TenonBodyAPI tenon_jolt_bodies;
#ifdef __cplusplus
}
#endif
#endif
