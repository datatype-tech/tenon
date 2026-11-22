#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <vulkan/vulkan.h>

namespace tenon::mortis {

class MortisShaderCompiler {
public:
    bool compile(const char* source, VkShaderStageFlagBits stage,
                 std::vector<uint32_t>& spirv, std::string& error) const;
};

} // namespace tenon::mortis
