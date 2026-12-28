#include "../rays.h"
#include "scene.h"
#include "refit.h"
#include "cutout.h"
#include <embree4/rtcore.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

void tenon_cutout(const struct RTCFilterFunctionNArguments* args);

struct Bvh {
    bool masked;
    RTCDevice device;
    RTCScene scene;
    RTCGeometry mesh;
    uint32_t primitive, triangles, refits;
    uintptr_t address;
    RefitSample reference[REFIT_SAMPLES];
    int64_t version;
    float fields[20];
};

// The committed RTC handles are borrowed. Only the most recent hit is mutable.
Bvh* cpu_tile_bvh(const Bvh* shared) {
    Bvh* tile = malloc(sizeof(*tile));
    if (tile) *tile = *shared;
    return tile;
}

RTCScene cpu_scene(Bvh* tree) {
    return tree ? tree->scene : NULL;
}

static void release_mesh(Bvh* tree) {
    if (tree->scene)
        rtcReleaseScene(tree->scene);
    if (tree->mesh)
        rtcReleaseGeometry(tree->mesh);
    tree->scene = NULL;
    tree->mesh = NULL;
    tree->address = 0;
    tree->refits = 0;
}

void cpu_destroy(Bvh* tree) {
    if (!tree)
        return;
    release_mesh(tree);
    if (tree->device)
        rtcReleaseDevice(tree->device);
    free(tree);
}

int cpu_prepare_scene(Frame* f) {
    if (!f || !f->triangles)
        return 0;
    if (!f->bvh) {
        f->bvh = calloc(1, sizeof(Bvh));
        if (!f->bvh)
            return 0;
    }
    Bvh* b = f->bvh;
    if (!b->device)
        b->device = rtcNewDevice(NULL);
    if (!b->device)
        return 0;
    // Triangle soup uses a permanent identity index buffer. When its size and
    // storage stay fixed only positions and interpolated attributes change.
    if (b->masked == f->masked && b->triangles == f->triangles && b->address == (uintptr_t)f->vertices && b->scene && b->mesh) {
        if (b->version == f->revision)
            return 1;
        // Limit accumulated overlap after large or discontinuous deformations.
        if (b->refits < 48 && coherent(f, b->reference, false)) {
            rtcUpdateGeometryBuffer(b->mesh, RTC_BUFFER_TYPE_VERTEX, 0);
            rtcUpdateGeometryBuffer(b->mesh, RTC_BUFFER_TYPE_VERTEX_ATTRIBUTE, 0);
            rtcCommitGeometry(b->mesh);
            rtcCommitScene(b->scene);
            if (rtcGetDeviceError(b->device) == RTC_ERROR_NONE) {
                b->version = f->revision;
                ++b->refits;
                return 1;
            }
        }
    }
    release_mesh(b);
    b->triangles = 0;
    b->scene = rtcNewScene(b->device);
    b->mesh = rtcNewGeometry(b->device, RTC_GEOMETRY_TYPE_TRIANGLE);
    if (!b->scene || !b->mesh)
        return 0;
    // Adjacent faces must agree on shared edges, including the diagonal of a planar quad.
    rtcSetSceneFlags(b->scene, RTC_SCENE_FLAG_DYNAMIC | RTC_SCENE_FLAG_ROBUST);
    rtcSetSceneBuildQuality(b->scene, RTC_BUILD_QUALITY_LOW);
    rtcSetGeometryBuildQuality(b->mesh, RTC_BUILD_QUALITY_REFIT);
    b->masked = f->masked;
    if (b->masked) {
        rtcSetGeometryUserData(b->mesh, f);
        rtcSetGeometryIntersectFilterFunction(b->mesh, tenon_cutout);
        rtcSetGeometryOccludedFilterFunction(b->mesh, tenon_cutout);
    }
    rtcSetGeometryVertexAttributeCount(b->mesh,1);
    rtcSetSharedGeometryBuffer(b->mesh,RTC_BUFFER_TYPE_VERTEX,0,RTC_FORMAT_FLOAT3,
                               f->vertices,0,sizeof(Vertex),3*f->triangles);
    rtcSetSharedGeometryBuffer(b->mesh,RTC_BUFFER_TYPE_VERTEX_ATTRIBUTE,0,RTC_FORMAT_FLOAT16,
                               f->vertices,0,sizeof(Vertex),3*f->triangles);
    uint32_t* indices = rtcSetNewGeometryBuffer(b->mesh,RTC_BUFFER_TYPE_INDEX,0,
                                                 RTC_FORMAT_UINT3,12,f->triangles);
    if (!indices)
        return 0;
    for (unsigned i = 0; i < f->triangles*3; ++i)
        indices[i] = i;
    rtcCommitGeometry(b->mesh);
    rtcAttachGeometry(b->scene,b->mesh);
    rtcCommitScene(b->scene);
    if (rtcGetDeviceError(b->device) != RTC_ERROR_NONE)
        return 0;
    b->triangles = f->triangles;
    b->address = (uintptr_t)f->vertices;
    coherent(f, b->reference, true);
    b->version = f->revision;
    return 1;
}

int32_t tenon_rays_prepare(int64_t id) {
    Frame* f = rt_frame(id);
    return f && !f->gpu && cpu_prepare_scene(f);
}

static Bvh* active(Frame* f) {
    Bvh* b = f ? f->bvh : NULL;
    return b && b->scene && b->mesh && b->triangles == f->triangles &&
           b->version == f->revision && b->address == (uintptr_t)f->vertices ? b : NULL;
}

double tenon_rays_cast(int64_t id, double x, double y, double z, double dx, double dy, double dz,
                       double near, double far, int32_t detail) {
    Frame* f = rt_frame(id);
    Bvh* b = active(f);
    if (!b || !(near >= 0 && far > near))
        return -1;
    struct RTCRayHit h = {.ray={x,y,z,near,dx,dy,dz,0,far,~0u,0,0},
                          .hit={.geomID=RTC_INVALID_GEOMETRY_ID}};
    rtcIntersect1(b->scene,&h,NULL);
    if (h.hit.geomID == RTC_INVALID_GEOMETRY_ID)
        return -1;
    if (detail) {
        b->primitive = h.hit.primID;
        rtcInterpolate0(b->mesh,b->primitive,h.hit.u,h.hit.v,RTC_BUFFER_TYPE_VERTEX_ATTRIBUTE,
                        0,b->fields,16);
        const Vertex* v = f->vertices + b->primitive*3;
        b->fields[3] = v->position.w;
        b->fields[7] = v->normal.w;
        b->fields[16] = h.hit.Ng_x;
        b->fields[17] = h.hit.Ng_y;
        b->fields[18] = h.hit.Ng_z;
        if (f->blended) {
            unsigned k = (unsigned)v->position.w;
            b->fields[19] = opacity(f->texels, f->scene.materials[k].maps, f->scene.mapping[k],
                                    map_barycentric(v, h.hit.u, h.hit.v));
        } else {
            b->fields[19] = 1;
        }
    }
    return h.ray.tfar;
}

int32_t tenon_rays_blocked(int64_t id, double x, double y, double z, double dx, double dy,
                           double dz, double near, double far) {
    Bvh* b = active(rt_frame(id));
    if (!b || !(near >= 0 && far > near))
        return 0;
    struct RTCRay ray = {x,y,z,near,dx,dy,dz,0,far,~0u,0,0};
    rtcOccluded1(b->scene,&ray,NULL);
    return ray.tfar < 0;
}

double tenon_rays_hit(int64_t id, int32_t field) {
    Bvh* b = active(rt_frame(id));
    return b && (unsigned)field < 20 ? b->fields[field] : NAN;
}

double tenon_rays_vertex(int64_t id, int32_t index, int32_t field) {
    Frame* f = rt_frame(id);
    Bvh* b = active(f);
    if (!b || b->primitive >= f->triangles || (unsigned)index >= 3 || (unsigned)field >= 16)
        return NAN;
    const Vertex* v = f->vertices + b->primitive*3 + index;
    float result;
    memcpy(&result,(const char*)v+field*sizeof(float),sizeof(float));
    return result;
}

// The primary film may come from Vulkan. Share the host geometry with
// secondary reflection, refraction and contact rays until the film is closed.
int32_t tenon_rays_secondary(int64_t id) {
    Frame* f = rt_frame(id);
    return f && !f->completed && f->pixel_count && cpu_prepare_scene(f);
}
