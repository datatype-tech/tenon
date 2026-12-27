include(FetchContent)

# Configure only the library targets selected in Dependencies.cmake.
function(tenon_source name url digest)
    set(suffix tar.gz)
    if(url MATCHES "[.]zip$")
        set(suffix zip)
    endif()
    FetchContent_Declare(${name}
        URL "${url}" URL_HASH "SHA256=${digest}" TLS_VERIFY ON
        DOWNLOAD_DIR "${CMAKE_BINARY_DIR}/downloads" DOWNLOAD_NAME "${name}.${suffix}"
        SOURCE_SUBDIR _tenon_unpack_only)
    FetchContent_MakeAvailable(${name})
    set(${name}_src "${${name}_SOURCE_DIR}" PARENT_SCOPE)
endfunction()

tenon_source(steam
    https://github.com/ValveSoftware/steam-audio/releases/download/v4.8.1/steamaudio_4.8.1.zip
    4a0aa5ec1176f38f0b0993a37c2259d9e86f27e22d5e24f83ec4c3cb9a1d5449)
tenon_source(sdl
    https://github.com/libsdl-org/SDL/releases/download/release-3.4.22/SDL3-3.4.22.tar.gz
    60311d7eb782ba4db8dcf29c01c25e04071973a464a31dd96016dcdbe3ec9427)
tenon_source(jolt
    https://codeload.github.com/jrouwe/JoltPhysics/tar.gz/refs/tags/v5.7.0
    9a0a405f2375dc4bd9f72486c56e1cbc7794c6a62e42fc48fadea45dfc93dacc)
tenon_source(stb
    https://codeload.github.com/nothings/stb/tar.gz/21866938dc8288aec83f31bb02e655a0d3847cd7
    53acae7521c3456309e5ca44a738819040e2c458b1a8e808d2950abbea5e146c)
if(TENON_VULKAN)
tenon_source(vulkan_headers
    https://codeload.github.com/KhronosGroup/Vulkan-Headers/tar.gz/refs/tags/vulkan-sdk-1.4.370.0
    e5c30210ffe513138552c12f5e3cc98224c9982df6ed93a4b7c76e7a8524ac1e)
endif()
tenon_source(cgltf
    https://codeload.github.com/jkuhlmann/cgltf/tar.gz/refs/tags/v1.15
    84e352092e5cd6aab7f66de62ddb66beb5e6f18d412ca9d12950d7a55bfef25a)
