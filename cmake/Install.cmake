# Bid 0.5 embeds its link directory in RUNPATH. Rewrite only the installed copy.
install(PROGRAMS "${app}" "${game_launcher}" DESTINATION bin)
install(CODE "
    file(RPATH_CHANGE
        FILE \"\$ENV{DESTDIR}\${CMAKE_INSTALL_PREFIX}/bin/tenon\"
        OLD_RPATH \"$<TARGET_FILE_DIR:tenon_native>/\"
        NEW_RPATH \"\$ORIGIN/../lib\")
")
install(FILES native/report.h native/movie.h native/arena.h native/portable.h native/api.h native/dlss.h native/mesh.h native/pages.h native/regions.h native/terrain.h native/environment.h native/render.h native/gltf.h native/texture.h native/platform.h
    native/network.h native/effects.h
    native/audio.h
    native/rays.h
    native/motion.h
    native/physics.h
    native/screen.h
    native/traversal.h
    DESTINATION include/tenon)
install(DIRECTORY engine samples guides templates editor DESTINATION share/tenon PATTERN "__pycache__" EXCLUDE)
install(FILES main.bid bid.mod DESTINATION share/tenon)
file(GLOB bid_bindings CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/native/*.bid")
install(FILES ${bid_bindings} DESTINATION share/tenon/native)
install(FILES guides/runtime.md DESTINATION . RENAME README.md)

install(FILES cmake/Bundle.cmake cmake/LinkGame.cmake DESTINATION share/tenon/cmake)

# A game needs just these shared libraries and third-party notices.
block()
    set(CMAKE_INSTALL_DEFAULT_COMPONENT_NAME game_runtime)
    set_target_properties(tenon_native PROPERTIES INSTALL_RPATH "$ORIGIN")
    install(TARGETS tenon_native LIBRARY DESTINATION lib)
    install(FILES "$<TARGET_FILE:phonon>" "$<TARGET_FILE:embree>" DESTINATION lib)
    file(REAL_PATH "${TENON_TBB}" tbb_binary)
    install(FILES "${tbb_binary}" DESTINATION lib RENAME libtbb.so.12)
    # Keep upstream notices beside the binaries. No downloaded dependency is
    # stored in the source tree.
    set(notices share/tenon/licenses)
    install(FILES LICENSE DESTINATION "${notices}/Tenon")
    install(FILES /usr/share/doc/libembree4-4/copyright DESTINATION "${notices}/Embree" OPTIONAL)
    install(FILES /usr/share/doc/libtbb12/copyright DESTINATION "${notices}/TBB" OPTIONAL)
    find_file(BID_LICENSE LICENSE HINTS "${bid_bin}/.." "${bid_bin}/../share/bid" NO_DEFAULT_PATH)
    if(BID_LICENSE)
        install(FILES "${BID_LICENSE}" DESTINATION "${notices}/bid")
    endif()
    install(FILES "${sdl_src}/LICENSE.txt" DESTINATION "${notices}/SDL3")
    install(FILES "${jolt_src}/LICENSE" DESTINATION "${notices}/Jolt")
    install(FILES "${meshoptimizer_src}/LICENSE.md" DESTINATION "${notices}/meshoptimizer")
    install(FILES "${cgltf_src}/LICENSE" DESTINATION "${notices}/cgltf")
    install(FILES "${stb_src}/LICENSE" DESTINATION "${notices}/stb")
    if(TENON_VULKAN)
        install(DIRECTORY "${vulkan_headers_src}/LICENSES" DESTINATION "${notices}/Vulkan-Headers")
        install(FILES "${vulkan_headers_src}/LICENSE.md" DESTINATION "${notices}/Vulkan-Headers")
        install(FILES "${vulkan_headers_src}/LICENSES/Apache-2.0.txt" DESTINATION "${notices}/SteamAudio")
    else()
        install(FILES /usr/share/common-licenses/Apache-2.0 DESTINATION "${notices}/SteamAudio" OPTIONAL)
    endif()
    install(FILES "${steam_src}/THIRDPARTY.md" "${steam_src}/include/phonon_version.h"
        DESTINATION "${notices}/SteamAudio")
endblock()

# These are build tools in the SDK. Linux game_runtime packages omit them.
include(cmake/Portable.cmake)
