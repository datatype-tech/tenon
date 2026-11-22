#include "mortis/JoineryGraph.h"

#include <cstdio>

namespace {

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,    \
                         #condition);                                          \
            return 1;                                                          \
        }                                                                      \
    } while (0)

using tenon::mortis::JoineryFitting;
using tenon::mortis::JoineryGrain;
using tenon::mortis::JoineryGraph;
using tenon::mortis::JoineryKind;
using tenon::mortis::JoineryPort;
using tenon::mortis::JoineryRole;
using tenon::mortis::JoineryShoulder;

JoineryShoulder image_shoulder(VkFormat format, VkExtent2D extent,
                               VkImageUsageFlags usage)
{
    return {JoineryKind::Image, format, extent, usage};
}

int test_fitted()
{
    JoineryGraph graph;
    const VkExtent2D extent{320, 240};
    const int scene = graph.addResource(
        {JoineryKind::AccelerationStructure, VK_FORMAT_UNDEFINED, {}, 0});
    const int radiance = graph.addResource(
        {JoineryKind::Image, VK_FORMAT_R8G8B8A8_UNORM, extent,
         VK_IMAGE_USAGE_STORAGE_BIT | VK_IMAGE_USAGE_TRANSFER_SRC_BIT});
    const int present = graph.addResource(
        {JoineryKind::Image, VK_FORMAT_R8G8B8A8_UNORM, extent,
         VK_IMAGE_USAGE_TRANSFER_DST_BIT});
    graph.addPass("BuildScene",
                  {{JoineryRole::Tenon, scene,
                    {JoineryKind::AccelerationStructure, VK_FORMAT_UNDEFINED,
                     {}, 0}}});
    graph.addPass("TraceRays",
                  {{JoineryRole::Mortise, scene,
                    {JoineryKind::AccelerationStructure, VK_FORMAT_UNDEFINED,
                     {}, 0}},
                   {JoineryRole::Tenon, radiance,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, extent,
                                   VK_IMAGE_USAGE_STORAGE_BIT)}});
    graph.addPass("Present",
                  {{JoineryRole::Mortise, radiance,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, extent,
                                   VK_IMAGE_USAGE_TRANSFER_SRC_BIT)},
                   {JoineryRole::Tenon, present,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, extent,
                                   VK_IMAGE_USAGE_TRANSFER_DST_BIT)}});
    std::string message;
    CHECK(graph.dryFit(message) == JoineryFitting::Fitted);
    return 0;
}

int test_missing_tenon()
{
    JoineryGraph graph;
    const int image = graph.addResource(
        {JoineryKind::Image, VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
         VK_IMAGE_USAGE_STORAGE_BIT});
    graph.addPass("OnlyMortise",
                  {{JoineryRole::Mortise, image,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
                                   VK_IMAGE_USAGE_STORAGE_BIT)}});
    std::string message;
    CHECK(graph.dryFit(message) == JoineryFitting::MissingTenon);
    return 0;
}

int test_grain_mismatch()
{
    JoineryGraph graph;
    const int image = graph.addResource(
        {JoineryKind::Image, VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
         VK_IMAGE_USAGE_STORAGE_BIT});
    graph.addPass("Build",
                  {{JoineryRole::Tenon, image,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
                                   VK_IMAGE_USAGE_STORAGE_BIT)}});
    graph.addPass("Use",
                  {{JoineryRole::Mortise, image,
                    image_shoulder(VK_FORMAT_B8G8R8A8_UNORM, {8, 8},
                                   VK_IMAGE_USAGE_STORAGE_BIT)}});
    std::string message;
    CHECK(graph.dryFit(message) == JoineryFitting::GrainMismatch);
    return 0;
}

int test_duplicate_tenon()
{
    JoineryGraph graph;
    const int image = graph.addResource(
        {JoineryKind::Image, VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
         VK_IMAGE_USAGE_STORAGE_BIT});
    graph.addPass("First",
                  {{JoineryRole::Tenon, image,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
                                   VK_IMAGE_USAGE_STORAGE_BIT)}});
    graph.addPass("Second",
                  {{JoineryRole::Tenon, image,
                    image_shoulder(VK_FORMAT_R8G8B8A8_UNORM, {8, 8},
                                   VK_IMAGE_USAGE_STORAGE_BIT)}});
    std::string message;
    CHECK(graph.dryFit(message) == JoineryFitting::DuplicateTenon);
    return 0;
}

} // namespace

int main()
{
    if (test_fitted() != 0 || test_missing_tenon() != 0 ||
        test_grain_mismatch() != 0 || test_duplicate_tenon() != 0) {
        return 1;
    }
    std::puts("joinery dry fit passed");
    return 0;
}
