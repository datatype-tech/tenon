function(tenon_configure_runtime)
    set(runtime_include "${PROJECT_SOURCE_DIR}/runtime/include")
    set(runtime_sources "${PROJECT_SOURCE_DIR}/runtime/src")
    set(runtime_output "${CMAKE_BINARY_DIR}/runtime")

    add_library(TNSCoreRuntime SHARED
        "${runtime_sources}/tns_core_runtime.cpp")
    add_library(Tenon::TNSCoreRuntime ALIAS TNSCoreRuntime)
    target_include_directories(TNSCoreRuntime PUBLIC "${runtime_include}")
    target_compile_features(TNSCoreRuntime PUBLIC cxx_std_17)
    target_compile_definitions(TNSCoreRuntime PRIVATE TNS_CORE_RUNTIME_BUILD)
    set_target_properties(TNSCoreRuntime PROPERTIES
        OUTPUT_NAME TNSCoreRuntime
        VERSION ${PROJECT_VERSION}
        SOVERSION 0
        PREFIX ""
        LIBRARY_OUTPUT_DIRECTORY "${runtime_output}"
        RUNTIME_OUTPUT_DIRECTORY "${runtime_output}"
        ARCHIVE_OUTPUT_DIRECTORY "${runtime_output}")

    if(TENON_BUILD_MOD_RUNTIME)
        add_library(TNSModRuntime SHARED "${runtime_sources}/tns_mod_runtime.cpp")
        add_library(Tenon::TNSModRuntime ALIAS TNSModRuntime)
        target_include_directories(TNSModRuntime PUBLIC "${runtime_include}")
        target_link_libraries(TNSModRuntime PRIVATE TNSCoreRuntime)
        target_compile_features(TNSModRuntime PUBLIC cxx_std_17)
        target_compile_definitions(TNSModRuntime PRIVATE TNS_MOD_RUNTIME_BUILD)
        set_target_properties(TNSModRuntime PROPERTIES
            OUTPUT_NAME TNSModRuntime
            VERSION ${PROJECT_VERSION}
            SOVERSION 0
            PREFIX ""
            LIBRARY_OUTPUT_DIRECTORY "${runtime_output}"
            RUNTIME_OUTPUT_DIRECTORY "${runtime_output}"
            ARCHIVE_OUTPUT_DIRECTORY "${runtime_output}")
    endif()

    add_library(TRuntime SHARED "${runtime_sources}/t_runtime.cpp")
    add_library(Tenon::TRuntime ALIAS TRuntime)
    target_include_directories(TRuntime PUBLIC "${runtime_include}")
    target_link_libraries(TRuntime PUBLIC TNSCoreRuntime)
    target_compile_features(TRuntime PUBLIC cxx_std_17)
    target_compile_definitions(TRuntime PRIVATE T_RUNTIME_BUILD)
    set_target_properties(TRuntime PROPERTIES
        OUTPUT_NAME TRuntime
        VERSION ${PROJECT_VERSION}
        SOVERSION 0
        PREFIX ""
        LIBRARY_OUTPUT_DIRECTORY "${runtime_output}"
        RUNTIME_OUTPUT_DIRECTORY "${runtime_output}"
        ARCHIVE_OUTPUT_DIRECTORY "${runtime_output}")

    add_library(TDeps SHARED "${runtime_sources}/t_deps.cpp")
    add_library(Tenon::TDeps ALIAS TDeps)
    target_include_directories(TDeps PUBLIC "${runtime_include}")
    if(TENON_BUILD_DEPENDENCIES)
        set(tdeps_archives SDL3-static vma glslang glslang-default-resource-limits
            spirv-reflect-static Jolt stb_image stb_image_write stb_truetype stb_vorbis
            zlibstatic cgltf lmdb dr_libs glm meshoptimizer basisu_encoder ixwebsocket
            imgui nfd OpenImageDenoise OpenImageDenoise_core OpenImageDenoise_device_cpu
            tenon_phonon tenon_pffft tenon_mysofa OpenSSL::SSL OpenSSL::Crypto)
        set(tdeps_link_items)
        if(MSVC)
            foreach(archive IN LISTS tdeps_archives)
                list(APPEND tdeps_link_items "/WHOLEARCHIVE:$<TARGET_FILE:${archive}>")
            endforeach()
        else()
            list(APPEND tdeps_link_items "-Wl,--whole-archive")
            foreach(archive IN LISTS tdeps_archives)
                list(APPEND tdeps_link_items "$<TARGET_FILE:${archive}>")
            endforeach()
            list(APPEND tdeps_link_items "-Wl,--no-whole-archive")
        endif()
        find_package(PkgConfig REQUIRED)
        pkg_check_modules(TENON_DBUS REQUIRED IMPORTED_TARGET dbus-1)
        target_link_libraries(TDeps PRIVATE ${tdeps_link_items} TBB::tbb PkgConfig::TENON_DBUS Threads::Threads ${CMAKE_DL_LIBS} m tenon::dependencies)
        if(TARGET vulkan)
            target_link_libraries(TDeps PRIVATE vulkan)
            add_custom_command(TARGET TDeps POST_BUILD
                COMMAND "${CMAKE_COMMAND}" -E copy_if_different
                    "$<TARGET_FILE:vulkan>" "${runtime_output}/$<TARGET_FILE_NAME:vulkan>"
                COMMENT "Copying the Vulkan loader beside TDeps")
        endif()
    endif()
    target_compile_features(TDeps PUBLIC cxx_std_17)
    target_compile_definitions(TDeps PRIVATE T_DEPS_BUILD)
    set_target_properties(TDeps PROPERTIES
        OUTPUT_NAME TDeps
        VERSION ${PROJECT_VERSION}
        SOVERSION 0
        PREFIX ""
        LIBRARY_OUTPUT_DIRECTORY "${runtime_output}"
        RUNTIME_OUTPUT_DIRECTORY "${runtime_output}"
        ARCHIVE_OUTPUT_DIRECTORY "${runtime_output}")

    # Keep the runtime package relationship stable even in the no-dependency
    # ABI build: TDeps is then an empty platform-specific shared-library shell.
    # libdl is the Linux loader for tenon_runtime_symbol; it is empty on Windows.
    target_link_libraries(TRuntime PRIVATE TDeps ${CMAKE_DL_LIBS})

    if(TENON_BUILD_MOD_RUNTIME)
        add_dependencies(TRuntime TNSModRuntime)
    endif()

    if(TENON_BUILD_TESTS)
        add_executable(tenon_runtime_abi_test
            "${PROJECT_SOURCE_DIR}/tests/RuntimeAbiTest.c")
        target_include_directories(tenon_runtime_abi_test PRIVATE "${runtime_include}")
        target_link_libraries(tenon_runtime_abi_test PRIVATE TRuntime ${CMAKE_DL_LIBS})
        if(MSVC)
            target_compile_options(tenon_runtime_abi_test PRIVATE /W4)
        else()
            target_compile_options(tenon_runtime_abi_test PRIVATE
                -Wall -Wextra -Wpedantic)
        endif()
        set_target_properties(tenon_runtime_abi_test PROPERTIES
            C_STANDARD 99
            C_STANDARD_REQUIRED ON
            C_EXTENSIONS OFF)
        add_test(NAME tenon_runtime_abi COMMAND tenon_runtime_abi_test)
    endif()

    if(TENON_BUILD_RUNTIME_SAMPLE)
        add_executable(tenon_runtime_sample "${PROJECT_SOURCE_DIR}/runtime/sample/consumer.cpp")
        target_include_directories(tenon_runtime_sample PRIVATE "${runtime_include}")
        target_link_libraries(tenon_runtime_sample PRIVATE TRuntime)
        set_target_properties(tenon_runtime_sample PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${runtime_output}")
    endif()
endfunction()
