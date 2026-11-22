#include "render/VulkanSwapchain.h"

#include <algorithm>
#include <limits>

#include "render/VulkanContext.h"

namespace tenon {
namespace {

VkSurfaceFormatKHR choose_format(const std::vector<VkSurfaceFormatKHR>& formats)
{
    for (const VkSurfaceFormatKHR& candidate : formats) {
        bool srgb = candidate.format == VK_FORMAT_B8G8R8A8_SRGB ||
                    candidate.format == VK_FORMAT_R8G8B8A8_SRGB;
        if (srgb && candidate.colorSpace == VK_COLOR_SPACE_SRGB_NONLINEAR_KHR) {
            return candidate;
        }
    }
    return formats.front();
}

VkPresentModeKHR choose_present_mode(
    const std::vector<VkPresentModeKHR>& modes, bool vsync)
{
    if (vsync) {
        return VK_PRESENT_MODE_FIFO_KHR;
    }
    for (VkPresentModeKHR mode : modes) {
        if (mode == VK_PRESENT_MODE_MAILBOX_KHR) {
            return mode;
        }
    }
    return VK_PRESENT_MODE_FIFO_KHR;
}

VkExtent2D choose_extent(const VkSurfaceCapabilitiesKHR& caps,
                         uint32_t width, uint32_t height)
{
    if (caps.currentExtent.width != std::numeric_limits<uint32_t>::max()) {
        return caps.currentExtent;
    }
    VkExtent2D extent{width, height};
    extent.width = std::clamp(extent.width, caps.minImageExtent.width,
                              caps.maxImageExtent.width);
    extent.height = std::clamp(extent.height, caps.minImageExtent.height,
                               caps.maxImageExtent.height);
    return extent;
}

} // namespace

bool VulkanSwapchain::initialize(VulkanContext& context, uint32_t width,
                                 uint32_t height, bool vsync,
                                 std::string& error)
{
    shutdown(context.device());
    if (!create_swapchain(context, width, height, vsync, error)) {
        shutdown(context.device());
        return false;
    }
    if (!create_image_views(context.device(), error)) {
        shutdown(context.device());
        return false;
    }
    if (!create_render_pass(context.device(), error)) {
        shutdown(context.device());
        return false;
    }
    if (!create_framebuffers(context.device(), error)) {
        shutdown(context.device());
        return false;
    }
    ++generation_;
    return true;
}

bool VulkanSwapchain::recreate(VulkanContext& context, uint32_t width,
                               uint32_t height, bool vsync,
                               std::string& error)
{
    return initialize(context, width, height, vsync, error);
}

void VulkanSwapchain::shutdown(VkDevice device) noexcept
{
    for (VkFramebuffer framebuffer : framebuffers_) {
        vkDestroyFramebuffer(device, framebuffer, nullptr);
    }
    framebuffers_.clear();
    if (render_pass_ != VK_NULL_HANDLE) {
        vkDestroyRenderPass(device, render_pass_, nullptr);
        render_pass_ = VK_NULL_HANDLE;
    }
    for (VkImageView view : image_views_) {
        vkDestroyImageView(device, view, nullptr);
    }
    image_views_.clear();
    images_.clear();
    if (swapchain_ != VK_NULL_HANDLE) {
        vkDestroySwapchainKHR(device, swapchain_, nullptr);
        swapchain_ = VK_NULL_HANDLE;
    }
    format_ = VK_FORMAT_UNDEFINED;
    color_space_ = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR;
    extent_ = {};
}

bool VulkanSwapchain::create_swapchain(VulkanContext& context, uint32_t width,
                                       uint32_t height, bool vsync,
                                       std::string& error)
{
    VkSurfaceCapabilitiesKHR caps{};
    if (vkGetPhysicalDeviceSurfaceCapabilitiesKHR(context.physical_device(),
                                                  context.surface(),
                                                  &caps) != VK_SUCCESS) {
        error = "failed to query surface capabilities";
        return false;
    }

    uint32_t format_count = 0;
    vkGetPhysicalDeviceSurfaceFormatsKHR(context.physical_device(),
                                         context.surface(), &format_count,
                                         nullptr);
    if (format_count == 0) {
        error = "surface has no formats";
        return false;
    }
    std::vector<VkSurfaceFormatKHR> formats(format_count);
    vkGetPhysicalDeviceSurfaceFormatsKHR(context.physical_device(),
                                         context.surface(), &format_count,
                                         formats.data());

    uint32_t mode_count = 0;
    vkGetPhysicalDeviceSurfacePresentModesKHR(context.physical_device(),
                                              context.surface(), &mode_count,
                                              nullptr);
    if (mode_count == 0) {
        error = "surface has no present modes";
        return false;
    }
    std::vector<VkPresentModeKHR> modes(mode_count);
    vkGetPhysicalDeviceSurfacePresentModesKHR(context.physical_device(),
                                              context.surface(), &mode_count,
                                              modes.data());

    VkSurfaceFormatKHR surface_format = choose_format(formats);
    format_ = surface_format.format;
    color_space_ = surface_format.colorSpace;
    extent_ = choose_extent(caps, width, height);

    uint32_t image_count = caps.minImageCount + 1;
    if (caps.maxImageCount > 0 && image_count > caps.maxImageCount) {
        image_count = caps.maxImageCount;
    }

    VkSwapchainCreateInfoKHR info{};
    info.sType = VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR;
    info.surface = context.surface();
    info.minImageCount = image_count;
    info.imageFormat = format_;
    info.imageColorSpace = color_space_;
    info.imageExtent = extent_;
    info.imageArrayLayers = 1;
    info.imageUsage = VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT;
    info.imageSharingMode = VK_SHARING_MODE_EXCLUSIVE;
    info.preTransform = caps.currentTransform;
    info.compositeAlpha = VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR;
    info.presentMode = choose_present_mode(modes, vsync);
    info.clipped = VK_TRUE;
    info.oldSwapchain = VK_NULL_HANDLE;

    if (vkCreateSwapchainKHR(context.device(), &info, nullptr, &swapchain_) !=
        VK_SUCCESS) {
        error = "vkCreateSwapchainKHR failed";
        return false;
    }

    uint32_t actual_count = 0;
    vkGetSwapchainImagesKHR(context.device(), swapchain_, &actual_count,
                            nullptr);
    if (actual_count == 0) {
        error = "swapchain has no images";
        return false;
    }
    images_.resize(actual_count);
    if (vkGetSwapchainImagesKHR(context.device(), swapchain_, &actual_count,
                                images_.data()) != VK_SUCCESS) {
        error = "failed to get swapchain images";
        return false;
    }
    return true;
}

bool VulkanSwapchain::create_image_views(VkDevice device, std::string& error)
{
    image_views_.resize(images_.size(), VK_NULL_HANDLE);
    for (size_t index = 0; index < images_.size(); ++index) {
        VkImageViewCreateInfo info{};
        info.sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO;
        info.image = images_[index];
        info.viewType = VK_IMAGE_VIEW_TYPE_2D;
        info.format = format_;
        info.components.r = VK_COMPONENT_SWIZZLE_IDENTITY;
        info.components.g = VK_COMPONENT_SWIZZLE_IDENTITY;
        info.components.b = VK_COMPONENT_SWIZZLE_IDENTITY;
        info.components.a = VK_COMPONENT_SWIZZLE_IDENTITY;
        info.subresourceRange.aspectMask = VK_IMAGE_ASPECT_COLOR_BIT;
        info.subresourceRange.baseMipLevel = 0;
        info.subresourceRange.levelCount = 1;
        info.subresourceRange.baseArrayLayer = 0;
        info.subresourceRange.layerCount = 1;
        if (vkCreateImageView(device, &info, nullptr, &image_views_[index]) !=
            VK_SUCCESS) {
            error = "vkCreateImageView failed";
            return false;
        }
    }
    return true;
}

bool VulkanSwapchain::create_framebuffers(VkDevice device, std::string& error)
{
    framebuffers_.resize(image_views_.size(), VK_NULL_HANDLE);
    for (size_t index = 0; index < image_views_.size(); ++index) {
        VkFramebufferCreateInfo info{};
        info.sType = VK_STRUCTURE_TYPE_FRAMEBUFFER_CREATE_INFO;
        info.renderPass = render_pass_;
        info.attachmentCount = 1;
        info.pAttachments = &image_views_[index];
        info.width = extent_.width;
        info.height = extent_.height;
        info.layers = 1;
        if (vkCreateFramebuffer(device, &info, nullptr, &framebuffers_[index]) !=
            VK_SUCCESS) {
            error = "vkCreateFramebuffer failed";
            return false;
        }
    }
    return true;
}

VkImage VulkanSwapchain::image(uint32_t index) const noexcept
{
    return index < images_.size() ? images_[index] : VK_NULL_HANDLE;
}

VkFramebuffer VulkanSwapchain::framebuffer(uint32_t index) const noexcept
{
    return index < framebuffers_.size() ? framebuffers_[index] : VK_NULL_HANDLE;
}

} // namespace tenon
