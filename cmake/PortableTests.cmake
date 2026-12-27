tenon_test(package.archives "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/archives.py")
tenon_test(package.resources "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/resources.py")
tenon_test(package.web_assets "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/web_assets.py")
option(TENON_PORTABLE_TESTS "Test builds for Web, Windows and Linux (needs cross compilers)" OFF)
if(TENON_PORTABLE_TESTS)
    find_program(TENON_TEST_NODE node)
    if(TENON_TEST_NODE)
        tenon_test(portable.batches "${TENON_TEST_NODE}" "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/batches.mjs")
        tenon_test(portable.atlas "${TENON_TEST_NODE}" "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/atlas.mjs")
    endif()
    foreach(scene meridian panorama terrain particles surface transparency showcase defocus beams)
        tenon_test(portable.${scene} "${Python3_EXECUTABLE}" -B
            "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/${scene}.py" "${app}")
        set_tests_properties(portable.${scene} PROPERTIES TIMEOUT 480 LABELS "portable"
            RESOURCE_LOCK tenon_wine)
    endforeach()
    tenon_test(portable.material "${Python3_EXECUTABLE}" -B
        "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/material.py" "${app}")
    set_tests_properties(portable.material PROPERTIES TIMEOUT 300 LABELS "portable")
    tenon_test(portable.radiance "${Python3_EXECUTABLE}" -B
        "${CMAKE_CURRENT_SOURCE_DIR}/tests/portable/radiance.py" "${app}")
    set_tests_properties(portable.radiance PROPERTIES TIMEOUT 300 SKIP_RETURN_CODE 77 LABELS "portable")
    foreach(sample starter voyage crossing)
        tenon_test(portable.${sample} "${Python3_EXECUTABLE}" -B
            "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/portable.py" "${CMAKE_COMMAND}"
            "${CMAKE_BINARY_DIR}" "${BID}" ${sample})
        set_tests_properties(portable.${sample} PROPERTIES TIMEOUT 720 LABELS "portable"
            RESOURCE_LOCK tenon_wine)
    endforeach()
endif()
