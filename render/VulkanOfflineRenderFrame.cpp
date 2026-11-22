#include "render/VulkanOfflineRendererState.h"

#include <cstring>
#include <exception>
#include <limits>
#include <new>

#include "render/VulkanOfflineDenoisePass.h"
#include "render/VulkanOfflineScene.h"

namespace tenon::render {
namespace {

constexpr uint32_t kMaxSamplesPerPixel = 4096;

VulkanOfflineStatus validateImageDesc(const TenonRenderImageDesc& image,
                                      size_t& float_count,
                                      std::string& error)
{
    if (image.struct_size != sizeof(TenonRenderImageDesc) ||
        image.extent.width == 0 || image.extent.height == 0) {
        error = "invalid Vulkan offline render extent or image descriptor";
        return VulkanOfflineStatus::InvalidArgument;
    }
    const uint64_t pixels = static_cast<uint64_t>(image.extent.width) *
                            static_cast<uint64_t>(image.extent.height);
    if (pixels > std::numeric_limits<size_t>::max() / (4u * sizeof(float))) {
        error = "render extent overflows the radiance allocation";
        return VulkanOfflineStatus::InvalidArgument;
    }
    const bool output_partial = (image.output_extent.width == 0) !=
                                (image.output_extent.height == 0);
    if (output_partial) {
        error = "output extent must be fully specified or zero";
        return VulkanOfflineStatus::InvalidArgument;
    }
    if (image.format != TENON_RENDER_IMAGE_RGBA8_UNORM &&
        image.format != TENON_RENDER_IMAGE_RGBA32_FLOAT) {
        error = "unsupported render image format";
        return VulkanOfflineStatus::Unsupported;
    }
    if (image.samples_per_pixel == 0 ||
        image.samples_per_pixel > kMaxSamplesPerPixel) {
        error = "samples_per_pixel must be between 1 and 4096";
        return VulkanOfflineStatus::InvalidArgument;
    }
    float_count = static_cast<size_t>(pixels) * 4u;
    return VulkanOfflineStatus::Ok;
}

} // namespace

VulkanOfflineStatus VulkanOfflineRenderer::Impl::ensureReadback(
    const TenonRenderImageDesc& image, std::string& error)
{
    const VkDeviceSize bytes =
        static_cast<VkDeviceSize>(image.extent.width) * image.extent.height *
        4u * sizeof(float);
    if (readback.buffer != VK_NULL_HANDLE && readback.size == bytes) {
        return VulkanOfflineStatus::Ok;
    }
    readback.destroy(context.device());
    if (!mortis::createHostVisibleBuffer(
            context.physical_device(), context.device(), bytes,
            VK_BUFFER_USAGE_TRANSFER_DST_BIT, readback, error)) {
        return VulkanOfflineStatus::DeviceError;
    }
    return VulkanOfflineStatus::Ok;
}

VulkanOfflineStatus VulkanOfflineRenderer::Impl::render(
    const VulkanOfflineSceneDesc& scene_desc, const TenonRenderImageDesc& image,
    std::vector<float>& radiance, FrameAovs* aovs, std::string& error,
    bool denoise)
{
    try {
        radiance.clear();
        size_t float_count = 0;
        VulkanOfflineStatus status =
            validateImageDesc(image, float_count, error);
        if (status != VulkanOfflineStatus::Ok) {
            return status;
        }
        if (!initialized) {
            error = "offline Vulkan renderer is not initialized";
            return VulkanOfflineStatus::Unsupported;
        }

        TenonRenderImageDesc render_image = image;
        if (denoise) {
            render_image.aov_flags |= TENON_RENDER_AOV_LINEAR_DEPTH |
                                      TENON_RENDER_AOV_NORMALS |
                                      TENON_RENDER_AOV_ALBEDO;
        }
        status = scene.build(context, scene_desc, render_image, error);
        if (status != VulkanOfflineStatus::Ok) {
            return status;
        }
        const VkExtent2D extent{image.extent.width, image.extent.height};
        auto fail = [&](VulkanOfflineStatus failure,
                        const std::string& message) {
            error = message;
            target.shutdown(context.device());
            return failure;
        };
        status = target.ensure(context, extent, error);
        if (status != VulkanOfflineStatus::Ok) {
            return status;
        }
        status = aov.ensure(context, extent, render_image.aov_flags, error);
        if (status != VulkanOfflineStatus::Ok) {
            return fail(status, error);
        }
        if (image.aov_flags != 0 && aovs == nullptr) {
            return fail(VulkanOfflineStatus::InvalidArgument,
                        "render image AOV output is null");
        }
        status = history.ensure(context, extent, error);
        if (status != VulkanOfflineStatus::Ok) {
            return fail(status, error);
        }
        status = pipeline.update(context, scene, target, aov, history, error);
        if (status != VulkanOfflineStatus::Ok) {
            return fail(status, error);
        }
        status = ensureReadback(image, error);
        if (status != VulkanOfflineStatus::Ok) {
            return fail(status, error);
        }
        if (denoise) {
            status = denoise_target.ensure(context, extent, error);
            if (status != VulkanOfflineStatus::Ok) {
                return fail(status, error);
            }
            if (!denoiser.ready()) {
                status = denoiser.initialize(context, error);
                if (status != VulkanOfflineStatus::Ok) {
                    return fail(status, error);
                }
            }
        }

        if (vkResetCommandBuffer(command_buffer, 0) != VK_SUCCESS) {
            return fail(VulkanOfflineStatus::DeviceError,
                        "vkResetCommandBuffer failed");
        }
        VkCommandBufferBeginInfo begin{};
        begin.sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO;
        begin.flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT;
        if (vkBeginCommandBuffer(command_buffer, &begin) != VK_SUCCESS) {
            return fail(VulkanOfflineStatus::DeviceError,
                        "vkBeginCommandBuffer failed");
        }
        target.transition(command_buffer, VK_IMAGE_LAYOUT_GENERAL, 0,
                          VK_ACCESS_SHADER_WRITE_BIT,
                          VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                          VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
        history.transition(command_buffer, VK_IMAGE_LAYOUT_GENERAL, 0,
                           VK_ACCESS_SHADER_READ_BIT,
                           VK_PIPELINE_STAGE_ALL_COMMANDS_BIT,
                           VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
        const VkClearColorValue clear{};
        history.clear(command_buffer, clear, VK_ACCESS_SHADER_READ_BIT,
                      VK_PIPELINE_STAGE_ALL_COMMANDS_BIT);
        pipeline.trace(command_buffer, extent, scene.camera());
        target.transition(command_buffer,
                          VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
                          VK_ACCESS_SHADER_WRITE_BIT,
                          VK_ACCESS_TRANSFER_READ_BIT,
                          VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                          VK_PIPELINE_STAGE_TRANSFER_BIT);
        history.transition(command_buffer,
                           VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
                           VK_ACCESS_SHADER_READ_BIT,
                           VK_ACCESS_TRANSFER_WRITE_BIT,
                           VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR,
                           VK_PIPELINE_STAGE_TRANSFER_BIT);
        history.copyFrom(command_buffer, target.image(), extent);
        history.transition(command_buffer, VK_IMAGE_LAYOUT_GENERAL,
                           VK_ACCESS_TRANSFER_WRITE_BIT,
                           VK_ACCESS_SHADER_READ_BIT,
                           VK_PIPELINE_STAGE_TRANSFER_BIT,
                           VK_PIPELINE_STAGE_RAY_TRACING_SHADER_BIT_KHR);
        if (denoise) {
            status = recordGpuDenoise(context, denoiser, target,
                                      denoise_target, aov, command_buffer,
                                      extent, readback.buffer, error);
            if (status != VulkanOfflineStatus::Ok) {
                return fail(status, error);
            }
        } else {
            target.copyToBuffer(command_buffer, readback.buffer);
        }
        if (vkEndCommandBuffer(command_buffer) != VK_SUCCESS) {
            return fail(VulkanOfflineStatus::DeviceError,
                        "vkEndCommandBuffer failed");
        }

        VkSubmitInfo submit{};
        submit.sType = VK_STRUCTURE_TYPE_SUBMIT_INFO;
        submit.commandBufferCount = 1;
        submit.pCommandBuffers = &command_buffer;
        if (vkQueueSubmit(context.graphics_queue(), 1, &submit,
                          VK_NULL_HANDLE) != VK_SUCCESS) {
            return fail(VulkanOfflineStatus::DeviceError,
                        "vkQueueSubmit failed for the offline frame");
        }
        if (vkQueueWaitIdle(context.graphics_queue()) != VK_SUCCESS) {
            return fail(VulkanOfflineStatus::DeviceError,
                        "waiting for the offline frame failed");
        }

        radiance.resize(float_count);
        std::memcpy(radiance.data(), readback.mapped,
                    float_count * sizeof(float));
        for (size_t pixel = 0; pixel < radiance.size() / 4u; ++pixel) {
            radiance[pixel * 4u + 3u] = 1.0f;
        }
        if (aovs != nullptr) {
            *aovs = {};
            const size_t pixels = static_cast<size_t>(image.extent.width) *
                                  image.extent.height;
            const float* aov0 = aov.data(0);
            const float* aov1 = aov.data(1);
            const float* aov2 = aov.data(2);
            if ((image.aov_flags & TENON_RENDER_AOV_LINEAR_DEPTH) != 0) {
                aovs->depth.resize(pixels);
            }
            if ((image.aov_flags & TENON_RENDER_AOV_MOTION_VECTORS) != 0) {
                aovs->motion.resize(pixels * 2u);
            }
            if ((image.aov_flags & TENON_RENDER_AOV_NORMALS) != 0) {
                aovs->normals.resize(pixels * 3u);
            }
            if ((image.aov_flags & TENON_RENDER_AOV_ALBEDO) != 0) {
                aovs->albedo.resize(pixels * 4u);
            }
            if ((image.aov_flags & TENON_RENDER_AOV_ROUGHNESS) != 0) {
                aovs->roughness.resize(pixels);
            }
            if ((image.aov_flags &
                 TENON_RENDER_AOV_SPECULAR_HIT_DISTANCE) != 0) {
                aovs->specular_distance.resize(pixels);
            }
            for (size_t pixel = 0; pixel < pixels; ++pixel) {
                const size_t offset = pixel * 4u;
                if (!aovs->depth.empty()) {
                    aovs->depth[pixel] = aov0[offset];
                }
                if (!aovs->roughness.empty()) {
                    aovs->roughness[pixel] = aov0[offset + 1u];
                }
                if (!aovs->motion.empty()) {
                    aovs->motion[pixel * 2u] = aov0[offset + 2u];
                    aovs->motion[pixel * 2u + 1u] = aov0[offset + 3u];
                }
                if (!aovs->normals.empty()) {
                    aovs->normals[pixel * 3u] = aov1[offset];
                    aovs->normals[pixel * 3u + 1u] = aov1[offset + 1u];
                    aovs->normals[pixel * 3u + 2u] = aov1[offset + 2u];
                }
                if (!aovs->specular_distance.empty()) {
                    aovs->specular_distance[pixel] = aov1[offset + 3u];
                }
                if (!aovs->albedo.empty()) {
                    aovs->albedo[offset] = aov2[offset];
                    aovs->albedo[offset + 1u] = aov2[offset + 1u];
                    aovs->albedo[offset + 2u] = aov2[offset + 2u];
                    aovs->albedo[offset + 3u] = aov2[offset + 3u];
                }
            }
        }
        error.clear();
        return VulkanOfflineStatus::Ok;
    } catch (const std::bad_alloc&) {
        target.shutdown(context.device());
        scene.shutdown(context.device());
        error = "out of memory rendering the Vulkan offline frame";
        return VulkanOfflineStatus::OutOfMemory;
    } catch (const std::exception& exception) {
        target.shutdown(context.device());
        scene.shutdown(context.device());
        error = exception.what();
        return VulkanOfflineStatus::InternalError;
    } catch (...) {
        target.shutdown(context.device());
        scene.shutdown(context.device());
        error = "unexpected Vulkan offline render failure";
        return VulkanOfflineStatus::InternalError;
    }
}

} // namespace tenon::render
