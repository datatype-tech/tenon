# Embed the viewer in the runtime library. A shipped Linux game can write
# its own diagnostic page without locating the SDK or running a web server.
set(viewer_dir "${CMAKE_CURRENT_SOURCE_DIR}/native/export/inspector")
foreach(part index.html style.css viewer.js image.js timing.js)
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${viewer_dir}/${part}")
    file(READ "${viewer_dir}/${part}" "viewer_${part}")
endforeach()
string(CONFIGURE "${viewer_index.html}" inspector_html @ONLY)
string(HEX "${inspector_html}" inspector_bytes)
string(REGEX REPLACE "(..)" "0x\\1," inspector_bytes "${inspector_bytes}")
file(CONFIGURE OUTPUT "${generated}/inspector.inc" CONTENT "${inspector_bytes}" @ONLY)
target_sources(tenon_native PRIVATE native/export/inspector.c)
target_include_directories(tenon_native PRIVATE "${generated}")
