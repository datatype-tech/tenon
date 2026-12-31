#ifdef TENON_COMPUTE
#include "display.h"

void display_discard(void) {
    DisplayChain* s = &display.chain;
    if (s->ready)
        for (unsigned i = 0; i < s->count; ++i)
            if (s->ready[i])
                display.DestroySemaphore(vk.device, s->ready[i], NULL);
    if (s->acquired)
        display.DestroySemaphore(vk.device, s->acquired, NULL);
    if (s->handle)
        display.DestroySwapchainKHR(vk.device, s->handle, NULL);
    free(s->ready);
    free(s->images);
    *s = (DisplayChain){0};
}

/** Rendering can finish before presentation. Each image owns its own signal
 * semaphore until it is returned by a subsequent successful acquire. */
static bool images(DisplayChain* s) {
    if (display.GetSwapchainImagesKHR(vk.device, s->handle, &s->count, NULL) != VK_SUCCESS ||
        !s->count)
        return false;
    s->ready = calloc(s->count, sizeof(*s->ready));
    s->images = calloc(s->count, sizeof(*s->images));
    if (!s->ready || !s->images ||
        display.GetSwapchainImagesKHR(vk.device, s->handle, &s->count, s->images) != VK_SUCCESS)
        return false;
    VkSemaphoreCreateInfo info = {.sType = VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO};
    if (display.CreateSemaphore(vk.device, &info, NULL, &s->acquired) != VK_SUCCESS)
        return false;
    for (unsigned i = 0; i < s->count; ++i)
        if (display.CreateSemaphore(vk.device, &info, NULL, &s->ready[i]) != VK_SUCCESS)
            return false;
    return display_latency();
}

static VkFormat select_format(void) {
    uint32_t n = 0;
    if (display.GetPhysicalDeviceSurfaceFormatsKHR(vk.gpu, display.surface, &n, NULL) !=
            VK_SUCCESS ||
        !n)
        return VK_FORMAT_UNDEFINED;
    VkSurfaceFormatKHR* formats = calloc(n, sizeof(*formats));
    if (!formats)
        return VK_FORMAT_UNDEFINED;
    VkFormat selected = VK_FORMAT_UNDEFINED;
    if (display.GetPhysicalDeviceSurfaceFormatsKHR(vk.gpu, display.surface, &n, formats) ==
        VK_SUCCESS) {
        for (unsigned i = 0; i < n; ++i) {
            VkFormat f = formats[i].format;
            if (n == 1 && f == VK_FORMAT_UNDEFINED)
                f = VK_FORMAT_B8G8R8A8_UNORM;
            if (formats[i].colorSpace != VK_COLOR_SPACE_SRGB_NONLINEAR_KHR ||
                (f != VK_FORMAT_B8G8R8A8_UNORM && f != VK_FORMAT_R8G8B8A8_UNORM))
                continue;
            VkFormatProperties props;
            vk.GetPhysicalDeviceFormatProperties(vk.gpu, f, &props);
            if (props.optimalTilingFeatures & VK_FORMAT_FEATURE_BLIT_DST_BIT) {
                selected = f;
                break;
            }
        }
    }
    free(formats);
    return selected;
}

static unsigned bounded(unsigned n, unsigned lo, unsigned hi) {
    return n < lo ? lo : n > hi ? hi : n;
}

/** A minimized window can have a zero extent. Defer acquisition until the
 * compositor reports a usable size. The reconstruction feature stays resident. */
bool display_resize(void) {
    DisplayChain* s = &display.chain;
    VkSurfaceCapabilitiesKHR caps;
    if (display.GetPhysicalDeviceSurfaceCapabilitiesKHR(vk.gpu, display.surface, &caps) !=
            VK_SUCCESS ||
        !(caps.supportedUsageFlags & VK_IMAGE_USAGE_TRANSFER_DST_BIT))
        return false;
    VkExtent2D area = caps.currentExtent, lo = caps.minImageExtent, hi = caps.maxImageExtent;
    if (area.width == UINT32_MAX) {
        Box2 size = port_client_area();
        area.width = size.w > 0 ? bounded(size.w, lo.width, hi.width) : 0;
        area.height = size.h > 0 ? bounded(size.h, lo.height, hi.height) : 0;
    }
    if (!area.width || !area.height) {
        s->stale = true;
        return true;
    }
    if (!s->stale && s->handle && s->extent.width == area.width && s->extent.height == area.height)
        return true;
    VkFormat format = select_format();
    if (format == VK_FORMAT_UNDEFINED || vk.DeviceWaitIdle(vk.device) != VK_SUCCESS)
        return false;
    unsigned n = caps.minImageCount + 1;
    if (caps.maxImageCount && n > caps.maxImageCount)
        n = caps.maxImageCount;
    VkSwapchainLatencyCreateInfoNV latency = {
        .sType = VK_STRUCTURE_TYPE_SWAPCHAIN_LATENCY_CREATE_INFO_NV, .latencyModeEnable = VK_TRUE};
    VkSwapchainCreateInfoKHR ci = {.sType = VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR,
                                   .pNext = display.revision ? &latency : NULL,
                                   .surface = display.surface,
                                   .minImageCount = n,
                                   .imageFormat = format,
                                   .imageColorSpace = VK_COLOR_SPACE_SRGB_NONLINEAR_KHR,
                                   .imageExtent = area,
                                   .imageArrayLayers = 1,
                                   .imageUsage = VK_IMAGE_USAGE_TRANSFER_DST_BIT,
                                   .imageSharingMode = VK_SHARING_MODE_EXCLUSIVE,
                                   .preTransform = caps.currentTransform,
                                   .compositeAlpha = caps.supportedCompositeAlpha &
                                                     (0u - caps.supportedCompositeAlpha),
                                   .presentMode = VK_PRESENT_MODE_FIFO_KHR,
                                   .clipped = VK_TRUE,
                                   .oldSwapchain = s->handle};
    pacing_collect(&display.pacing, vk.device, s->handle);
    VkSwapchainKHR next;
    VkResult result = display.CreateSwapchainKHR(vk.device, &ci, NULL, &next);
    display_discard();
    display_reset_markers();
    if (result == VK_ERROR_OUT_OF_DATE_KHR) {
        s->stale = true;
        return true;
    }
    if (result != VK_SUCCESS)
        return false;
    ++display.pacing.swap;
    s->handle = next;
    s->extent = area;
    return images(s);
}
#endif
