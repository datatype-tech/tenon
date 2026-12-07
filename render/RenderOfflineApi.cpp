#include "tenon/render/RenderPipeline.h"

#include <cstdio>
#include <new>
#include <string>
#include <thread>
#include <utility>
#include <vector>

#include "core/JobSystem.h"

#include "core/ErrorState.h"
#include "render/RenderFrameData.h"
#include "render/RenderDenoiser.h"
#include "render/RenderImageResolve.h"
#include "render/RenderOfflineVulkanScene.h"
#include "render/VulkanOfflineRenderer.h"
#include "render/RenderObjects.h"

namespace {

bool validDesc(const TenonRenderOfflineDesc* desc, const char*& message)
{
    if (desc == nullptr || desc->struct_size != sizeof(TenonRenderOfflineDesc)) {
        message = "invalid offline renderer descriptor";
        return false;
    }
    if (desc->path != TENON_RENDER_PATH_CPU_REFERENCE_RAY_TRACING &&
        desc->path != TENON_RENDER_PATH_VULKAN_RAY_TRACING) {
        message = "unsupported render path";
        return false;
    }
    return true;
}

void setError(const char* message) noexcept
{
    tenon::set_last_error(message);
}

TenonResult mapVulkanStatus(tenon::render::VulkanOfflineStatus status) noexcept
{
    switch (status) {
    case tenon::render::VulkanOfflineStatus::InvalidArgument:
        return TENON_ERROR_INVALID_ARGUMENT;
    case tenon::render::VulkanOfflineStatus::Unsupported:
        return TENON_ERROR_UNSUPPORTED;
    case tenon::render::VulkanOfflineStatus::OutOfMemory:
        return TENON_ERROR_OUT_OF_MEMORY;
    case tenon::render::VulkanOfflineStatus::DeviceError:
        return TENON_ERROR_VULKAN;
    case tenon::render::VulkanOfflineStatus::InternalError:
        return TENON_ERROR_INTERNAL;
    default:
        return TENON_OK;
    }
}

} // namespace

TenonRenderOffline::~TenonRenderOffline() = default;

extern "C" TenonRenderOffline* tenon_render_offline_create(
    const TenonRenderOfflineDesc* desc)
{
    const char* message = nullptr;
    if (!validDesc(desc, message)) {
        setError(message);
        return nullptr;
    }
    try {
        TenonRenderOffline* offline = new (std::nothrow) TenonRenderOffline;
        if (offline == nullptr) {
            setError("out of memory creating offline renderer");
            return nullptr;
        }
        offline->path = desc->path;
        offline->workers = desc->worker_count;
        offline->denoise = desc->enable_denoising != 0;
        offline->features = {};
        offline->features.struct_size = sizeof(TenonRenderFeatureSet);
        if (desc->path == TENON_RENDER_PATH_VULKAN_RAY_TRACING) {
            offline->vulkan =
                std::make_unique<tenon::render::VulkanOfflineRenderer>();
            std::string error;
            if (!offline->vulkan->initialize(desc->enable_validation,
                                             error)) {
                setError(error.c_str());
                delete offline;
                return nullptr;
            }
            offline->features.flags = offline->vulkan->featureFlags() |
                                      TENON_RENDER_FEATURE_SUPERSAMPLING |
                                      TENON_RENDER_FEATURE_AOVS |
                                      TENON_RENDER_FEATURE_DENOISING |
                                      TENON_RENDER_FEATURE_TEMPORAL_RECONSTRUCTION;
            std::snprintf(offline->features.device_name,
                          sizeof(offline->features.device_name), "%s",
                          offline->vulkan->deviceName());
        } else {
            offline->features.flags = TENON_RENDER_FEATURE_RAY_TRACED_SHADOWS |
                                      TENON_RENDER_FEATURE_CLUSTERED_LIGHTING |
                                      TENON_RENDER_FEATURE_DENOISING |
                                      TENON_RENDER_FEATURE_SUPERSAMPLING |
                                      TENON_RENDER_FEATURE_AOVS;
            std::snprintf(offline->features.device_name,
                          sizeof(offline->features.device_name), "%s",
                          "CPU reference path tracer");
        }
        return offline;
    } catch (...) {
        setError("failed to create offline renderer");
        return nullptr;
    }
}

extern "C" void tenon_render_offline_destroy(TenonRenderOffline* offline)
{
    delete offline;
}

extern "C" TenonResult tenon_render_offline_render(
    TenonRenderOffline* offline, const TenonRenderFrameDesc* frame_desc,
    TenonRenderImage* image)
{
    if (offline == nullptr || frame_desc == nullptr || image == nullptr) {
        setError("null offline renderer, frame or image");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    if (offline->path == TENON_RENDER_PATH_VULKAN_RAY_TRACING) {
        if (frame_desc->struct_size != sizeof(TenonRenderFrameDesc) ||
            frame_desc->geometry == nullptr || frame_desc->camera == nullptr ||
            (frame_desc->light_count != 0 && frame_desc->lights == nullptr) ||
            frame_desc->light_count > 65536) {
            setError("invalid Vulkan offline frame descriptor");
            return TENON_ERROR_INVALID_ARGUMENT;
        }
        if (offline->vulkan == nullptr) {
            setError("Vulkan offline renderer is not initialized");
            return TENON_ERROR_UNSUPPORTED;
        }
        tenon::render::VulkanOfflineFrameScene prepared;
        std::string error;
        const tenon::render::VulkanOfflineStatus prepared_status =
            tenon::render::prepareVulkanOfflineFrameScene(*frame_desc,
                                                          prepared, error);
        if (prepared_status != tenon::render::VulkanOfflineStatus::Ok) {
            setError(error.c_str());
            return mapVulkanStatus(prepared_status);
        }
        TenonRenderImageDesc render_desc = image->desc;
        if (offline->denoise) {
            render_desc.aov_flags |= TENON_RENDER_AOV_LINEAR_DEPTH |
                                     TENON_RENDER_AOV_NORMALS |
                                     TENON_RENDER_AOV_ALBEDO;
        }
        std::vector<float> internal;
        tenon::render::FrameAovs aovs;
        const tenon::render::VulkanOfflineStatus status =
            offline->vulkan->render(prepared.scene, render_desc, internal,
                                    error, &aovs, offline->denoise);
        if (status != tenon::render::VulkanOfflineStatus::Ok) {
            setError(error.c_str());
            return mapVulkanStatus(status);
        }
        if (offline->denoise) {
            if ((image->desc.aov_flags & TENON_RENDER_AOV_LINEAR_DEPTH) == 0) {
                aovs.depth.clear();
            }
            if ((image->desc.aov_flags & TENON_RENDER_AOV_NORMALS) == 0) {
                aovs.normals.clear();
            }
            if ((image->desc.aov_flags & TENON_RENDER_AOV_ALBEDO) == 0) {
                aovs.albedo.clear();
            }
        }
        tenon::render::FrameData resolve_frame;
        resolve_frame.extent = image->desc.extent;
        resolve_frame.outputExtent = image->desc.output_extent;
        tenon::render::resolveFrame(resolve_frame, internal, aovs, *image);
        image->exposureEv = frame_desc->exposure_ev;
        image->rendered = true;
        return TENON_OK;
    }

    try {
        tenon::render::FrameData frame;
        std::string error;
        if (!tenon::render::prepareFrame(*frame_desc, image->desc, frame,
                                         error)) {
            setError(error.c_str());
            return TENON_ERROR_INVALID_ARGUMENT;
        }
        if (offline->denoise) {
            frame.aovFlags |= TENON_RENDER_AOV_NORMALS |
                              TENON_RENDER_AOV_ALBEDO;
        }
        std::vector<float> pixels;
        tenon::render::FrameAovs aovs;
        if (offline->jobs == nullptr) {
            uint32_t workers = offline->workers;
            if (workers == 0) {
                workers = std::thread::hardware_concurrency();
            }
            if (workers == 0) {
                workers = 1;
            }
            offline->jobs = std::make_unique<tenon::JobSystem>(workers);
            if (!offline->jobs->start(error)) {
                offline->jobs.reset();
                setError(error.c_str());
                return TENON_ERROR_INTERNAL;
            }
        }
        if (!tenon::render::renderCpu(frame, *offline->jobs, pixels, aovs,
                                      error)) {
            setError(error.c_str());
            return TENON_ERROR_INTERNAL;
        }
        if (offline->denoise &&
            !tenon::render::denoiseFrame(frame, pixels, aovs, error)) {
            setError(error.c_str());
            return TENON_ERROR_INTERNAL;
        }
        if ((image->desc.aov_flags & TENON_RENDER_AOV_NORMALS) == 0) {
            aovs.normals.clear();
        }
        if ((image->desc.aov_flags & TENON_RENDER_AOV_ALBEDO) == 0) {
            aovs.albedo.clear();
        }
        tenon::render::resolveFrame(frame, pixels, aovs, *image);
        image->exposureEv = frame_desc->exposure_ev;
        image->rendered = true;
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        setError("out of memory rendering offline frame");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (const std::exception& exception) {
        setError(exception.what());
        return TENON_ERROR_INTERNAL;
    } catch (...) {
        setError("unexpected offline render failure");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_offline_render_to_file(
    TenonRenderOffline* offline, const TenonRenderFrameDesc* frame_desc,
    const TenonRenderImageDesc* image_desc,
    const TenonRenderImageExportDesc* export_desc)
{
    if (offline == nullptr || image_desc == nullptr || export_desc == nullptr) {
        setError("null offline render-to-file argument");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    TenonRenderImage* image = tenon_render_image_create(image_desc);
    if (image == nullptr) {
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    const TenonResult rendered =
        tenon_render_offline_render(offline, frame_desc, image);
    if (rendered != TENON_OK) {
        tenon_render_image_destroy(image);
        return rendered;
    }
    const TenonResult exported = tenon_render_image_export(image, export_desc);
    tenon_render_image_destroy(image);
    return exported;
}

extern "C" TenonResult tenon_render_offline_get_features(
    const TenonRenderOffline* offline, TenonRenderFeatureSet* out_features)
{
    if (offline == nullptr || out_features == nullptr ||
        out_features->struct_size != sizeof(TenonRenderFeatureSet)) {
        setError("invalid offline feature output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    *out_features = offline->features;
    return TENON_OK;
}
