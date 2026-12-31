# This SDK compiles the driver for the host and the SDL bridge for the player.
if(NOT CMAKE_HOST_SYSTEM_NAME STREQUAL "Linux" OR NOT TENON_BID_RUNTIME)
    message(FATAL_ERROR "The portable SDK needs a Linux host and TENON_BID_RUNTIME")
endif()
include(cmake/Sources.cmake)
include(cmake/SDL.cmake)
set(player_target "linux-live")
if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(aarch64|arm64)$")
    set(player_target "linux-arm64")
endif()
file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/lib/tenon.portable-target" CONTENT "${player_target}")

find_program(TENON_HOST_CC NAMES cc gcc clang REQUIRED NO_CMAKE_FIND_ROOT_PATH)
file(GLOB_RECURSE driver_sources CONFIGURE_DEPENDS "engine/*.bid" "native/*.bid")
# Preflight instantiates real constraints. Build the host solver independently of the
# cross-compiled SDL bridge, including on machines without Jolt.
file(GLOB solver_headers CONFIGURE_DEPENDS "portable/src/*.h" "native/physics/*.h")
set(host_solver "${generated}/preflight-physics.o")
add_custom_command(OUTPUT "${host_solver}"
    COMMAND "${CMAKE_COMMAND}" -E make_directory "${generated}"
    COMMAND "${TENON_HOST_CC}" -std=c17 -O2 -ffp-contract=off -I native -r -nostdlib
            ${tenon_shared_physics} -o "${host_solver}"
    DEPENDS ${tenon_shared_physics} ${solver_headers} native/physics.h
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" VERBATIM)
set(app "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}/tenon")
add_custom_command(OUTPUT "${app}"
    COMMAND "${CMAKE_COMMAND}" -E make_directory "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}" "${generated}"
    COMMAND "${TENON_HOST_CC}" -O2 -I native -c portable/cli/base.c -o "${generated}/base.o"
    COMMAND "${TENON_HOST_CC}" -O2 -I native -c native/platform/entries.c -o "${generated}/entries.o"
    COMMAND "${BID}" build --root . portable/cli/main.bid -O2 --link "${generated}/base.o"
            --link "${generated}/entries.o" --link "${host_solver}" -o "${app}"
    DEPENDS "${host_solver}" portable/cli/base.c native/platform/entries.c portable/cli/main.bid native/platform.h bid.mod ${driver_sources} "${BID}"
    WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}" VERBATIM)
add_custom_target(tenon ALL DEPENDS "${app}")
add_dependencies(tenon tenon_source_limits)
install(PROGRAMS "${app}" DESTINATION bin)
install(FILES "${CMAKE_BINARY_DIR}/lib/tenon.portable-target" DESTINATION lib)
install(FILES "${CMAKE_BINARY_DIR}/lib/tenon.portable-target" DESTINATION share/tenon/portable/lib)
include(cmake/SDKFiles.cmake)
include(cmake/Notices.cmake)
include(cmake/Portable.cmake)

if(BUILD_TESTING)
    find_package(Python3 3.9 REQUIRED COMPONENTS Interpreter)
    add_test(NAME portable.sdk COMMAND "${Python3_EXECUTABLE}" -B
        "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/sdk.py" "${app}" "${player_target}")
    set_tests_properties(portable.sdk PROPERTIES TIMEOUT 360 LABELS portable)
    if(player_target STREQUAL "linux-arm64")
        find_program(ARM_QEMU qemu-aarch64 NO_CMAKE_FIND_ROOT_PATH)
        if(NOT CMAKE_CROSSCOMPILING OR (ARM_QEMU AND EXISTS "${TENON_ARM64_ROOT}/usr/include/aarch64-linux-gnu/curl/curl.h"))
            add_test(NAME portable.sdk.network COMMAND "${Python3_EXECUTABLE}" -B
                "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/network.py" "${app}" linux-arm64)
            set_tests_properties(portable.sdk.network PROPERTIES TIMEOUT 360 LABELS portable)
        endif()
        if(TENON_ARM64_ROOT)
            set_tests_properties(portable.sdk PROPERTIES ENVIRONMENT "TENON_ARM64_ROOT=${TENON_ARM64_ROOT}")
            if(TEST portable.sdk.network)
                set_tests_properties(portable.sdk.network PROPERTIES ENVIRONMENT "TENON_ARM64_ROOT=${TENON_ARM64_ROOT}")
            endif()
        endif()
    endif()
endif()
