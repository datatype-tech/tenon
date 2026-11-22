#pragma once

#include <string>

#include "tenon/TenonEngine.h"

#include "render/VulkanContext.h"
#include "render/VulkanFrame.h"
#include "render/VulkanSwapchain.h"

struct TenonMortis;

struct TenonRenderer {
    TenonEngine* engine = nullptr;
    TenonWindow* window = nullptr;
    tenon::VulkanContext context;
    tenon::VulkanSwapchain swapchain;
    tenon::VulkanFrame frame;
    TenonMortis* mortis = nullptr;
    float clear_color[4] = {0.03f, 0.04f, 0.06f, 1.0f};
    bool frame_open = false;
    bool vsync = true;
    uint32_t image_index = 0;
};

namespace tenon {
bool recreateRendererSwapchain(TenonRenderer* renderer, std::string& error);
}
