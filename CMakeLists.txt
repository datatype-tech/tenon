cmake_minimum_required(VERSION 3.28)
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/bid.mod")
file(STRINGS "${CMAKE_CURRENT_SOURCE_DIR}/bid.mod" sdk_package)
if(NOT sdk_package MATCHES "^package tenon ([0-9]+[.][0-9]+[.][0-9]+)$")
    message(FATAL_ERROR "Expected package tenon X.Y.Z in bid.mod")
endif()
project(Tenon VERSION "${CMAKE_MATCH_1}" LANGUAGES C)

option(TENON_BUILD_DEPENDENCIES "Build the Bid engine with its pinned native dependencies" ON)
option(TENON_LEGACY_ABI "Also build the standalone Tenon runtime ABI v1" OFF)
if(DEFINED TENON_BUILD_TESTS)
    set(BUILD_TESTING "${TENON_BUILD_TESTS}")
endif()
include(CTest)
if(TENON_LEGACY_ABI OR NOT TENON_BUILD_DEPENDENCIES)
    include(cmake/Compatibility.cmake)
    if(NOT TENON_BUILD_DEPENDENCIES)
        return()
    endif()
endif()
if(NOT CMAKE_SYSTEM_NAME STREQUAL "Linux" OR NOT CMAKE_SYSTEM_PROCESSOR MATCHES "^(x86_64|amd64|aarch64|arm64)$")
    message(FATAL_ERROR "Build the Tenon SDK for Linux x86-64 or AArch64.")
endif()
set(portable_default OFF)
if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(aarch64|arm64)$")
    set(portable_default ON)
endif()
option(TENON_PORTABLE_ONLY "Build the portable SDK without native library dependencies" ${portable_default})
if(NOT TENON_PORTABLE_ONLY)
    if(portable_default)
        message(FATAL_ERROR "Use TENON_PORTABLE_ONLY=ON on ARM64. Steam Audio requires Linux x86-64.")
    endif()
    enable_language(CXX)
endif()
if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
set(CMAKE_ARCHIVE_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/lib")
set(CMAKE_LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/lib")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/bin")
# For out-of-tree developer builds only. Installed programs use share/tenon.
file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/tenon.source" CONTENT "${CMAKE_CURRENT_SOURCE_DIR}")

find_program(BID bid REQUIRED)
file(REAL_PATH "${BID}" bid_real)
cmake_path(GET bid_real PARENT_PATH bid_bin)
option(TENON_VULKAN "Build Vulkan KHR ray tracing and compute backends" ON)
option(TENON_NATIVE_PREVIEW "Use optional native mesh, live shading, light probes and RGB kernels" OFF)

find_path(TENON_BID_RUNTIME runtime.h
    HINTS "${bid_bin}/../runtime" "${bid_bin}/../share/bid/runtime"
    DOC "Bid C runtime directory for portable games" NO_DEFAULT_PATH NO_CMAKE_FIND_ROOT_PATH)

set(CMAKE_C_STANDARD 17)
set(CMAKE_C_EXTENSIONS OFF)

set(generated "${CMAKE_BINARY_DIR}/generated")
add_custom_target(tenon_source_limits
    COMMAND "${CMAKE_COMMAND}" -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/SourceLimits.cmake"
    COMMENT "Checking the 200-line limit on project sources" VERBATIM)
if(TENON_PORTABLE_ONLY)
    include(cmake/PortableOnly.cmake)
    return()
endif()

find_program(BID_BIND bid-bind HINTS "${bid_bin}" REQUIRED)
find_package(Threads REQUIRED)
find_package(embree 4 CONFIG REQUIRED)
find_package(PkgConfig REQUIRED)
find_package(Freetype REQUIRED)
find_package(ZLIB REQUIRED)
pkg_check_modules(CURL REQUIRED IMPORTED_TARGET libcurl)
pkg_check_modules(HARFBUZZ REQUIRED IMPORTED_TARGET harfbuzz)
include(cmake/Sources.cmake)
include(cmake/Dependencies.cmake)
set(tenon_shared_physics portable/src/capsule.c portable/src/sweep.c portable/src/body.c portable/src/solver.c portable/src/ray.c
    portable/src/step.c portable/src/box_contact.c portable/src/round_contact.c portable/src/impulse.c)
set_source_files_properties(${tenon_shared_physics} PROPERTIES COMPILE_OPTIONS "-ffp-contract=off")
add_library(tenon_native SHARED ${tenon_shared_physics}
    native/libraries.c native/font.c native/platform/glyph.c native/render/screen.c native/jolt.cpp native/physics/world.cpp native/physics/body.cpp
    native/platform/window.c native/platform/input.c portable/src/arena.c portable/src/text_events.c portable/linux/text_sdl.c
    portable/net/client.c portable/net/worker.c portable/net/http_linux.c
    native/assets/regions.c native/assets/region_io.c
    native/page_writer.c native/assets/pages.c native/assets/page_cache.c native/assets/page_draw.c
    native/assets/page_pressure.c
    native/assets/blit.c native/assets/sprite.c
    native/assets/atlas.c native/assets/atlas_reuse.c native/assets/atlas_handoff.c
    native/assets/irradiance.c native/assets/dome.c native/assets/mips.c native/assets/image.c native/assets/maps.c
    native/assets/mipfile.c native/assets/mipatlas.c native/assets/mipbudget.c
    native/assets/tile_index.c native/assets/tile_plan.c native/assets/tile_pages.c native/assets/tile_view.c
    native/assets/compressed.c
    native/assets/document.c native/assets/motion.c native/assets/layout.c native/assets/primitive.c native/assets/properties.c
    native/audio/device.c native/audio/clip.c native/audio/clip_stream.c
    native/audio/source.c native/audio/pcm.c
    native/audio/spatial.c native/audio/wave.c
    native/export/meshpack.c native/export/report.c native/export/movie.c native/export/encoder.c native/export/snapshot.c native/export/stage.c native/export/materials.c
    native/render/environment.c native/render/volumes.c native/render/film.c
    native/render/terrain/fields.cpp native/render/terrain/pages.cpp native/render/terrain/buffer.cpp
    native/render/clusters/state.c
    native/render/frame.c native/render/dome.c native/render/dlss.c native/render/mesh.cpp native/render/submit.c native/render/material.c native/render/image.c
    native/render/embree.c native/render/cutout.cpp native/render/attachments.c native/render/traversal.c)
if(TENON_VULKAN)
    find_library(VULKAN_LOADER vulkan REQUIRED)
    target_link_libraries(tenon_native PRIVATE "${VULKAN_LOADER}")
    target_sources(tenon_native PRIVATE native/vulkan.c
    native/render/vulkan/acceleration.c native/render/vulkan/buffer.c native/render/vulkan/texels.c
    native/render/vulkan/descriptors.c native/render/vulkan/device.c
    native/render/vulkan/gpu.c native/render/vulkan/pipeline.c)
else()
    target_sources(tenon_native PRIVATE native/render/no_gpu.c)
endif()

if(TENON_BID_RUNTIME AND EXISTS "${TENON_BID_RUNTIME}/core.c")
    set_source_files_properties(portable/src/arena.c PROPERTIES INCLUDE_DIRECTORIES "${TENON_BID_RUNTIME}")
else()
    set_source_files_properties(portable/src/arena.c PROPERTIES COMPILE_DEFINITIONS TENON_NO_BID_SOURCE=1)
endif()

# Check in the generated Bid modules so 'bid check .' works before CMake runs.
add_dependencies(tenon_native tenon_source_limits)
include(cmake/Inspector.cmake)
add_custom_target(tenon_update_bindings)
include(cmake/Codec.cmake)
include(cmake/DLSS.cmake)
foreach(module tiles film report movie api arena dlss mesh pages regions network environment portable terrain render gltf platform texture effects audio rays motion physics screen traversal)
    add_custom_command(TARGET tenon_update_bindings POST_BUILD
        COMMAND "${BID_BIND}" "native/${module}.bind" -o "native/${module}.bid"
        WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
        COMMENT "Regenerating native/${module}.bid" VERBATIM)
    set(verify "${generated}/${module}_verify.c")
    add_custom_command(
        OUTPUT "${verify}" "${generated}/${module}.bid"
        COMMAND "${CMAKE_COMMAND}" -E make_directory "${generated}"
        COMMAND "${BID_BIND}" native/${module}.bind -o "${generated}/${module}.bid"
                --header "${module}.h" --verify "${verify}"
        COMMAND "${CMAKE_COMMAND}" -E compare_files "native/${module}.bid" "${generated}/${module}.bid"
        DEPENDS native/${module}.bind native/${module}.bid native/${module}.h "${BID_BIND}"
        WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
        COMMENT "Checking native/${module}.bid and generating C ABI assertions"
        VERBATIM)
    target_sources(tenon_native PRIVATE "${verify}")
endforeach()
if(TENON_VULKAN)
    include(cmake/Shaders.cmake)
    target_include_directories(tenon_native SYSTEM PRIVATE "${vulkan_headers_src}/include")
endif()
target_compile_definitions(tenon_native PRIVATE TENON_WITH_JOLT=1)
target_include_directories(tenon_native PRIVATE native)
target_include_directories(tenon_native SYSTEM PRIVATE "${stb_src}" "${cgltf_src}")
target_link_libraries(tenon_native PRIVATE SDL3::SDL3-static phonon PkgConfig::CURL
    Jolt embree ZLIB::ZLIB Freetype::Freetype PkgConfig::HARFBUZZ Threads::Threads m)
# DT_RUNPATH is not inherited by Embree. Load the bundled TBB from our own $ORIGIN.
target_sources(tenon_native PRIVATE native/render/cpu/probes.cpp native/render/cpu/atrous.cpp native/render/cpu/shutter.cpp
    native/render/cpu/radiance.cpp native/render/cpu/transport.cpp native/render/cpu/bake.cpp)
if(TENON_NATIVE_PREVIEW)
    target_compile_definitions(tenon_native PRIVATE TENON_NATIVE_PREVIEW=1)
    target_sources(tenon_native PRIVATE native/render/clusters/hierarchy.cpp native/render/clusters/simplify.cpp)
    target_sources(tenon_native PRIVATE native/render/terrain/selection.cpp native/render/terrain/emit.cpp)
    target_sources(tenon_native PRIVATE native/render/cpu/preview.cpp
        native/render/cpu/display.cpp native/render/cpu/night.cpp
        native/render/cpu/sky.cpp native/render/cpu/water.cpp)
    find_package(TBB 2021 QUIET CONFIG)
    if(TARGET TBB::tbb)
        target_compile_definitions(tenon_native PRIVATE TENON_TBB_ROWS=1)
        target_link_libraries(tenon_native PRIVATE TBB::tbb)
    endif()
else()
    target_sources(tenon_native PRIVATE native/render/cpu/bid.c)
endif()
find_library(TENON_TBB NAMES libtbb.so.12 REQUIRED)
target_link_libraries(tenon_native PRIVATE "-Wl,--push-state,--no-as-needed" "${TENON_TBB}" "-Wl,--pop-state")
target_link_options(tenon_native PRIVATE "LINKER:-z,defs" "LINKER:--exclude-libs,ALL")
set_target_properties(tenon_native PROPERTIES BUILD_RPATH_USE_ORIGIN ON)

file(GLOB_RECURSE bid_sources CONFIGURE_DEPENDS
    "${CMAKE_CURRENT_SOURCE_DIR}/engine/*.bid" "${CMAKE_CURRENT_SOURCE_DIR}/native/*.bid"
    "${CMAKE_CURRENT_SOURCE_DIR}/samples/*.bid")
include(cmake/FilmWorkers.cmake)
set(app "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}/tenon")
add_custom_command(
    OUTPUT "${app}"
    COMMAND "${CMAKE_COMMAND}" -E make_directory "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}"
    COMMAND "${BID}" build . -O2 --link "$<TARGET_FILE:tenon_native>" -o "${app}"
    DEPENDS main.bid bid.mod ${bid_sources} tenon_native "${BID}"
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
    VERBATIM)
set(game_launcher "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}/ember-crossing")
add_custom_command(OUTPUT "${game_launcher}"
    COMMAND "${CMAKE_COMMAND}" -E create_symlink tenon "${game_launcher}"
    DEPENDS "${app}" VERBATIM)
add_custom_target(tenon ALL DEPENDS "${app}" "${game_launcher}")

include(cmake/Install.cmake)
if(BUILD_TESTING)
    include(cmake/Tests.cmake)
endif()
