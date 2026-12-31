#include "present_internal.h"
#include <stdlib.h>

void swapchain_free(Presentation* p) {
    Swapchain* s = &p->swap;
    VkDevice dev = p->gpu->d.device;
    if (s->ready)
        for (uint32_t i = 0; i < s->count; ++i)
            vkDestroySemaphore(dev, s->ready[i], NULL);
    free(s->ready);
    free(s->images);
    vkDestroySemaphore(dev, s->acquired, NULL);
    vkDestroyFence(dev, s->submitted, NULL);
    vkDestroySwapchainKHR(dev, s->chain, NULL);
    *s = (Swapchain){0};
}

static bool buffers(Presentation* p) {
    Swapchain* s = &p->swap;
    VkDevice dev = p->gpu->d.device;
    if (!VK_OK(vkGetSwapchainImagesKHR(dev, s->chain, &s->count, NULL)) || !s->count)
        return false;
    s->images = calloc(s->count, sizeof(*s->images));
    s->ready = calloc(s->count, sizeof(*s->ready));
    if (!s->images || !s->ready ||
        !VK_OK(vkGetSwapchainImagesKHR(dev, s->chain, &s->count, s->images)))
        return false;
    VkSemaphoreCreateInfo sem = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO};
    VkFenceCreateInfo fence = {.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO};
    if (!VK_OK(vkCreateFence(dev, &fence, NULL, &s->submitted)) ||
        !VK_OK(vkCreateSemaphore(dev, &sem, NULL, &s->acquired)))
        return false;
    /** A presentation semaphore is safe to reuse only after its image is acquired again. */
    for (uint32_t i = 0; i < s->count; ++i)
        if (!VK_OK(vkCreateSemaphore(dev, &sem, NULL, &s->ready[i])))
            return false;
    return latency_chain(p);
}

static VkFormat format(Device* d) {
    uint32_t count = 0;
    if (!VK_OK(vkGetPhysicalDeviceSurfaceFormatsKHR(d->gpu, d->surface, &count, NULL)) || !count)
        return VK_FORMAT_UNDEFINED;
    VkSurfaceFormatKHR* formats = calloc(count, sizeof(*formats));
    if (!formats)
        return VK_FORMAT_UNDEFINED;
    VkFormat selected = VK_FORMAT_UNDEFINED;
    if (VK_OK(vkGetPhysicalDeviceSurfaceFormatsKHR(d->gpu, d->surface, &count, formats))) {
        for (uint32_t i = 0; i < count; ++i) {
            VkFormat f = formats[i].format;
            if (formats[i].colorSpace != VK_COLOR_SPACE_SRGB_NONLINEAR_KHR ||
                (f != VK_FORMAT_B8G8R8A8_UNORM && f != VK_FORMAT_R8G8B8A8_UNORM))
                continue;
            VkFormatProperties props;
            vkGetPhysicalDeviceFormatProperties(d->gpu, f, &props);
            if (props.optimalTilingFeatures & VK_FORMAT_FEATURE_BLIT_DST_BIT) {
                selected = f;
                break;
            }
        }
    }
    free(formats);
    return selected;
}

static uint32_t clamp(uint32_t value, uint32_t lo, uint32_t hi) {
    return value < lo ? lo : value > hi ? hi : value;
}

/** Resize only the presentation surface. The internal render extent and DLSS history stay intact. */
bool swapchain_size(Presentation* p) {
    Device* d = &p->gpu->d;
    Swapchain* s = &p->swap;
    int width, height;
    if (!SDL_GetWindowSizeInPixels(p->window, &width, &height))
        return false;
    if (!s->stale && s->chain && width == (int)s->extent.width && height == (int)s->extent.height)
        return true;
    VkSurfaceCapabilitiesKHR caps;
    if (!VK_OK(vkGetPhysicalDeviceSurfaceCapabilitiesKHR(d->gpu, d->surface, &caps)) ||
        !(caps.supportedUsageFlags & VK_IMAGE_USAGE_TRANSFER_DST_BIT))
        return false;
    VkExtent2D extent = caps.currentExtent;
    if (extent.width == UINT32_MAX) {
        extent.width = clamp(width, caps.minImageExtent.width, caps.maxImageExtent.width);
        extent.height = clamp(height, caps.minImageExtent.height, caps.maxImageExtent.height);
    }
    if (!extent.width || !extent.height || !width || !height) {
        s->stale = true;
        return true;
    }
    if (!s->stale && s->chain && extent.width == s->extent.width &&
        extent.height == s->extent.height)
        return true;
    VkFormat selected = format(d);
    if (selected == VK_FORMAT_UNDEFINED || !VK_OK(vkDeviceWaitIdle(d->device)))
        return false;
    uint32_t count = caps.minImageCount + 1;
    if (caps.maxImageCount && count > caps.maxImageCount)
        count = caps.maxImageCount;
    VkSwapchainLatencyCreateInfoNV low = {
        .sType = VK_STRUCTURE_TYPE_SWAPCHAIN_LATENCY_CREATE_INFO_NV, .latencyModeEnable = VK_TRUE};
    VkSwapchainCreateInfoKHR info = {.sType = VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR,
                                     .pNext = d->latency ? &low : NULL,
                                     .surface = d->surface,
                                     .minImageCount = count,
                                     .imageFormat = selected,
                                     .imageColorSpace = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR,
                                     .imageExtent = extent,
                                     .imageArrayLayers = 1,
                                     .imageUsage = VK_IMAGE_USAGE_TRANSFER_DST_BIT,
                                     .imageSharingMode = VK_SHARING_MODE_EXCLUSIVE,
                                     .preTransform = caps.currentTransform,
                                     .compositeAlpha = caps.supportedCompositeAlpha &
                                                       (0u - caps.supportedCompositeAlpha),
                                     .presentMode = VK_PRESENT_MODE_FIFO_KHR,
                                     .clipped = VK_TRUE,
                                     .oldSwapchain = s->chain};
    pacing_collect(&p->pacing, d->device, s->chain);
    VkSwapchainKHR next;
    VkResult status = vkCreateSwapchainKHR(d->device, &info, NULL, &next);
    swapchain_free(p);
    if (status == VK_ERROR_OUT_OF_DATE_KHR) {
        s->stale = true;
        return true;
    }
    if (!VK_OK(status))
        return false;
    ++p->pacing.swap;
    s->chain = next;
    s->extent = extent;
    return buffers(p);
}
