# Offline cell baking uses the simplifier only in the SDK. Keep the portable codec list minimal.
add_library(tenon_meshopt STATIC ${mesh_codec}
    "${meshoptimizer_src}/src/indexgenerator.cpp"
    "${meshoptimizer_src}/src/simplifier.cpp"
    "${meshoptimizer_src}/src/vfetchoptimizer.cpp")
target_sources(tenon_native PRIVATE native/export/proxy.cpp)
set_target_properties(tenon_meshopt PROPERTIES POSITION_INDEPENDENT_CODE ON)
target_include_directories(tenon_meshopt SYSTEM PUBLIC "${meshoptimizer_src}/src")
target_compile_definitions(tenon_meshopt PRIVATE MESHOPTIMIZER_NO_WRAPPERS)
target_link_libraries(tenon_native PRIVATE tenon_meshopt)
