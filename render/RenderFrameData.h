#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "render/RenderCameraLens.h"
#include "render/RenderCameraMath.h"
#include "render/RenderLightCluster.h"
#include "render/RenderLighting.h"
#include "render/RenderMaterialState.h"
#include "tenon/render/RenderPipeline.h"
#include "tenon/render/RenderTemporal.h"

namespace tenon {
class JobSystem;
}

namespace tenon::render {

struct FrameTriangle {
    Vec3 a;
    Vec3 b;
    Vec3 c;
    Vec3 normal;
    Vec3 normalA;
    Vec3 normalB;
    Vec3 normalC;
    Vec3 color;
    Vec3 centroid;
    uint32_t material = TENON_RENDER_INVALID_MATERIAL;
    float radius = 0.0f;
};

struct CameraRays {
    Vec3 origin;
    Vec3 topLeft;
    Vec3 horizontal;
    Vec3 vertical;
    bool orthographic = false;
    float nearDistance = 0.01f;
    float farDistance = 1000.0f;
    Mat4 view;
    Mat4 projection;
    Mat4 previousView;
    Mat4 previousProjection;
    bool hasPrevious = false;
};

struct FrameAovs {
    std::vector<float> depth;
    std::vector<float> motion;
    std::vector<float> normals;
    std::vector<float> albedo;
    std::vector<float> roughness;
    std::vector<float> specular_distance;
};

struct FrameData {
    std::vector<FrameTriangle> triangles;
    std::vector<FrameLight> lights;
    std::vector<uint32_t> lightIndices;
    std::vector<Material> materials;
    CameraRays camera;
    CameraRays previousCamera;
    Vec3 environment;
    TenonRenderSky sky{};
    bool hasSky = false;
    TenonRenderExtent extent{};
    TenonRenderExtent outputExtent{};
    uint32_t samples = 1;
    uint32_t seed = 0;
    uint32_t aovFlags = 0;
    uint32_t maxPathDepth = 8;
    uint32_t clusterGridX = 0;
    uint32_t clusterGridY = 0;
    uint32_t clusterGridZ = 0;
    ClusterGrid cluster;
    CameraLens lens{};
};

class GeometryLibraryState;

bool prepareCamera(const TenonRenderCameraDesc& desc,
                   TenonRenderExtent extent, CameraRays& camera,
                   std::string& error);
bool appendGeometry(const GeometryLibraryState& geometry,
                    const std::vector<Material>& materials, FrameData& frame,
                    std::string& error);
bool prepareFrame(const TenonRenderFrameDesc& desc,
                  const TenonRenderImageDesc& image,
                  FrameData& frame, std::string& error);
bool renderCpu(const FrameData& frame, tenon::JobSystem& jobs,
               std::vector<float>& pixels, FrameAovs& aovs,
               std::string& error);

} // namespace tenon::render
