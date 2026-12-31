# The last window can close between consecutive SDL initializations. Keep the
# private X server alive across that transition and isolate display allocation.
function(tenon_x11_test name)
    tenon_test(${name} "${XVFB_RUN}" -a -s "-screen 0 1280x1024x24 -noreset" ${ARGN})
    set_tests_properties(${name} PROPERTIES RESOURCE_LOCK tenon_x11)
endfunction()

find_program(XVFB_RUN xvfb-run)
find_program(XAUTH xauth)
if(XVFB_RUN AND XAUTH)
    tenon_x11_test(platform.events.x11 "$<TARGET_FILE:tenon_input_test>")
    set_tests_properties(platform.events.x11 PROPERTIES ENVIRONMENT "SDL_VIDEODRIVER=x11;SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS=1")
    tenon_x11_test(platform.x11 "${BID}" run -O2 --root "${CMAKE_CURRENT_SOURCE_DIR}"
        --link "$<TARGET_FILE:tenon_native>" "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/presentation.bid"
        -- vulkan)
    set_tests_properties(platform.x11 PROPERTIES ENVIRONMENT "SDL_VIDEODRIVER=x11"
        SKIP_RETURN_CODE 77 LABELS "vulkan")
endif()
