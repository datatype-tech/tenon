#include "platform/WindowHost.h"

#include <SDL3/SDL_error.h>
#include <SDL3/SDL_mouse.h>
#include <SDL3/SDL_video.h>

namespace tenon {
namespace {

class Sdl3WindowBackend final : public WindowBackend {
public:
    ~Sdl3WindowBackend() override { destroy(); }

    bool create(const TenonWindowDesc& desc, std::string& error) override
    {
        SDL_WindowFlags flags = SDL_WINDOW_VULKAN;
        if (desc.resizable != 0) {
            flags |= SDL_WINDOW_RESIZABLE;
        }
        if (desc.high_dpi != 0) {
            flags |= SDL_WINDOW_HIGH_PIXEL_DENSITY;
        }

        window_ = SDL_CreateWindow(desc.title, desc.width, desc.height, flags);
        if (window_ == nullptr) {
            error = SDL_GetError();
            return false;
        }
        id_ = SDL_GetWindowID(window_);
        return true;
    }

    void destroy() noexcept override
    {
        if (window_ != nullptr) {
            SDL_DestroyWindow(window_);
            window_ = nullptr;
        }
        id_ = 0;
    }

    void* native_handle() const noexcept override
    {
        return window_;
    }

    void get_size(int& width, int& height) const noexcept override
    {
        width = 0;
        height = 0;
        if (window_ == nullptr) {
            return;
        }
        if (!SDL_GetWindowSizeInPixels(window_, &width, &height)) {
            SDL_GetWindowSize(window_, &width, &height);
        }
    }

    uint32_t id() const noexcept override { return id_; }

    void set_title(const std::string& title) noexcept override
    {
        if (window_ != nullptr) {
            SDL_SetWindowTitle(window_, title.c_str());
        }
    }

    void set_relative_mouse(bool enabled) noexcept override
    {
        if (window_ != nullptr) {
            SDL_SetWindowRelativeMouseMode(window_, enabled);
        }
    }

    void set_size(int width, int height) noexcept override
    {
        if (window_ != nullptr && width > 0 && height > 0) {
            SDL_SetWindowSize(window_, width, height);
        }
    }

    bool has_focus() const noexcept override
    {
        return window_ != nullptr &&
               (SDL_GetWindowFlags(window_) & SDL_WINDOW_INPUT_FOCUS) != 0;
    }

private:
    SDL_Window* window_ = nullptr;
    uint32_t id_ = 0;
};

} // namespace

std::unique_ptr<WindowBackend> create_sdl3_window_backend()
{
    return std::make_unique<Sdl3WindowBackend>();
}

} // namespace tenon
