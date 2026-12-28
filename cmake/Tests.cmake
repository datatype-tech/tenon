find_package(Python3 3.9 REQUIRED COMPONENTS Interpreter)

function(tenon_test name)
    add_test(NAME "${name}" COMMAND "${CMAKE_COMMAND}" -E env --unset=DISPLAY
        --unset=WAYLAND_DISPLAY -- ${ARGN})
    set_tests_properties("${name}" PROPERTIES TIMEOUT 180
        FAIL_REGULAR_EXPRESSION "VUID-|Validation Error|AddressSanitizer|runtime error:")
endfunction()

function(tenon_bid_test name source)
    tenon_test(${name} "${BID}" run -O2 --root "${CMAKE_CURRENT_SOURCE_DIR}"
        --link "$<TARGET_FILE:tenon_native>" "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/${source}.bid"
        -- ${ARGN})
endfunction()

function(tenon_cli_test script)
    foreach(case IN LISTS ARGN)
        tenon_test("cli.${case}" "${Python3_EXECUTABLE}" -B
            "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/${script}.py" "${app}" "${case}")
    endforeach()
endfunction()

tenon_test(sources.limit "${CMAKE_COMMAND}" -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/SourceLimits.cmake")
foreach(mode cpu vulkan compute)
    tenon_test(device.${mode} "${app}" verify --backend ${mode})
    set_tests_properties(device.${mode} PROPERTIES PASS_REGULAR_EXPRESSION "Tenon verify PASS")
endforeach()
set_tests_properties(device.cpu PROPERTIES ENVIRONMENT "VK_DRIVER_FILES=/invalid-icd")
set_tests_properties(device.vulkan device.compute PROPERTIES LABELS "vulkan" SKIP_RETURN_CODE 77)
tenon_test(package.linux_link "${Python3_EXECUTABLE}" -B
    "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/linux_link.py" "${CMAKE_COMMAND}" "${BID}")
tenon_test(package.relocate "${Python3_EXECUTABLE}" -B
    "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/install.py" "${CMAKE_COMMAND}" "${CMAKE_BINARY_DIR}" "${BID}")
set_tests_properties(package.relocate PROPERTIES TIMEOUT 360)
tenon_test(package.bootstrap "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/bootstrap.py")
tenon_bid_test(core.world world)
tenon_bid_test(physics.jolt physics)
tenon_bid_test(physics.cloth cloth)
tenon_bid_test(physics.dynamics dynamics)
tenon_bid_test(physics.fluid fluid)
tenon_bid_test(physics.volume volume)
tenon_bid_test(game.mission mission)
tenon_bid_test(animation.character character "${CMAKE_CURRENT_SOURCE_DIR}/samples/library/characters/Courier_L2.glb")
tenon_bid_test(animation.machine machine "${CMAKE_CURRENT_SOURCE_DIR}/samples/library/characters/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/samples/timelines/Courier.tnam")
tenon_cli_test(machine machine)
tenon_bid_test(animation.performance performance "${CMAKE_CURRENT_SOURCE_DIR}/samples/library/characters/Courier_L2.glb")
tenon_bid_test(animation.cinematic cinematic)
tenon_bid_test(animation.curves curves)
tenon_bid_test(animation.framing framing)
tenon_bid_test(animation.speech speech "${CMAKE_CURRENT_SOURCE_DIR}/samples/game/audio")
tenon_cli_test(speech speech narration)
tenon_bid_test(ui.dialogue dialogue "${CMAKE_CURRENT_SOURCE_DIR}/samples/game/fonts"
    "${CMAKE_CURRENT_SOURCE_DIR}/samples/timelines/Harbor.json")
tenon_bid_test(render.atlas atlas "${CMAKE_BINARY_DIR}/atlas.ppm")
tenon_bid_test(core.level level)
tenon_bid_test(core.instances instances "${CMAKE_CURRENT_SOURCE_DIR}/samples/levels/Courtyard.tnm")
tenon_bid_test(native.libraries libraries "${TENON_VULKAN}")
tenon_bid_test(audio.mixer audio "${CMAKE_CURRENT_SOURCE_DIR}/samples/game/audio" "${CMAKE_BINARY_DIR}/mix-")
set_tests_properties(audio.mixer PROPERTIES ENVIRONMENT "SDL_AUDIODRIVER=dummy")
tenon_bid_test(effects.cpu effects cpu)
tenon_bid_test(effects.vulkan effects vulkan)
tenon_bid_test(render.provider provider)
tenon_bid_test(render.clusters clusters)
tenon_bid_test(render.terrain terrain cpu)
tenon_bid_test(terrain.balance terrain_balance)
tenon_bid_test(terrain.vulkan terrain vulkan)
tenon_bid_test(terrain.compute terrain compute)
set_tests_properties(terrain.vulkan terrain.compute PROPERTIES LABELS "vulkan" SKIP_RETURN_CODE 77)
tenon_cli_test(ridge ridge ridge_vk ridge_compute cluster_options)
set_tests_properties(cli.ridge_vk cli.ridge_compute PROPERTIES LABELS "vulkan" SKIP_RETURN_CODE 77)
tenon_bid_test(temporal.cpu temporal cpu)
tenon_bid_test(temporal.vulkan temporal vulkan)
tenon_bid_test(temporal.compute temporal compute)
tenon_bid_test(render.cpu render cpu)
tenon_bid_test(render.vulkan render vulkan)
tenon_bid_test(render.compute render compute)
tenon_bid_test(effects.compute effects compute)
tenon_cli_test(animation motion motion_vk ensemble ensemble_vk)
tenon_bid_test(game.voyage voyage)
tenon_bid_test(game.meridian meridian)
tenon_cli_test(meridian meridian)
tenon_cli_test(play game voyage settings channels library play_frames play_vk play_compute)
tenon_cli_test(project project project_voyage project_game project_package)
tenon_cli_test(snapshot snapshot)
tenon_cli_test(cinematic prologue intro wind timeline)
tenon_cli_test(showcase showcase)
tenon_cli_test(quality presets temporal panel panel_vk scale scale_vk)
tenon_cli_test(options invalid unsupported devices)
tenon_cli_test(capture stable denoise formats camera parity tiles compute_parity compute_tiles)
tenon_cli_test(assets level gltf bad_asset gltf_vk)
tenon_cli_test(textures detail detail_vk textures sampler texture_vk)
tenon_cli_test(anisotropy anisotropy anisotropy_compute anisotropy_vk)
set_tests_properties(cli.anisotropy_vk cli.anisotropy_compute PROPERTIES LABELS "vulkan" SKIP_RETURN_CODE 77)
tenon_cli_test(cutout cutout cutout_vk cutout_compute)
tenon_cli_test(transparency blend blend_vk blend_compute)
set_tests_properties(cli.blend_vk cli.blend_compute PROPERTIES LABELS "vulkan" SKIP_RETURN_CODE 77)
set_tests_properties(cli.cutout_vk cli.cutout_compute PROPERTIES LABELS "vulkan" SKIP_RETURN_CODE 77)
tenon_cli_test(appearance appearance)
tenon_cli_test(instances models copies opacity models_vk)
tenon_cli_test(sequence sequence window frame_parity resume)
tenon_cli_test(lighting brdf shadows reflection refraction mounts)
set_tests_properties(temporal.vulkan temporal.compute render.compute effects.compute cli.play_compute cli.compute_tiles cli.compute_parity
    cli.play_vk cli.scale_vk cli.ensemble_vk cli.motion_vk effects.vulkan cli.detail_vk cli.panel_vk render.vulkan cli.parity cli.tiles cli.gltf_vk cli.texture_vk cli.frame_parity
    cli.models_vk PROPERTIES
    LABELS "vulkan" SKIP_RETURN_CODE 77)

tenon_bid_test(platform.actions actions)
tenon_bid_test(ui.sprites sprites "${CMAKE_BINARY_DIR}/ui-sprites.png")
tenon_bid_test(core.arena arena)
set_tests_properties(core.arena PROPERTIES SKIP_RETURN_CODE 77)
tenon_bid_test(ui.editor editor)
tenon_bid_test(ui.layout ui "${CMAKE_CURRENT_SOURCE_DIR}/samples/game/fonts")
tenon_bid_test(platform.present presentation cpu)
# Link the same SDL instance as the event producer for synthetic input tests.
add_executable(tenon_input_test tests/native/input.c native/platform/input.c native/platform/window.c
    portable/src/text_events.c portable/linux/text_sdl.c)
target_include_directories(tenon_input_test PRIVATE native)
target_link_libraries(tenon_input_test PRIVATE tenon_native SDL3::SDL3-static m)
tenon_test(platform.events "$<TARGET_FILE:tenon_input_test>")
set_tests_properties(platform.present platform.events PROPERTIES
    ENVIRONMENT "SDL_VIDEODRIVER=dummy;SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS=1")
find_program(XVFB_RUN xvfb-run)
find_program(XAUTH xauth)
if(XVFB_RUN AND XAUTH)
    tenon_test(platform.events.x11 "${XVFB_RUN}" -a "$<TARGET_FILE:tenon_input_test>")
    set_tests_properties(platform.events.x11 PROPERTIES ENVIRONMENT "SDL_VIDEODRIVER=x11;SDL_JOYSTICK_ALLOW_BACKGROUND_EVENTS=1")
    tenon_test(platform.x11 "${XVFB_RUN}" -a "${BID}" run -O2 --root "${CMAKE_CURRENT_SOURCE_DIR}"
        --link "$<TARGET_FILE:tenon_native>" "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/presentation.bid"
        -- vulkan)
    set_tests_properties(platform.x11 PROPERTIES ENVIRONMENT "SDL_VIDEODRIVER=x11"
        SKIP_RETURN_CODE 77 LABELS "vulkan")
endif()

if(TENON_VULKAN)
    block()
        set(symbol transfer)
        set(spv "${generated}/transfer.comp.spv")
        set(assembly "${generated}/transfer.S")
        configure_file("${CMAKE_CURRENT_LIST_DIR}/Shader.S.in" "${assembly}" @ONLY)
        add_custom_command(OUTPUT "${spv}"
            COMMAND "${GLSLANG}" --target-env vulkan1.2 -V "${CMAKE_CURRENT_SOURCE_DIR}/tests/native/transfer.comp" -o "${spv}"
            COMMAND "${SPIRV_VAL}" --target-env vulkan1.2 "${spv}"
            DEPENDS tests/native/transfer.comp VERBATIM)
        set_source_files_properties("${assembly}" PROPERTIES OBJECT_DEPENDS "${spv}")
        add_executable(tenon_transfer_test tests/native/transfer.c "${assembly}")
        target_include_directories(tenon_transfer_test PRIVATE native "${vulkan_headers_src}/include")
        target_link_libraries(tenon_transfer_test PRIVATE tenon_native "${VULKAN_LOADER}" m)
        tenon_test(vulkan.transfer "$<TARGET_FILE:tenon_transfer_test>")
        set_tests_properties(vulkan.transfer PROPERTIES SKIP_RETURN_CODE 77 LABELS "vulkan")
    endblock()
endif()
if(TENON_DLSS_SDK)
    tenon_test(vulkan.dlss "${app}" --upscaler dlss --backend nvidia --width 960 --height 540
        --frames 3 --spp 1 --bounces 1 --orbit 9 -o "${CMAKE_BINARY_DIR}/dlss-test.png")
    set_tests_properties(vulkan.dlss PROPERTIES SKIP_RETURN_CODE 77 LABELS "vulkan;rtx")
endif()

include("${CMAKE_CURRENT_LIST_DIR}/RenderTests.cmake")
include(cmake/PortableTests.cmake)
tenon_bid_test(game.saves saves "${CMAKE_BINARY_DIR}")
tenon_bid_test(game.migrate migrate "${CMAKE_BINARY_DIR}")

tenon_bid_test(ai.navigation navigation)
tenon_bid_test(animation.blend blend "${CMAKE_CURRENT_SOURCE_DIR}/samples/library/characters/Courier_L2.glb")
tenon_bid_test(animation.retarget retarget "${CMAKE_CURRENT_SOURCE_DIR}/samples/library/characters")
tenon_bid_test(game.preferences preferences "${CMAKE_BINARY_DIR}")
tenon_cli_test(preferences preferences takeover)
tenon_cli_test(radio radio)

# Exercise the portable shape solver via the same Bid ABI as Jolt, without
# requiring a cross compiler or a window system for CPU-only builds.
add_library(tenon_test_contacts SHARED portable/src/body.c portable/src/ray.c
    portable/src/step.c portable/src/box_contact.c portable/src/round_contact.c portable/src/impulse.c)
target_include_directories(tenon_test_contacts PRIVATE native)
target_link_libraries(tenon_test_contacts PRIVATE m)
foreach(example physics contacts)
    tenon_test(physics.portable_${example} "${BID}" run -O2 --root "${CMAKE_CURRENT_SOURCE_DIR}"
        --link "$<TARGET_FILE:tenon_test_contacts>" "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/${example}.bid")
endforeach()

tenon_test(cli.movie "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/movie.py" "${app}")
set_tests_properties(cli.movie PROPERTIES SKIP_RETURN_CODE 77 TIMEOUT 240)
