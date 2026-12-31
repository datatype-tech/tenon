# Opt in with a locally provisioned NVIDIA NGX SDK. Never download or package its runtime.
set(TENON_DLSS_SDK "" CACHE PATH "Root of the NVIDIA DLSS SDK for Linux x86-64")
option(TENON_DLSS_MODULE "Allow the full Vulkan renderer to use a local Tenon NGX adapter" ON)
set(TENON_NGX_PROJECT_ID "1a5dd409-71b0-48c3-b611-d918b7db200c" CACHE STRING "NGX project UUID")
if(TENON_VULKAN)
    target_compile_definitions(tenon_native PRIVATE TENON_PRESENT=1)
    target_sources(tenon_native PRIVATE native/render/vulkan/reconstruction.c
        native/render/vulkan/surface.c native/render/vulkan/surface_storage.c native/render/vulkan/present.c
        native/render/vulkan/display.c native/render/vulkan/display_pipeline.c
        native/render/layers.c native/render/vulkan/hud.c native/render/vulkan/hud_pipeline.c
        native/render/vulkan/present_device.c native/render/vulkan/swapchain.c
        native/render/vulkan/blit.c native/render/vulkan/latency.c native/render/vulkan/timing.c
        native/render/vulkan/pacing.c)
endif()
set(ngx_renderer native/render/vulkan/ngx_setup.c native/render/vulkan/ngx_evaluate.c
    native/render/vulkan/generation.cpp native/render/vulkan/generation_setup.cpp
    native/render/vulkan/generation_inputs.cpp native/render/vulkan/generation_archive.cpp)
if(TENON_DLSS_SDK)
    if(NOT TENON_VULKAN)
        message(FATAL_ERROR "TENON_DLSS_SDK requires TENON_VULKAN=ON")
    endif()
    set(ngx_archive "${TENON_DLSS_SDK}/lib/Linux_x86_64/libnvsdk_ngx.a")
    if(NOT CMAKE_SYSTEM_NAME STREQUAL "Linux" OR NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^(x86_64|amd64|AMD64)$")
        message(FATAL_ERROR "TENON_DLSS_SDK requires a Linux x86-64 target")
    endif()
    foreach(file helpers_vk helpers_dlssd_vk helpers_dlssg_vk defs_dlssd defs_dlssg params_dlssg)
        if(NOT EXISTS "${TENON_DLSS_SDK}/include/nvsdk_ngx_${file}.h")
            message(FATAL_ERROR "Missing include/nvsdk_ngx_${file}.h in TENON_DLSS_SDK. "
                "Provide the complete Linux SDK with Super Resolution, Ray Reconstruction and Frame Generation headers.")
        endif()
    endforeach()
    if(NOT EXISTS "${ngx_archive}")
        message(FATAL_ERROR "Missing NGX static library at ${ngx_archive}")
    endif()
    string(REGEX REPLACE "[a-fA-F0-9]" "x" uuid_pattern "${TENON_NGX_PROJECT_ID}")
    if(NOT uuid_pattern STREQUAL "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx")
        message(FATAL_ERROR "TENON_NGX_PROJECT_ID must be an 8-4-4-4-12 UUID")
    endif()
    target_compile_definitions(tenon_native PRIVATE TENON_NGX=1 TENON_NGX_ID="${TENON_NGX_PROJECT_ID}"
        TENON_SDK_VERSION="${Tenon_VERSION}")
    target_sources(tenon_native PRIVATE native/render/vulkan/ngx.c ${ngx_renderer})
    target_include_directories(tenon_native SYSTEM PRIVATE "${TENON_DLSS_SDK}/include")
    target_link_libraries(tenon_native PRIVATE "${ngx_archive}" ${CMAKE_DL_LIBS})
    add_library(tenon_ngx SHARED native/render/ngx/live.c native/render/ngx/generation.cpp)
    target_include_directories(tenon_ngx SYSTEM PRIVATE "${TENON_DLSS_SDK}/include"
        "${vulkan_headers_src}/include")
    target_compile_definitions(tenon_ngx PRIVATE TENON_NGX_ID="${TENON_NGX_PROJECT_ID}"
        TENON_SDK_VERSION="${Tenon_VERSION}")
    set_target_properties(tenon_ngx PROPERTIES LINKER_LANGUAGE CXX C_VISIBILITY_PRESET hidden CXX_VISIBILITY_PRESET hidden)
    target_link_libraries(tenon_ngx PRIVATE "${ngx_archive}" ${CMAKE_DL_LIBS})
    target_link_options(tenon_ngx PRIVATE "LINKER:--exclude-libs,ALL" "LINKER:-z,defs")
    message(STATUS "Tenon: NVIDIA NGX DLSS SR / DLAA / RR / frame generation enabled (external runtime required)")
elseif(TENON_DLSS_MODULE AND TENON_VULKAN AND CMAKE_SYSTEM_NAME STREQUAL "Linux" AND
       CMAKE_SYSTEM_PROCESSOR MATCHES "^(x86_64|amd64|AMD64)$")
    set(tenon_ngx_module ON)
    target_compile_definitions(tenon_native PRIVATE TENON_NGX=1 TENON_NGX_MODULE=1)
    target_sources(tenon_native PRIVATE ${ngx_renderer}
        native/render/vulkan/ngx_module.c native/render/vulkan/ngx_session.c)
    target_link_libraries(tenon_native PRIVATE ${CMAKE_DL_LIBS})
    message(STATUS "Tenon: optional external NGX module, absent by default")
endif()
unset(ngx_renderer)
