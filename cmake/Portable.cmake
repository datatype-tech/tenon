if(TENON_BID_RUNTIME)
    foreach(src runtime.h core.c collections.c math.c text.c)
        install(FILES "${TENON_BID_RUNTIME}/${src}" DESTINATION share/tenon/portable/bidrt)
    endforeach()
else()
    message(STATUS "Set TENON_BID_RUNTIME to install portable game support with the SDK")
endif()
file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/tenon.portable"
    CONTENT "${stb_src}\n${cgltf_src}\n${TENON_BID_RUNTIME}\n${sdl_src}\n")
install(FILES cmake/ExportTargets.cmake DESTINATION share/tenon/cmake)
install(DIRECTORY portable DESTINATION share/tenon PATTERN "__pycache__" EXCLUDE)
install(FILES native/audio/wave.c DESTINATION share/tenon/native/audio)
install(DIRECTORY native/assets DESTINATION share/tenon/native)
install(DIRECTORY native/ DESTINATION share/tenon/native FILES_MATCHING
    PATTERN "*.h" PATTERN "assets" EXCLUDE)
install(FILES "${stb_src}/stb_image.h" "${stb_src}/stb_image_write.h"
    "${stb_src}/stb_truetype.h" "${stb_src}/stb_vorbis.c" "${cgltf_src}/cgltf.h" DESTINATION share/tenon/portable/include)

add_library(tenon_sdl_player STATIC
    portable/linux/window.c portable/linux/input.c portable/linux/audio.c portable/linux/text_sdl.c
    portable/gl/program.c portable/gl/present.c)
target_include_directories(tenon_sdl_player PRIVATE portable/src native)
target_link_libraries(tenon_sdl_player PRIVATE SDL3::SDL3-static)
add_dependencies(tenon tenon_sdl_player)
install(FILES "$<TARGET_FILE:tenon_sdl_player>" "$<TARGET_FILE:SDL3::SDL3-static>"
    DESTINATION share/tenon/portable/lib)
