#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include "tenon/TenonEngine.h"

struct TenonWindow;
struct TenonRenderer;

struct TenonEngine {
    TenonEngineDesc desc{};
    std::string application_name;
    bool initialized = false;
    bool quit_requested = false;
    std::vector<TenonWindow*> windows;
    std::vector<TenonRenderer*> renderers;
};

namespace tenon {

bool engine_add_window(TenonEngine* engine, TenonWindow* window) noexcept;
void engine_remove_window(TenonEngine* engine, TenonWindow* window) noexcept;
bool engine_add_renderer(TenonEngine* engine, TenonRenderer* renderer) noexcept;
void engine_remove_renderer(TenonEngine* engine,
                            TenonRenderer* renderer) noexcept;
TenonWindow* engine_find_window(TenonEngine* engine, uint32_t id) noexcept;

} // namespace tenon
