// Headless link/runtime check for the installed backend dependency stack.
#include <SDL3/SDL.h>
#include <vulkan/vulkan.h>
#include <vk_mem_alloc.h>
#include <glslang/Public/ShaderLang.h>
#include <glslang/Public/ResourceLimits.h>
#include <SPIRV/GlslangToSpv.h>
#include <spirv_reflect.h>
#include <Jolt/Jolt.h>
#include <Jolt/RegisterTypes.h>
#include <stb_image.h>
#include <stb_image_write.h>
#include <stb_truetype.h>
#define STB_VORBIS_HEADER_ONLY
#include <stb_vorbis.c>
#include <zlib.h>
#include <cgltf.h>
#include <lmdb.h>
#include <OpenImageDenoise/oidn.h>
#include <phonon.h>
#include <dr_wav.h>
#include <dr_mp3.h>
#include <dr_flac.h>
#include <glm/glm.hpp>
#include <meshoptimizer.h>
#include <encoder/basisu_enc.h>
#include <ixwebsocket/IXWebSocket.h>
#include <openssl/ssl.h>
#include <imgui.h>
#include <imgui_impl_sdl3.h>
#include <imgui_impl_vulkan.h>
#include <nfd.h>

#include <cmath>
#include <cstring>
#include <iostream>
#include <stdexcept>
#include <vector>

namespace {
void require(bool value, const char* message)
{
    if (!value)
        throw std::runtime_error(message);
}

void count_bytes(void* context, void*, int size)
{
    *static_cast<int*>(context) += size;
}

void append_bytes(void* context, void* data, int size)
{
    auto& bytes = *static_cast<std::vector<unsigned char>*>(context);
    auto* first = static_cast<unsigned char*>(data);
    bytes.insert(bytes.end(), first, first + size);
}
}

int main()
{
    try {
        require(SDL_GetVersion() >= 3000000, "SDL3 version");
        require(SDL_Init(0), "SDL3 init");
        SDL_Quit();
        require(vkGetInstanceProcAddr(VK_NULL_HANDLE, "vkCreateInstance") != nullptr, "Vulkan loader");
        auto volatile vma_entry = &vmaBuildStatsString;
        require(vma_entry != nullptr, "VMA symbols");

        require(glslang::InitializeProcess(), "glslang init");
        {
            const char* source = "#version 450\nvoid main() { gl_Position = vec4(0.0); }\n";
            glslang::TShader shader(EShLangVertex);
            shader.setStrings(&source, 1);
            shader.setEnvInput(glslang::EShSourceGlsl, EShLangVertex, glslang::EShClientVulkan, 450);
            shader.setEnvClient(glslang::EShClientVulkan, glslang::EShTargetVulkan_1_0);
            shader.setEnvTarget(glslang::EShTargetSpv, glslang::EShTargetSpv_1_0);
            auto messages = static_cast<EShMessages>(EShMsgSpvRules | EShMsgVulkanRules);
            require(shader.parse(GetDefaultResources(), 450, false, messages), shader.getInfoLog());
            glslang::TProgram program;
            program.addShader(&shader);
            require(program.link(messages), program.getInfoLog());
            std::vector<unsigned int> spirv;
            glslang::GlslangToSpv(*program.getIntermediate(EShLangVertex), spirv);
            SpvReflectShaderModule reflected{};
            require(spvReflectCreateShaderModule(spirv.size() * sizeof(unsigned int), spirv.data(), &reflected) == SPV_REFLECT_RESULT_SUCCESS, "SPIR-V reflection");
            require(reflected.shader_stage == SPV_REFLECT_SHADER_STAGE_VERTEX_BIT, "reflected shader stage");
            spvReflectDestroyShaderModule(&reflected);
        }
        glslang::FinalizeProcess();
        JPH::RegisterDefaultAllocator();

        const unsigned char pixel[] = {255, 0, 0, 255};
        int png_bytes = 0;
        require(stbi_write_png_to_func(count_bytes, &png_bytes, 1, 1, 4, pixel, 4) != 0 && png_bytes > 0, "stb image write");
        std::vector<unsigned char> png;
        require(stbi_write_png_to_func(append_bytes, &png, 1, 1, 4, pixel, 4) != 0, "PNG memory encode");
        int width = 0, height = 0, channels = 0;
        auto* image = stbi_load_from_memory(png.data(), static_cast<int>(png.size()), &width, &height, &channels, 4);
        require(image != nullptr && width == 1 && height == 1 && std::memcmp(image, pixel, sizeof(pixel)) == 0, "PNG round trip");
        stbi_image_free(image);
        const unsigned char invalid_data[32]{};
        require(stbtt_GetNumberOfFonts(invalid_data) == 0, "TrueType invalid input");
        int vorbis_error = 0;
        require(stb_vorbis_open_memory(invalid_data, sizeof(invalid_data), &vorbis_error, nullptr) == nullptr && vorbis_error != 0, "Vorbis invalid input");
        unsigned char compressed[128]{};
        uLongf compressed_size = sizeof(compressed);
        require(compress(compressed, &compressed_size, pixel, sizeof(pixel)) == Z_OK, "zlib compress");
        unsigned char decoded[sizeof(pixel)]{};
        uLongf decoded_size = sizeof(decoded);
        require(uncompress(decoded, &decoded_size, compressed, compressed_size) == Z_OK && std::memcmp(pixel, decoded, sizeof(pixel)) == 0, "zlib round trip");

        const char gltf[] = "{\"asset\":{\"version\":\"2.0\"}}";
        cgltf_options options{};
        cgltf_data* data = nullptr;
        require(cgltf_parse(&options, gltf, sizeof(gltf) - 1, &data) == cgltf_result_success, "cgltf parse");
        cgltf_free(data);
        MDB_env* environment = nullptr;
        require(mdb_env_create(&environment) == 0, "LMDB create");
        mdb_env_close(environment);

        OIDNDevice device = oidnNewDevice(OIDN_DEVICE_TYPE_CPU);
        require(device != nullptr, "OIDN CPU device");
        oidnCommitDevice(device);
        require(oidnGetDeviceError(device, nullptr) == OIDN_ERROR_NONE, "OIDN commit");
        oidnReleaseDevice(device);
        IPLContextSettings settings{};
        settings.version = STEAMAUDIO_VERSION;
        IPLContext context = nullptr;
        require(iplContextCreate(&settings, &context) == IPL_STATUS_SUCCESS, "Steam Audio context");
        iplContextRelease(&context);
        require(drwav_version_string() && drmp3_version_string() && drflac_version_string(), "dr_libs versions");
        require(std::abs(glm::length(glm::vec3(0.0f, 3.0f, 4.0f)) - 5.0f) < 0.001f, "GLM vector math");
        require(meshopt_encodeIndexBufferBound(3, 3) > 0, "meshoptimizer");
        require(basisu::basisu_encoder_init(), "Basis Universal encoder");
        ix::WebSocket websocket;
        websocket.setUrl("ws://127.0.0.1"); // no connection is opened
        require(TLS_method() != nullptr, "OpenSSL TLS");
        IMGUI_CHECKVERSION();
        ImGui::CreateContext();
        ImGui::GetIO().ConfigFlags |= ImGuiConfigFlags_DockingEnable;
        require((ImGui::GetIO().ConfigFlags & ImGuiConfigFlags_DockingEnable) != 0, "ImGui docking");
        ImGui::DestroyContext();
        auto volatile sdl_backend = &ImGui_ImplSDL3_InitForVulkan;
        auto volatile vulkan_backend = &ImGui_ImplVulkan_LoadFunctions;
        require(sdl_backend != nullptr && vulkan_backend != nullptr, "ImGui backend symbols");
        NFD_ClearError(); // no desktop dialog/session is required
        std::cout << "Tenon dependency check passed (headless)\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
