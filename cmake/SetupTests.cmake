# Setup is optional for game builds. Keep its host toolchain fully offline.
tenon_test(setup.stream "${Python3_EXECUTABLE}" -B
    "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/setup_stream.py")
find_program(TENON_TEST_GO go)
if(TENON_TEST_GO AND CMAKE_HOST_SYSTEM_NAME STREQUAL "Linux")
    execute_process(COMMAND "${CMAKE_COMMAND}" -E env GOTOOLCHAIN=local GOPROXY=off
        "${TENON_TEST_GO}" env GOVERSION OUTPUT_VARIABLE setup_version OUTPUT_STRIP_TRAILING_WHITESPACE
        ERROR_QUIET TIMEOUT 10)
    if(setup_version MATCHES "^go([0-9]+[.][0-9]+)" AND CMAKE_MATCH_1 VERSION_GREATER_EQUAL 1.25)
        set(setup_source "${CMAKE_CURRENT_SOURCE_DIR}/tools/setup/installer")
        get_filename_component(setup_bin "${TENON_TEST_GO}" DIRECTORY)
        set(setup_env "GOTOOLCHAIN=local" "GOPROXY=off" "CGO_ENABLED=0" "PATH=${setup_bin}:$ENV{PATH}")
        tenon_test(setup.components "${TENON_TEST_GO}" test -count=1 ./...)
        set_tests_properties(setup.components PROPERTIES WORKING_DIRECTORY "${setup_source}"
            ENVIRONMENT "${setup_env}" TIMEOUT 300)
        if(CMAKE_HOST_SYSTEM_PROCESSOR MATCHES "^(x86_64|amd64|AMD64)$")
            tenon_test(setup.adapter_builder "${TENON_TEST_GO}" test -count=1 ./...)
            set_tests_properties(setup.adapter_builder PROPERTIES
                WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/tools/adapter"
                ENVIRONMENT "${setup_env}" TIMEOUT 180)
            set(setup_browser)
            if(TENON_TEST_NODE AND TENON_TEST_CHROME)
                set(setup_browser "${TENON_TEST_NODE}" "${TENON_TEST_CHROME}")
                if(TENON_PORTABLE_TESTS)
                    tenon_test(setup.capture "${Python3_EXECUTABLE}" -B
                        "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/setup_capture.py" "${app}" ${setup_browser})
                    set_tests_properties(setup.capture PROPERTIES ENVIRONMENT "${setup_env}" TIMEOUT 560)
                endif()
                if(TENON_VULKAN AND reader_tool)
                    tenon_test(setup.companions "${Python3_EXECUTABLE}" -B
                        "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/setup_tools.py" ${setup_browser}
                        "${vulkan_headers_src}" "${reader_tool}")
                    set_tests_properties(setup.companions PROPERTIES ENVIRONMENT "${setup_env}" TIMEOUT 280)
                endif()
            endif()
            tenon_test(setup.assistant "${Python3_EXECUTABLE}" -B
                "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/setup_assistant.py" ${setup_browser})
            set_tests_properties(setup.assistant PROPERTIES ENVIRONMENT "${setup_env}" TIMEOUT 420)
        endif()
    endif()
endif()
