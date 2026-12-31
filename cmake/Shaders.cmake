find_program(GLSLANG glslangValidator REQUIRED)
find_program(SPIRV_VAL spirv-val REQUIRED)
enable_language(ASM)

file(GLOB shader_includes CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/shaders/*.glsl")
foreach(stage path.comp path.rgen path.rmiss path.rchit path.rahit denoise.comp display.comp layers.comp)
    string(REPLACE "." "_" symbol "${stage}")
    set(spv "${generated}/${stage}.spv")
    set(assembly "${generated}/${symbol}.S")
    configure_file("${CMAKE_CURRENT_LIST_DIR}/Shader.S.in" "${assembly}" @ONLY)
    add_custom_command(OUTPUT "${spv}"
        COMMAND "${CMAKE_COMMAND}" -E make_directory "${generated}"
        COMMAND "${GLSLANG}" --target-env vulkan1.2 -V "${CMAKE_CURRENT_SOURCE_DIR}/shaders/${stage}" -o "${spv}"
        COMMAND "${SPIRV_VAL}" --target-env vulkan1.2 "${spv}"
        DEPENDS shaders/${stage} ${shader_includes}
        VERBATIM)
    set_source_files_properties("${assembly}" PROPERTIES OBJECT_DEPENDS "${spv}")
    target_sources(tenon_native PRIVATE "${assembly}")
endforeach()
