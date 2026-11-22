#include "tenon/render/RenderCamera.h"

#include <memory>
#include <new>
#include <string>

#include "core/ErrorState.h"
#include "render/RenderCameraState.h"

struct TenonRenderCamera {
    tenon::render::CameraState state;
};

namespace {

void outOfMemory() noexcept
{
    tenon::set_last_error("out of memory");
}

void internalError() noexcept
{
    tenon::set_last_error("internal camera error");
}

TenonResult invalid(const std::string& error)
{
    tenon::set_last_error(error.c_str());
    return TENON_ERROR_INVALID_ARGUMENT;
}

} // namespace

extern "C" TenonRenderCamera* tenon_render_camera_create(
    const TenonRenderCameraDesc* desc)
{
    try {
        std::unique_ptr<TenonRenderCamera> camera(
            new (std::nothrow) TenonRenderCamera);
        if (!camera) {
            outOfMemory();
            return nullptr;
        }
        if (desc != nullptr) {
            std::string error;
            if (!camera->state.set(*desc, error)) {
                tenon::set_last_error(error.c_str());
                return nullptr;
            }
        }
        return camera.release();
    } catch (const std::bad_alloc&) {
        outOfMemory();
    } catch (...) {
        internalError();
    }
    return nullptr;
}

extern "C" void tenon_render_camera_destroy(TenonRenderCamera* camera)
{
    delete camera;
}

extern "C" TenonResult tenon_render_camera_set_desc(
    TenonRenderCamera* camera, const TenonRenderCameraDesc* desc)
{
    if (camera == nullptr || desc == nullptr) {
        tenon::set_last_error("null camera or descriptor");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!camera->state.set(*desc, error)) {
            return invalid(error);
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        outOfMemory();
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_camera_get_desc(
    const TenonRenderCamera* camera, TenonRenderCameraDesc* out_desc)
{
    if (camera == nullptr || out_desc == nullptr ||
        out_desc->struct_size != sizeof(TenonRenderCameraDesc)) {
        tenon::set_last_error("invalid camera output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    *out_desc = camera->state.desc;
    return TENON_OK;
}

extern "C" TenonResult tenon_render_camera_set_look_at(
    TenonRenderCamera* camera, TenonRenderVec3 position,
    TenonRenderVec3 target, TenonRenderVec3 up)
{
    if (camera == nullptr) {
        tenon::set_last_error("null camera");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!camera->state.setLookAt(position, target, up, error)) {
            return invalid(error);
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        outOfMemory();
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_camera_set_projection(
    TenonRenderCamera* camera, TenonRenderProjection projection,
    float vertical_fov_degrees, float orthographic_height,
    float near_distance, float far_distance)
{
    if (camera == nullptr) {
        tenon::set_last_error("null camera");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!camera->state.setProjection(projection, vertical_fov_degrees,
                                         orthographic_height, near_distance,
                                         far_distance, error)) {
            return invalid(error);
        }
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        outOfMemory();
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}
