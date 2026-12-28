include(FetchContent)
set(pins "${CMAKE_CURRENT_LIST_DIR}/../tools/dependencies.json")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${pins}")
file(READ "${pins}" sources)
set(TENON_DOWNLOAD_CACHE "${CMAKE_CURRENT_SOURCE_DIR}/build-deps/downloads" CACHE PATH
    "Optional archive cache prepared by tools/setup_dependencies.py")

# Unpack only, then configure selected library targets in Dependencies.cmake.
function(tenon_source name)
    string(JSON url GET "${sources}" archives "${name}" url)
    string(JSON digest GET "${sources}" archives "${name}" sha256)
    set(suffix tar.gz)
    if(url MATCHES "[.]zip$")
        set(suffix zip)
    endif()
    set(file "${name}.${suffix}")
    if(EXISTS "${TENON_DOWNLOAD_CACHE}/${file}")
        file(SHA256 "${TENON_DOWNLOAD_CACHE}/${file}" cached)
        if(cached STREQUAL digest)
            set(url "${TENON_DOWNLOAD_CACHE}/${file}")
        else()
            message(WARNING "Ignoring stale ${file} in ${TENON_DOWNLOAD_CACHE}")
        endif()
    endif()
    FetchContent_Declare(${name}
        URL "${url}" URL_HASH "SHA256=${digest}" TLS_VERIFY ON
        DOWNLOAD_DIR "${CMAKE_BINARY_DIR}/downloads" DOWNLOAD_NAME "${file}"
        SOURCE_SUBDIR _tenon_unpack_only)
    FetchContent_MakeAvailable(${name})
    set(${name}_src "${${name}_SOURCE_DIR}" PARENT_SCOPE)
endfunction()

if(NOT TENON_PORTABLE_ONLY)
    tenon_source(steam)
    tenon_source(jolt)
endif()
foreach(name sdl stb cgltf meshoptimizer)
    tenon_source(${name})
endforeach()
if(TENON_VULKAN)
    tenon_source(vulkan_headers)
endif()

set(mesh_codec
    "${meshoptimizer_src}/src/indexcodec.cpp"
    "${meshoptimizer_src}/src/vertexcodec.cpp"
    "${meshoptimizer_src}/src/vertexfilter.cpp")
