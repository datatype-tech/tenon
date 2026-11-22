#pragma once

#include <cstdint>
#include <memory>
#include <string>

#include "tenon/TenonEngine.h"

namespace tenon {

// A window backend owns only the native window. Rendering is deliberately
// absent so the same window can later feed another render backend.
class WindowBackend {
public:
    virtual ~WindowBackend() = default;

    virtual bool create(const TenonWindowDesc& desc, std::string& error) = 0;
    virtual void destroy() noexcept = 0;
    virtual void* native_handle() const noexcept = 0;
    virtual void get_size(int& width, int& height) const noexcept = 0;
    virtual uint32_t id() const noexcept = 0;
    virtual void set_title(const std::string& title) noexcept = 0;
    virtual void set_relative_mouse(bool enabled) noexcept = 0;
    virtual void set_size(int width, int height) noexcept = 0;
    virtual bool has_focus() const noexcept = 0;
};

std::unique_ptr<WindowBackend> create_sdl3_window_backend();

} // namespace tenon

struct TenonWindow {
    TenonEngine* engine = nullptr;
    std::unique_ptr<tenon::WindowBackend> backend;
    bool close_requested = false;
};
