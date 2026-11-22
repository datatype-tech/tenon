#include "tenon/render/RenderGeometry.h"

#include <memory>
#include <new>
#include <string>

#include "core/ErrorState.h"
#include "render/RenderGeometryState.h"
#include "render/RenderObjects.h"

namespace {

TenonResult stateFailure(const std::string& error)
{
    tenon::set_last_error(error.c_str());
    return error.find("capacity exhausted") != std::string::npos
               ? TENON_ERROR_UNSUPPORTED
               : TENON_ERROR_INVALID_ARGUMENT;
}

void outOfMemory() noexcept
{
    tenon::set_last_error("out of memory");
}

void internalError() noexcept
{
    tenon::set_last_error("internal geometry error");
}

} // namespace

extern "C" TenonRenderGeometryLibrary* tenon_render_geometry_library_create(
    const TenonRenderGeometryLibraryDesc* desc)
{
    if (desc == nullptr) {
        tenon::set_last_error("null geometry library descriptor");
        return nullptr;
    }
    try {
        std::unique_ptr<TenonRenderGeometryLibrary> library(
            new (std::nothrow) TenonRenderGeometryLibrary);
        if (!library) {
            outOfMemory();
            return nullptr;
        }
        std::string error;
        if (!library->state.initialize(*desc, error)) {
            tenon::set_last_error(error.c_str());
            return nullptr;
        }
        return library.release();
    } catch (const std::bad_alloc&) {
        outOfMemory();
    } catch (...) {
        internalError();
    }
    return nullptr;
}

extern "C" void tenon_render_geometry_library_destroy(
    TenonRenderGeometryLibrary* library)
{
    delete library;
}

extern "C" TenonResult tenon_render_geometry_library_add_mesh(
    TenonRenderGeometryLibrary* library, const TenonRenderMeshDesc* desc,
    uint32_t* out_mesh_index)
{
    if (library == nullptr || desc == nullptr || out_mesh_index == nullptr) {
        tenon::set_last_error("null geometry library, mesh or output index");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        uint32_t index = 0;
        if (!library->state.addMesh(*desc, index, error)) {
            return stateFailure(error);
        }
        *out_mesh_index = index;
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        outOfMemory();
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_geometry_library_add_primitive(
    TenonRenderGeometryLibrary* library, TenonRenderPrimitive primitive,
    float size, uint32_t* out_mesh_index)
{
    if (library == nullptr || out_mesh_index == nullptr) {
        tenon::set_last_error("null geometry library or output index");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        uint32_t index = 0;
        if (!library->state.addPrimitive(primitive, size, index, error)) {
            return stateFailure(error);
        }
        *out_mesh_index = index;
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        outOfMemory();
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_geometry_library_add_instance(
    TenonRenderGeometryLibrary* library, const TenonRenderInstanceDesc* desc,
    uint32_t* out_instance_index)
{
    if (library == nullptr || desc == nullptr || out_instance_index == nullptr) {
        tenon::set_last_error("null geometry library, instance or output index");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        uint32_t index = 0;
        if (!library->state.addInstance(*desc, index, error)) {
            return stateFailure(error);
        }
        *out_instance_index = index;
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        outOfMemory();
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_geometry_library_update_instance(
    TenonRenderGeometryLibrary* library, uint32_t instance_index,
    const TenonRenderTransform* transform)
{
    if (library == nullptr || transform == nullptr) {
        tenon::set_last_error("null geometry library or transform");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!library->state.updateInstance(instance_index, *transform, error)) {
            return stateFailure(error);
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

extern "C" TenonResult tenon_render_geometry_library_set_instance_visibility(
    TenonRenderGeometryLibrary* library, uint32_t instance_index,
    uint32_t visibility_mask)
{
    if (library == nullptr) {
        tenon::set_last_error("null geometry library");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!library->state.setInstanceVisibility(instance_index,
                                                  visibility_mask, error)) {
            return stateFailure(error);
        }
        return TENON_OK;
    } catch (...) {
        internalError();
        return TENON_ERROR_INTERNAL;
    }
}
