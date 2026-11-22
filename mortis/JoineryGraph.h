#pragma once

#include <string>
#include <vector>

#include <vulkan/vulkan.h>

namespace tenon::mortis {

// A JoineryGraph is a dry-fit of the frame structure. A pass emits tenons
// (outputs) and receives mortises (inputs). Shoulders are the contact
// constraints: kind, format, extent and required usage. Nothing is executed
// until every mortise has exactly one earlier tenon and all shoulders fit.
enum class JoineryKind { Image, AccelerationStructure };
enum class JoineryRole { Tenon, Mortise };

enum class JoineryFitting {
    Fitted,
    MissingTenon,
    DuplicateTenon,
    GrainMismatch,
    OrderViolation,
    InvalidResource,
};

struct JoineryGrain {
    JoineryKind kind = JoineryKind::Image;
    VkFormat format = VK_FORMAT_UNDEFINED;
    VkExtent2D extent{};
    VkImageUsageFlags usage = 0;
};

struct JoineryShoulder {
    JoineryKind kind = JoineryKind::Image;
    VkFormat format = VK_FORMAT_UNDEFINED;
    VkExtent2D extent{};
    VkImageUsageFlags required_usage = 0;
};

struct JoineryPort {
    JoineryRole role = JoineryRole::Mortise;
    int resource = -1;
    JoineryShoulder shoulder{};
};

struct JoineryPass {
    std::string name;
    std::vector<JoineryPort> ports;
};

class JoineryGraph {
public:
    int addResource(JoineryGrain grain);
    void addPass(std::string name, std::vector<JoineryPort> ports);
    JoineryFitting dryFit(std::string& message) const;

private:
    std::vector<JoineryGrain> resources_;
    std::vector<JoineryPass> passes_;
};

} // namespace tenon::mortis
