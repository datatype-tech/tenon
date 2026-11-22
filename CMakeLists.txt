cmake_minimum_required(VERSION 3.28)

project(tenon VERSION 0.3.0 LANGUAGES C CXX)

# A few pinned third-party projects still declare pre-3.5 policy versions.
# CMake 4 accepts those projects with this compatibility floor.
set(CMAKE_POLICY_VERSION_MINIMUM 3.5)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
    set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()

set(TENON_LIBRARY_DIRECTORY "${CMAKE_BINARY_DIR}/lib/$<CONFIG>")
set(CMAKE_ARCHIVE_OUTPUT_DIRECTORY "${TENON_LIBRARY_DIRECTORY}")
set(CMAKE_LIBRARY_OUTPUT_DIRECTORY "${TENON_LIBRARY_DIRECTORY}")

set(TENON_BUILD_DEPENDENCIES_DEFAULT ON)
if(WIN32)
    # The checked-in dependency bootstrap is currently Linux-native. Windows
    # builds can still produce and consume the runtime ABI independently.
    set(TENON_BUILD_DEPENDENCIES_DEFAULT OFF)
endif()
option(TENON_BUILD_DEPENDENCIES "Build the engine dependency libraries" ${TENON_BUILD_DEPENDENCIES_DEFAULT})
option(TENON_BUILD_RUNTIME "Build the runtime shared libraries" ON)
option(TENON_BUILD_ENGINE "Build the C ABI engine library" ${TENON_BUILD_DEPENDENCIES})
option(TENON_BUILD_MOD_RUNTIME "Build the optional mod runtime shared library" OFF)
option(TENON_BUILD_RUNTIME_SAMPLE "Build the C++ runtime consumer sample" ON)
option(TENON_BUILD_TESTS "Build engine module tests" ON)

if(TENON_BUILD_DEPENDENCIES)
    include(cmake/Dependencies.cmake)
endif()

add_library(tenon_tml STATIC io/tml.cpp)
add_library(tenon::tml ALIAS tenon_tml)
target_include_directories(tenon_tml PUBLIC "${PROJECT_SOURCE_DIR}")
target_compile_features(tenon_tml PUBLIC cxx_std_17)

add_executable(tenon src/main.cpp)
target_link_libraries(tenon PRIVATE tenon::tml)

set_target_properties(tenon PROPERTIES
    CXX_STANDARD 17
    CXX_STANDARD_REQUIRED ON
    CXX_EXTENSIONS OFF
)

enable_testing()
if(TENON_BUILD_TESTS)
    add_executable(tenon_tml_test io/tml_test.cpp)
    target_link_libraries(tenon_tml_test PRIVATE tenon::tml)
    add_test(NAME tenon_tml COMMAND tenon_tml_test)
endif()

if(TENON_BUILD_DEPENDENCIES)
    target_link_libraries(tenon PRIVATE tenon::dependencies)
    add_dependencies(tenon tenon_dependencies)

    add_executable(tenon_dependency_check tools/dependency_check.cpp)
    target_link_libraries(tenon_dependency_check PRIVATE tenon::dependencies)
    add_test(NAME tenon_dependencies COMMAND tenon_dependency_check)
endif()

if(TENON_BUILD_RUNTIME)
    include(cmake/Runtime.cmake)
    tenon_configure_runtime()
endif()

if(TENON_BUILD_ENGINE)
    if(NOT TENON_BUILD_DEPENDENCIES)
        message(FATAL_ERROR "TENON_BUILD_ENGINE requires TENON_BUILD_DEPENDENCIES=ON")
    endif()
    include(cmake/EngineTargets.cmake)
    tenon_configure_engine()
endif()
