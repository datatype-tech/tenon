#include "tenon/render/RenderMaterial.h"

#include <memory>
#include <new>
#include <string>

#include "core/ErrorState.h"
#include "render/RenderMaterialState.h"
#include "render/RenderObjects.h"

namespace {

TenonResult fail(const std::string& error)
{
    tenon::set_last_error(error.c_str());
    return error.find("capacity exhausted") != std::string::npos
               ? TENON_ERROR_UNSUPPORTED
               : TENON_ERROR_INVALID_ARGUMENT;
}

} // namespace

extern "C" TenonRenderMaterialLibrary* tenon_render_material_library_create(
    const TenonRenderMaterialLibraryDesc* desc)
{
    if (desc == nullptr) {
        tenon::set_last_error("null material library descriptor");
        return nullptr;
    }
    try {
        std::unique_ptr<TenonRenderMaterialLibrary> library(
            new (std::nothrow) TenonRenderMaterialLibrary);
        if (!library) {
            tenon::set_last_error("out of memory creating material library");
            return nullptr;
        }
        std::string error;
        if (!library->state.initialize(*desc, error)) {
            tenon::set_last_error(error.c_str());
            return nullptr;
        }
        return library.release();
    } catch (...) {
        tenon::set_last_error("failed to create material library");
        return nullptr;
    }
}

extern "C" void tenon_render_material_library_destroy(
    TenonRenderMaterialLibrary* library)
{
    delete library;
}

extern "C" TenonResult tenon_render_material_library_add(
    TenonRenderMaterialLibrary* library, const TenonRenderMaterialDesc* desc,
    uint32_t* out_material_index)
{
    if (library == nullptr || desc == nullptr || out_material_index == nullptr) {
        tenon::set_last_error("null material library, descriptor or output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        uint32_t index = 0;
        if (!library->state.add(*desc, index, error)) {
            return fail(error);
        }
        *out_material_index = index;
        return TENON_OK;
    } catch (const std::bad_alloc&) {
        tenon::set_last_error("out of memory adding material");
        return TENON_ERROR_OUT_OF_MEMORY;
    } catch (...) {
        tenon::set_last_error("failed to add material");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_material_library_update(
    TenonRenderMaterialLibrary* library, uint32_t material_index,
    const TenonRenderMaterialDesc* desc)
{
    if (library == nullptr || desc == nullptr) {
        tenon::set_last_error("null material library or descriptor");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!library->state.update(material_index, *desc, error)) {
            return fail(error);
        }
        return TENON_OK;
    } catch (...) {
        tenon::set_last_error("failed to update material");
        return TENON_ERROR_INTERNAL;
    }
}

extern "C" TenonResult tenon_render_material_library_get(
    const TenonRenderMaterialLibrary* library, uint32_t material_index,
    TenonRenderMaterialDesc* out_desc)
{
    if (library == nullptr || out_desc == nullptr ||
        out_desc->struct_size != sizeof(TenonRenderMaterialDesc)) {
        tenon::set_last_error("invalid material descriptor output");
        return TENON_ERROR_INVALID_ARGUMENT;
    }
    try {
        std::string error;
        if (!library->state.get(material_index, *out_desc, error)) {
            return fail(error);
        }
        return TENON_OK;
    } catch (...) {
        tenon::set_last_error("failed to read material");
        return TENON_ERROR_INTERNAL;
    }
}
