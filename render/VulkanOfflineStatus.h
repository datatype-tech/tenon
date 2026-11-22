#pragma once

namespace tenon::render {

/** Result categories the offline Vulkan backend reports to its API adapter. */
enum class VulkanOfflineStatus {
    Ok = 0,
    InvalidArgument,
    Unsupported,
    DeviceError,
    OutOfMemory,
    InternalError
};

} // namespace tenon::render
