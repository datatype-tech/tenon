#include "mortis/MortisShaderCompiler.h"

#include <mutex>

#include <glslang/Public/ResourceLimits.h>
#include <glslang/Public/ShaderLang.h>
#include <SPIRV/GlslangToSpv.h>

namespace tenon::mortis {
namespace {

bool initializeGlslang(std::string& error)
{
    static std::once_flag once;
    static bool available = false;
    static std::string failure;
    std::call_once(once, [] {
        available = glslang::InitializeProcess();
        if (!available) {
            failure = "glslang::InitializeProcess failed";
        }
    });
    if (!available) {
        error = failure;
    }
    return available;
}

EShLanguage languageFor(VkShaderStageFlagBits stage)
{
    switch (stage) {
    case VK_SHADER_STAGE_RAYGEN_BIT_KHR:
        return EShLangRayGen;
    case VK_SHADER_STAGE_MISS_BIT_KHR:
        return EShLangMiss;
    case VK_SHADER_STAGE_CLOSEST_HIT_BIT_KHR:
        return EShLangClosestHit;
    case VK_SHADER_STAGE_VERTEX_BIT:
        return EShLangVertex;
    case VK_SHADER_STAGE_FRAGMENT_BIT:
        return EShLangFragment;
    case VK_SHADER_STAGE_COMPUTE_BIT:
        return EShLangCompute;
    default:
        return EShLangCount;
    }
}

} // namespace

bool MortisShaderCompiler::compile(const char* source,
                                   VkShaderStageFlagBits stage,
                                   std::vector<uint32_t>& spirv,
                                   std::string& error) const
{
    if (source == nullptr) {
        error = "null shader source";
        return false;
    }
    if (!initializeGlslang(error)) {
        return false;
    }

    const EShLanguage language = languageFor(stage);
    if (language == EShLangCount) {
        error = "unsupported shader stage";
        return false;
    }

    glslang::TShader shader(language);
    shader.setStrings(&source, 1);
    shader.setEnvInput(glslang::EShSourceGlsl, language,
                       glslang::EShClientVulkan, 460);
    shader.setEnvClient(glslang::EShClientVulkan,
                        glslang::EShTargetVulkan_1_2);
    shader.setEnvTarget(glslang::EShTargetSpv, glslang::EShTargetSpv_1_4);
    shader.setEntryPoint("main");
    shader.setSourceEntryPoint("main");

    const EShMessages messages = static_cast<EShMessages>(
        EShMsgSpvRules | EShMsgVulkanRules);
    if (!shader.parse(GetDefaultResources(), 460, false, messages)) {
        error = shader.getInfoLog();
        if (error.empty()) {
            error = "GLSL parse failed";
        }
        return false;
    }

    glslang::TProgram program;
    program.addShader(&shader);
    if (!program.link(messages)) {
        error = program.getInfoLog();
        if (error.empty()) {
            error = "GLSL link failed";
        }
        return false;
    }

    glslang::SpvOptions options;
    options.disableOptimizer = true;
    options.generateDebugInfo = false;
    options.stripDebugInfo = true;
    glslang::GlslangToSpv(*program.getIntermediate(language), spirv,
                          &options);
    if (spirv.empty()) {
        error = "SPIR-V generation produced no code";
        return false;
    }
    return true;
}

} // namespace tenon::mortis
