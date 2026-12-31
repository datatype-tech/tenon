if(TENON_BID_RUNTIME)
    foreach(src runtime.h core.c collections.c math.c text.c)
        install(FILES "${TENON_BID_RUNTIME}/${src}" DESTINATION share/tenon/portable/bidrt)
    endforeach()
else()
    message(STATUS "Set TENON_BID_RUNTIME to install portable game support with the SDK")
endif()
# Keep the core API and Windows surface declarations available to the export toolchain.
install(FILES tools/ngx_windows.py tools/ngx_linux.py DESTINATION share/tenon/tools)
install(FILES native/render/ngx/live.c native/render/ngx/generation.cpp native/render/ngx/camera.hpp
    DESTINATION share/tenon/native/render/ngx)
install(FILES native/render/vulkan/timing.c native/render/vulkan/pacing.c DESTINATION share/tenon/native/render/vulkan)
set(player_vk "")
if(TENON_VULKAN)
    set(player_vk "${vulkan_headers_src}/include")
    install(FILES "${player_vk}/vulkan/vulkan.h" "${player_vk}/vulkan/vulkan_win32.h" "${player_vk}/vulkan/vulkan_core.h" "${player_vk}/vulkan/vk_platform.h"
        DESTINATION share/tenon/portable/include/vulkan)
    install(DIRECTORY "${player_vk}/vk_video" DESTINATION share/tenon/portable/include)
endif()
file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/tenon.portable"
    CONTENT "${stb_src}\n${cgltf_src}\n${TENON_BID_RUNTIME}\n${sdl_src}\n${player_vk}\n${meshoptimizer_src}/src\n")
install(FILES ${mesh_codec} "${meshoptimizer_src}/src/meshoptimizer.h" DESTINATION share/tenon/portable/include/meshoptimizer)
install(FILES cmake/ExportTargets.cmake DESTINATION share/tenon/cmake)
install(DIRECTORY portable DESTINATION share/tenon PATTERN "__pycache__" EXCLUDE)
install(FILES native/audio/wave.c native/audio/clip.c native/audio/clip_stream.c
    native/audio/source.c native/audio/pcm.c native/audio/program.c native/audio/process.c native/audio/bus.c
    DESTINATION share/tenon/native/audio)
install(DIRECTORY native/assets native/diagnostics DESTINATION share/tenon/native)
install(DIRECTORY native/ DESTINATION share/tenon/native FILES_MATCHING
    PATTERN "*.h" PATTERN "assets" EXCLUDE PATTERN "diagnostics" EXCLUDE PATTERN "compat" EXCLUDE)
install(FILES "${stb_src}/stb_image.h" "${stb_src}/stb_image_write.h"
    "${stb_src}/stb_truetype.h" "${stb_src}/stb_vorbis.c" "${cgltf_src}/cgltf.h" DESTINATION share/tenon/portable/include)

# The game host is built later with the SDK's headers. Record the interface
# used by the precompiled SDL bridge so mismatches fail before packaging.
set(layout_inputs "${CMAKE_CURRENT_SOURCE_DIR}/portable/player-layout.txt")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${layout_inputs}")
file(STRINGS "${layout_inputs}" layout_headers)
set(layout_hashes "")
foreach(header IN LISTS layout_headers)
    set(source "${CMAKE_CURRENT_SOURCE_DIR}/${header}")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${source}")
    file(SHA256 "${source}" digest)
    string(APPEND layout_hashes "${digest}")
endforeach()
string(SHA256 layout "${layout_hashes}")
file(CONFIGURE OUTPUT "${generated}/player_layout.c" CONTENT
    "const char tenon_player_layout[] = \"TENON_SDL_@layout@\";\n" @ONLY)
add_library(tenon_sdl_player STATIC "${generated}/player_layout.c"
    portable/linux/window.c portable/linux/input.c portable/linux/audio.c portable/linux/text_sdl.c)
target_include_directories(tenon_sdl_player PRIVATE portable/src native)
target_link_libraries(tenon_sdl_player PRIVATE SDL3::SDL3-static)
add_dependencies(tenon tenon_sdl_player)
install(FILES "$<TARGET_FILE:tenon_sdl_player>" "$<TARGET_FILE:SDL3::SDL3-static>"
    DESTINATION share/tenon/portable/lib)
