include(cmake/SDL.cmake)
set(BUILD_SHARED_LIBS OFF)

# Keep the CPU library and its C adapter on the same portable x86-64 baseline.
foreach(option JPH_BUILD_SHARED_LIBS JPH_USE_VK JPH_USE_DX12 JPH_USE_MTL JPH_USE_CPU_COMPUTE
               INTERPROCEDURAL_OPTIMIZATION OVERRIDE_CXX_FLAGS GENERATE_DEBUG_SYMBOLS
               ENABLE_ALL_WARNINGS ENABLE_INSTALL DEBUG_RENDERER_IN_DEBUG_AND_RELEASE
               PROFILER_IN_DEBUG_AND_RELEASE FLOATING_POINT_EXCEPTIONS_ENABLED
               USE_SSE4_1 USE_SSE4_2 USE_AVX USE_AVX2 USE_AVX512 USE_LZCNT USE_TZCNT USE_F16C USE_FMADD)
    set(${option} OFF)
endforeach()
add_subdirectory("${jolt_src}/Build" deps/jolt EXCLUDE_FROM_ALL SYSTEM)

add_library(phonon SHARED IMPORTED)
set_target_properties(phonon PROPERTIES
    IMPORTED_LOCATION "${steam_src}/lib/linux-x64/libphonon.so"
    INTERFACE_INCLUDE_DIRECTORIES "${steam_src}/include")
