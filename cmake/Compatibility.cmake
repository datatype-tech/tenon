# Binary-only consumers of the original lifecycle ABI do not need Bid or a GPU.
option(TENON_BUILD_MOD_RUNTIME "Build the optional ABI v1 mod library" OFF)
set(runtime_output "${CMAKE_BINARY_DIR}/runtime")

function(tenon_compat name define source)
    add_library(${name} SHARED "native/compat/${source}.c")
    add_library(Tenon::${name} ALIAS ${name})
    target_compile_features(${name} PRIVATE c_std_17)
    target_compile_definitions(${name} PRIVATE "${define}_BUILD")
    target_include_directories(${name} PUBLIC native/compat/include)
    set_target_properties(${name} PROPERTIES
        VERSION 0.3.0 SOVERSION 0 PREFIX "" C_VISIBILITY_PRESET hidden
        LIBRARY_OUTPUT_DIRECTORY "${runtime_output}"
        ARCHIVE_OUTPUT_DIRECTORY "${runtime_output}"
        RUNTIME_OUTPUT_DIRECTORY "${runtime_output}"
        BUILD_RPATH_USE_ORIGIN ON INSTALL_RPATH "$ORIGIN")
    install(TARGETS ${name} DESTINATION runtime)
endfunction()

tenon_compat(TNSCoreRuntime TNS_CORE_RUNTIME component)
tenon_compat(TDeps T_DEPS component)
tenon_compat(TRuntime T_RUNTIME entry)
target_link_libraries(TRuntime PUBLIC TNSCoreRuntime PRIVATE TDeps)
if(TENON_BUILD_MOD_RUNTIME)
    tenon_compat(TNSModRuntime TNS_MOD_RUNTIME component)
    target_link_libraries(TNSModRuntime PRIVATE TNSCoreRuntime)
endif()
install(DIRECTORY native/compat/include/ DESTINATION runtime/include)
if(BUILD_TESTING)
    # The original public test is compiled unchanged against the new implementation.
    foreach(test RuntimeAbiTest LifecycleTest)
        add_executable(${test} "tests/compat/${test}.c")
        set_target_properties(${test} PROPERTIES
            RUNTIME_OUTPUT_DIRECTORY "${runtime_output}" BUILD_RPATH_USE_ORIGIN ON)
        target_link_libraries(${test} PRIVATE TRuntime TDeps ${CMAKE_DL_LIBS})
        if(TENON_BUILD_MOD_RUNTIME)
            target_compile_definitions(${test} PRIVATE TEST_MOD)
            target_link_libraries(${test} PRIVATE TNSModRuntime)
        endif()
        if(NOT CMAKE_CROSSCOMPILING OR CMAKE_CROSSCOMPILING_EMULATOR)
            add_test(NAME compat.${test} COMMAND ${test})
        endif()
    endforeach()
endif()
