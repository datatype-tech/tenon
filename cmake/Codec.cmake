set(mesh_codec
    "${meshoptimizer_src}/src/indexcodec.cpp"
    "${meshoptimizer_src}/src/vertexcodec.cpp"
    "${meshoptimizer_src}/src/vertexfilter.cpp")
add_library(tenon_meshopt STATIC ${mesh_codec})
set_target_properties(tenon_meshopt PROPERTIES POSITION_INDEPENDENT_CODE ON)
target_include_directories(tenon_meshopt SYSTEM PUBLIC "${meshoptimizer_src}/src")
target_compile_definitions(tenon_meshopt PRIVATE MESHOPTIMIZER_NO_WRAPPERS)
target_link_libraries(tenon_native PRIVATE tenon_meshopt)
